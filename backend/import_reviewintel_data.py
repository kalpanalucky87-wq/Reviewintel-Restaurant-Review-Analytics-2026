"""Idempotent importer for processed Reviewintel- Zomato parquet datasets into PostgreSQL."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import psycopg
from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import Restaurant, Review, User
from app.services.nlp_sentiment import analyze_review_sentiment
from seed import seed_database

REVIEWINTEL_DIR = Path(r"C:\Users\ADMIN\Documents\Reviewintel-")
REVIEWINTEL_PYTHON = REVIEWINTEL_DIR / ".venv" / "Scripts" / "python.exe"
RESTAURANTS_PARQUET = REVIEWINTEL_DIR / "data" / "processed" / "restaurants.parquet"
REVIEWS_PARQUET = REVIEWINTEL_DIR / "data" / "processed" / "reviews.parquet"

TOP_OWNER_COUNT = 20


def _export_parquet_to_jsonl(out_dir: Path) -> tuple[Path, Path]:
    """Use Reviewintel-'s venv (pandas + pyarrow) to export parquet files to JSONL."""
    rest_jsonl = out_dir / "restaurants.jsonl"
    rev_jsonl = out_dir / "reviews.jsonl"
    export_code = f"""
import json
import pandas as pd

rest = pd.read_parquet(r"{RESTAURANTS_PARQUET}")
rest = rest.sort_values(["review_count", "votes"], ascending=[False, False]).reset_index(drop=True)
with open(r"{rest_jsonl}", "w", encoding="utf-8") as f:
    for row in rest.itertuples(index=False):
        f.write(json.dumps({{
            "restaurant_id": str(row.restaurant_id),
            "name": str(row.name or "Unknown Restaurant")[:160],
            "location": str(row.location or "Bangalore")[:120],
            "aggregate_rate": None if pd.isna(row.aggregate_rate) else float(row.aggregate_rate),
            "review_count": int(row.review_count or 0),
        }}, ensure_ascii=False) + "\\n")

rev = pd.read_parquet(r"{REVIEWS_PARQUET}")
with open(r"{rev_jsonl}", "w", encoding="utf-8") as f:
    for row in rev.itertuples(index=False):
        rating = None if pd.isna(row.review_rating) else float(row.review_rating)
        if rating is None and not pd.isna(row.aggregate_rate):
            rating = float(row.aggregate_rate)
        if rating is None:
            rating = 3.0
        rating = max(1.0, min(5.0, rating))
        f.write(json.dumps({{
            "restaurant_id": str(row.restaurant_id),
            "review_text": str(row.review_text or "").strip(),
            "rating": rating,
        }}, ensure_ascii=False) + "\\n")
print("Exported", len(rest), "restaurants and", len(rev), "reviews")
"""
    py_exe = str(REVIEWINTEL_PYTHON if REVIEWINTEL_PYTHON.exists() else sys.executable)
    subprocess.run([py_exe, "-c", export_code], check=True)
    return rest_jsonl, rev_jsonl


def _pg_dsn() -> str:
    url = get_settings().database_url
    return url.replace("postgresql+psycopg://", "postgresql://").replace(
        "postgresql+psycopg2://", "postgresql://"
    )


def import_data() -> None:
    if not RESTAURANTS_PARQUET.exists() or not REVIEWS_PARQUET.exists():
        raise FileNotFoundError(
            f"Processed parquet files not found in {REVIEWINTEL_DIR / 'data' / 'processed'}"
        )

    with SessionLocal() as db:
        seed_database(db)
        elena = db.scalar(select(User).where(User.email == "elena@harborhearth.com"))
        if not elena:
            raise RuntimeError("Primary demo user elena@harborhearth.com missing after seed.")

        dataset_user = db.scalar(
            select(User).where(User.email == "zomato-dataset@reviewintel.local")
        )
        if not dataset_user:
            dataset_user = User(
                full_name="ReviewIntel Zomato Corpus",
                initials="RZ",
                email="zomato-dataset@reviewintel.local",
                hashed_password=hash_password("zomato-corpus-readonly-2026"),
                region="Bangalore, IN",
            )
            db.add(dataset_user)
            db.commit()
            db.refresh(dataset_user)

        elena_id = elena.id
        dataset_user_id = dataset_user.id

        existing_zomato_rest = db.scalar(
            select(Restaurant.id).where(Restaurant.slug.like("zomato-%")).limit(1)
        )
        existing_zomato_rev = db.scalar(
            select(Review.id).where(Review.review_code.like("Z-%")).limit(1)
        )
        if existing_zomato_rest and existing_zomato_rev:
            print("ReviewIntel Zomato dataset is already imported. Skipping.")
            return

    with tempfile.TemporaryDirectory() as tmpdir:
        rest_jsonl, rev_jsonl = _export_parquet_to_jsonl(Path(tmpdir))
        now = datetime.now(timezone.utc)

        with psycopg.connect(_pg_dsn()) as conn:
            with conn.cursor() as cur:
                # 1. Import restaurants
                cur.execute(
                    "SELECT slug, id FROM restaurants WHERE slug LIKE 'zomato-%'"
                )
                slug_to_id = {row[0]: row[1] for row in cur.fetchall()}

                if not slug_to_id:
                    rest_rows = []
                    with open(rest_jsonl, "r", encoding="utf-8") as f:
                        for idx, line in enumerate(f):
                            item = json.loads(line)
                            slug = f"zomato-{item['restaurant_id']}"[:120]
                            owner_id = elena_id if idx < TOP_OWNER_COUNT else dataset_user_id
                            name = item["name"][:160]
                            loc = item["location"] or "Bangalore"
                            short_name = f"{name[:68]} ({loc[:28]})"[:100]
                            region = f"{loc}, Bangalore"[:120]
                            rest_rows.append((slug, owner_id, name, short_name, region, now))

                    with cur.copy(
                        "COPY restaurants (slug, owner_id, name, short_name, region, created_at) FROM STDIN"
                    ) as copy:
                        for row in rest_rows:
                            copy.write_row(row)

                    cur.execute(
                        "SELECT slug, id FROM restaurants WHERE slug LIKE 'zomato-%'"
                    )
                    slug_to_id = {row[0]: row[1] for row in cur.fetchall()}
                    print(f"Inserted {len(slug_to_id)} restaurants.")

                # 2. Import reviews + ratings
                cur.execute("SELECT 1 FROM reviews WHERE review_code LIKE 'Z-%' LIMIT 1")
                if cur.fetchone() is None:
                    start_date = date(2026, 1, 1)
                    reviews_batch = []
                    ratings_pending = []
                    inserted_reviews = 0

                    with open(rev_jsonl, "r", encoding="utf-8") as f:
                        for idx, line in enumerate(f, start=1):
                            item = json.loads(line)
                            text = item["review_text"]
                            if not text:
                                continue
                            slug = f"zomato-{item['restaurant_id']}"[:120]
                            rest_db_id = slug_to_id.get(slug)
                            if not rest_db_id:
                                continue

                            rating = float(item["rating"])
                            nlp = analyze_review_sentiment(text, overall_rating=rating)
                            rev_date = start_date + timedelta(days=(idx * 7) % 334)
                            code = f"Z-{idx:06d}"

                            reviews_batch.append(
                                (
                                    code,
                                    rest_db_id,
                                    text,
                                    nlp["sentiment"],
                                    json.dumps(nlp["aspects"]),
                                    "Verified",
                                    rev_date,
                                    now,
                                )
                            )
                            ratings_pending.append((code, rating, nlp["aspects"]))

                            if len(reviews_batch) >= 10000:
                                with cur.copy(
                                    "COPY reviews (review_code, restaurant_id, review_text, sentiment, aspects, quality_status, review_date, created_at) FROM STDIN"
                                ) as copy:
                                    for rrow in reviews_batch:
                                        copy.write_row(rrow)
                                inserted_reviews += len(reviews_batch)
                                reviews_batch.clear()
                                print(f"Copied {inserted_reviews} reviews...")

                    if reviews_batch:
                        with cur.copy(
                            "COPY reviews (review_code, restaurant_id, review_text, sentiment, aspects, quality_status, review_date, created_at) FROM STDIN"
                        ) as copy:
                            for rrow in reviews_batch:
                                copy.write_row(rrow)
                        inserted_reviews += len(reviews_batch)
                        reviews_batch.clear()

                    cur.execute(
                        "SELECT review_code, id FROM reviews WHERE review_code LIKE 'Z-%'"
                    )
                    code_to_id = {row[0]: row[1] for row in cur.fetchall()}

                    with cur.copy(
                        "COPY review_ratings (review_id, overall_rating, food_score, service_score, cleanliness_score, wait_time_score, created_at) FROM STDIN"
                    ) as copy:
                        for code, rating, aspects in ratings_pending:
                            rev_id = code_to_id.get(code)
                            if not rev_id:
                                continue
                            food_s = rating if ("Food Quality" in aspects or "Taste" in aspects) else None
                            serv_s = rating if "Staff Behaviour" in aspects else None
                            clean_s = rating if "Cleanliness" in aspects else None
                            wait_s = rating if "Waiting Time" in aspects else None
                            copy.write_row(
                                (rev_id, rating, food_s, serv_s, clean_s, wait_s, now)
                            )

                    print(f"Inserted {inserted_reviews} reviews and ratings.")
            conn.commit()


if __name__ == "__main__":
    import_data()
