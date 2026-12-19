"""Idempotent CSV-driven seed script for ReviewIntel (SQLite / PostgreSQL)."""

from __future__ import annotations

import csv
import hashlib
import json
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, List

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import Restaurant, Review, ReviewRating, User
from app.models.ambience import AmbienceSuggestion
from app.models.engagement import RestaurantOffer
from app.models.health import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
)
from app.models.menu import MenuDishIdea, MenuItem, ReviewDishExtraction
from app.services.nlp_sentiment import analyze_review_sentiment

SEED_CSV_PATH = Path(__file__).resolve().parent / "seed_data" / "zomato_bangalore_seed.csv"


def _infer_cuisine(cuisines_str: str) -> str:
    low = (cuisines_str or "").lower()
    if "south indian" in low:
        return "South Indian"
    if "north indian" in low or "mughlai" in low or "biryani" in low:
        return "North Indian"
    if "chinese" in low or "asian" in low or "thai" in low:
        return "Asian"
    if "italian" in low or "pizza" in low or "pasta" in low:
        return "Italian"
    if "continental" in low or "burger" in low or "american" in low:
        return "Continental"
    if "dessert" in low or "bakery" in low or "ice cream" in low:
        return "Desserts"
    return "Other"


def _seed_offers_and_health(db: Session, restaurants: List[Restaurant]) -> None:
    """Seed offers, recommendations/ideas, ambience, and business health for primary restaurants."""
    today = date.today()
    primary = next((r for r in restaurants if r.id == 609), restaurants[0] if restaurants else None)
    if not primary:
        return

    # Offers for top 3 restaurants
    for idx, rest in enumerate(restaurants[:3]):
        existing_offer = db.scalar(
            select(RestaurantOffer).where(RestaurantOffer.restaurant_id == rest.id)
        )
        if not existing_offer:
            db.add(
                RestaurantOffer(
                    restaurant_id=rest.id,
                    title=f"Weekday Signature Combo at {rest.short_name}",
                    description="Complimentary filter coffee or beverage with signature breakfast & lunch combos.",
                    price_or_discount="15% OFF",
                    festival_name="Bangalore Foodie Week",
                    start_date=today - timedelta(days=7),
                    end_date=today + timedelta(days=21 + idx * 7),
                    terms="Valid Mon-Fri 11 AM - 4 PM on dine-in orders.",
                    is_paused=False,
                )
            )

    # MenuDishIdea recommendations
    existing_idea = db.scalar(
        select(MenuDishIdea).where(MenuDishIdea.restaurant_id == primary.id)
    )
    if not existing_idea:
        db.add_all(
            [
                MenuDishIdea(
                    restaurant_id=primary.id,
                    request_key="crispy-ghee-roast-dosa",
                    title="Introduce Mini Ghee Roast Tiffin Platter",
                    request_type="New Dish",
                    dish_name="Ghee Roast Dosa",
                    direction="Add morning combo",
                    notes="Frequently praised in breakfast reviews; bundle with filter coffee.",
                    support_count=14,
                ),
                MenuDishIdea(
                    restaurant_id=primary.id,
                    request_key="faster-weekend-parcel",
                    title="Dedicated Express Counter for Takeaway & Coffee",
                    request_type="Service Improvement",
                    dish_name="Filter Coffee",
                    direction="Reduce wait time",
                    notes="Customers mention weekend seating & parcel wait times.",
                    support_count=9,
                ),
            ]
        )

    # Business Health Advisor: Action Tasks, Assumptions, Checklist
    existing_task = db.scalar(
        select(BusinessActionTask).where(BusinessActionTask.restaurant_id == primary.id)
    )
    if not existing_task:
        db.add_all(
            [
                BusinessActionTask(
                    restaurant_id=primary.id,
                    owner_email="owner@reviewintel.in",
                    title="Add express parcel & coffee counter during 8-11 AM peak",
                    linked_risk="Peak-Hour Wait Time",
                    linked_suggestion="Separate dine-in and takeaway queues on weekends.",
                    assigned_to="Floor Manager",
                    due_date=today + timedelta(days=7),
                    priority="High",
                    status="In progress",
                    notes="Track weekend takeaway turnaround under 10 minutes.",
                    review_ids=[],
                ),
                BusinessActionTask(
                    restaurant_id=primary.id,
                    owner_email="owner@reviewintel.in",
                    title="Standardize kitchen hygiene & table-turn checklist",
                    linked_risk="Cleanliness & Table Turnover",
                    linked_suggestion="Run 30-minute dining area wipe-down checks during rush.",
                    assigned_to="Owner",
                    due_date=today + timedelta(days=14),
                    priority="Medium",
                    status="To do",
                    notes="Address cleanliness mentions in mid-rating reviews.",
                    review_ids=[],
                ),
            ]
        )

    existing_assumption = db.scalar(
        select(BusinessAssumptionState).where(
            BusinessAssumptionState.restaurant_id == primary.id
        )
    )
    if not existing_assumption:
        db.add(
            BusinessAssumptionState(
                restaurant_id=primary.id,
                assumption_key="breakfast-rush-bottleneck",
                owner_verdict="Correct",
                owner_note="Verified: 8:30-10:30 AM Saturday/Sunday sees highest wait complaints.",
            )
        )

    existing_check = db.scalar(
        select(BusinessChecklistItem).where(
            BusinessChecklistItem.restaurant_id == primary.id
        )
    )
    if not existing_check:
        db.add_all(
            [
                BusinessChecklistItem(
                    restaurant_id=primary.id,
                    item_key="weekly-hygiene-audit",
                    label="Complete weekly kitchen & dining hygiene audit",
                    is_checked=True,
                ),
                BusinessChecklistItem(
                    restaurant_id=primary.id,
                    item_key="reply-negative-reviews",
                    label="Respond to all new <3 star customer reviews",
                    is_checked=False,
                ),
            ]
        )

    # Ambience suggestion
    existing_amb = db.scalar(
        select(AmbienceSuggestion).where(AmbienceSuggestion.restaurant_id == primary.id)
    )
    if not existing_amb:
        db.add(
            AmbienceSuggestion(
                restaurant_id=primary.id,
                title="Add numbered token display & shaded waiting bench",
                suggestion_text="Weekend morning crowd spills near the entrance counter; add a token display and shaded seating.",
                area_or_aspect="Seating & Queue Area",
                review_ids=[],
                status="To do",
            )
        )


def seed_database(db: Session) -> None:
    """Seed restaurants, reviews, sentiment, menu items, offers, and health from CSV."""
    user = db.scalar(select(User).where(User.email == "elena@harborhearth.com"))
    if not user:
        user = User(
            full_name="Restaurant Owner",
            initials="RO",
            email="elena@harborhearth.com",
            hashed_password=hash_password("demo-password-2026"),
            region="Bangalore, IN",
        )
        db.add(user)
        db.flush()

    if not SEED_CSV_PATH.exists():
        raise FileNotFoundError(f"Seed CSV not found at {SEED_CSV_PATH}")

    seeded_restaurants: List[Restaurant] = []
    today = date.today()

    with SEED_CSV_PATH.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rid = int(row["restaurant_id"])
            slug = f"zomato-{rid}"
            name = (row.get("name") or f"Restaurant {rid}").strip()[:160]
            location = (row.get("location") or "Bangalore").strip()[:120]
            cuisines = (row.get("cuisines") or "").strip()
            cuisine_tag = _infer_cuisine(cuisines)

            rest = db.scalar(select(Restaurant).where(Restaurant.slug == slug))
            if not rest:
                rest = Restaurant(
                    id=rid,
                    slug=slug,
                    owner_id=user.id,
                    name=name,
                    short_name=name[:80],
                    region=location,
                )
                db.add(rest)
                db.flush()
            seeded_restaurants.append(rest)

            # Seed MenuItems from dish_liked
            dishes = [
                d.strip()[:140]
                for d in (row.get("dish_liked") or "").split(",")
                if d.strip()
            ]
            dish_map: Dict[str, str] = {}
            for dish in dishes[:12]:
                dish_map[dish.lower()] = dish
                existing_item = db.scalar(
                    select(MenuItem).where(
                        MenuItem.restaurant_id == rest.id,
                        MenuItem.canonical_name == dish,
                    )
                )
                if not existing_item:
                    db.add(
                        MenuItem(
                            restaurant_id=rest.id,
                            canonical_name=dish,
                            cuisine=cuisine_tag,
                            source="structured_menu",
                            is_hidden=False,
                            aliases=[dish.lower()],
                        )
                    )

            # Seed Reviews, Sentiment, Ratings, and Dish Extractions
            try:
                reviews_data = json.loads(row.get("reviews_json") or "[]")
            except json.JSONDecodeError:
                reviews_data = []

            for idx, rev in enumerate(reviews_data):
                code = f"Z-{rid}-{idx + 1:03d}"
                if db.scalar(select(Review).where(Review.review_code == code)):
                    continue
                text = (rev.get("text") or "").strip()
                if not text:
                    continue
                rating = float(rev.get("rating") or 3.5)
                rating = max(1.0, min(5.0, rating))
                nlp = analyze_review_sentiment(text, rating)
                sentiment = nlp["sentiment"]
                aspects = nlp["aspects"]
                rev_date = today - timedelta(days=(idx * 4) % 180)
                content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]

                review = Review(
                    review_code=code,
                    restaurant_id=rest.id,
                    review_text=text,
                    sentiment=sentiment,
                    aspects=aspects,
                    quality_status="Verified",
                    review_date=rev_date,
                )
                db.add(review)
                db.flush()

                db.add(
                    ReviewRating(
                        review_id=review.id,
                        overall_rating=rating,
                        food_score=rating if ("Food Quality" in aspects or "Taste" in aspects) else None,
                        service_score=rating if "Staff Behaviour" in aspects else None,
                        cleanliness_score=rating if "Cleanliness" in aspects else None,
                        wait_time_score=rating if "Waiting Time" in aspects else None,
                    )
                )

                low_text = text.lower()
                for dish_low, canonical in dish_map.items():
                    if dish_low in low_text:
                        db.add(
                            ReviewDishExtraction(
                                restaurant_id=rest.id,
                                review_id=review.id,
                                canonical_dish=canonical,
                                matched_text=canonical,
                                cuisine=cuisine_tag,
                                sentiment=sentiment,
                                confidence=0.85,
                                attributes={"source": "csv_seed"},
                                content_hash=content_hash,
                                model_version="seed-v1",
                            )
                        )

    _seed_offers_and_health(db, seeded_restaurants)
    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_database(session)
    print("Seed completed successfully.")
