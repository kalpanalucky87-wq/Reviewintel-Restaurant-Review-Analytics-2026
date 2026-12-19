from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.auth_store import init_auth_db
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models import Restaurant, Review, ReviewRating, User


def _make_client(tmp_path, monkeypatch):
    auth_db = tmp_path / "users.db"
    monkeypatch.setenv("AUTH_SQLITE_PATH", str(auth_db))
    get_settings.cache_clear()
    init_auth_db(auth_db)

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestingSessionLocal() as db:
        owner = User(
            full_name="Owner",
            initials="OW",
            email="owner@reviewintel.in",
            hashed_password="x",
            region="Bangalore",
        )
        db.add(owner)
        db.flush()

        rest = Restaurant(
            slug="zomato-test-req-1",
            owner_id=owner.id,
            name="Test Dosa House",
            short_name="Test Dosa House",
            region="Bangalore",
        )
        db.add(rest)
        db.flush()

        samples = [
            ("Z-101", "sambar is too sweet, less sugar please", 3.0, "Neutral", ["Taste"], date(2026, 1, 5)),
            ("Z-102", "less sugar in sambar please", 3.0, "Neutral", ["Taste"], date(2026, 1, 6)),
            ("Z-103", "please add pesarattu", 4.0, "Positive", ["Food Quality"], date(2026, 1, 7)),
            ("Z-104", "tasty but a bit spicy", 4.0, "Positive", ["Taste"], date(2026, 1, 8)),
            ("Z-105", "bad experience", 1.0, "Negative", ["Staff Behaviour"], date(2026, 1, 9)),
            ("Z-106", "dosa swalpa spicy beku", 3.5, "Neutral", ["Taste"], date(2026, 1, 10)),
            ("Z-107", "sambar was great after recipe change", 5.0, "Positive", ["Taste"], date(2026, 2, 10)),
        ]
        for code, txt, rating, sent, asps, rdate in samples:
            rev = Review(
                review_code=code,
                restaurant_id=rest.id,
                review_text=txt,
                sentiment=sent,
                aspects=asps,
                quality_status="Verified",
                review_date=rdate,
            )
            db.add(rev)
            db.flush()
            db.add(
                ReviewRating(
                    review_id=rev.id,
                    overall_rating=rating,
                    food_score=rating,
                    service_score=rating,
                    cleanliness_score=rating,
                    wait_time_score=rating,
                )
            )
        db.commit()
        rest_id = rest.id

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    login = client.post(
        "/api/auth/login",
        json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
    )
    token = login.json()["access_token"]
    return client, {"Authorization": f"Bearer {token}"}, rest_id


def test_customer_requests_detection_grouping_status_ideas(tmp_path, monkeypatch):
    client, headers, rest_id = _make_client(tmp_path, monkeypatch)
    try:
        res = client.get(f"/api/menu/requests?restaurant_id={rest_id}", headers=headers)
        assert res.status_code == 200
        data = res.json()
        items = data["items"]

        # "bad experience" must NOT be counted as a request
        all_codes = {c for it in items for c in it["review_codes"]}
        assert "Z-105" not in all_codes

        # Sambar "less sweet" merges Z-101 and Z-102 into one row with count 2
        sambar_sweet = next(
            (it for it in items if it["dish_name"] == "Sambar" and it["direction"] == "less sweet"),
            None,
        )
        assert sambar_sweet is not None
        assert sambar_sweet["request_type"] == "Taste change"
        assert sambar_sweet["customer_count"] == 2
        assert set(sambar_sweet["review_codes"]) == {"Z-101", "Z-102"}

        # "please add pesarattu" -> New dish request
        pesarattu = next((it for it in items if it["dish_name"] == "Pesarattu"), None)
        assert pesarattu is not None
        assert pesarattu["request_type"] == "New dish request"

        # "tasty but a bit spicy" -> Taste change (less spicy)
        assert "Z-104" in all_codes

        # "dosa swalpa spicy beku" -> Kannada-English Taste change (more spicy)
        dosa_spicy = next(
            (it for it in items if it["dish_name"] == "Dosa" and it["direction"] == "more spicy"),
            None,
        )
        assert dosa_spicy is not None

        # Mark Sambar request as Done and verify persistence + before/after impact
        st_res = client.put(
            "/api/menu/requests/status",
            headers=headers,
            json={
                "restaurant_id": rest_id,
                "request_key": sambar_sweet["request_key"],
                "status": "Done",
                "owner_note": "Reduced sugar in morning batch",
                "action_date": "2026-02-01",
            },
        )
        assert st_res.status_code == 200

        refreshed = client.get(f"/api/menu/requests?restaurant_id={rest_id}", headers=headers).json()
        done_item = next(it for it in refreshed["items"] if it["request_key"] == sambar_sweet["request_key"])
        assert done_item["status"] == "Done"
        assert done_item["owner_note"] == "Reduced sugar in morning batch"
        assert done_item["impact"] is not None
        assert done_item["impact"]["after_positive_pct"] == 100

        # Add to My ideas and verify
        idea_res = client.post(
            "/api/menu/ideas",
            headers=headers,
            json={
                "restaurant_id": rest_id,
                "request_key": pesarattu["request_key"],
                "title": "Pesarattu",
                "request_type": "New dish request",
                "dish_name": "Pesarattu",
                "support_count": 1,
            },
        )
        assert idea_res.status_code == 201
        ideas = client.get(f"/api/menu/ideas?restaurant_id={rest_id}", headers=headers).json()
        assert len(ideas) == 1
        assert ideas[0]["title"] == "Pesarattu"

        # Filter /api/reviews by review_ids
        id_str = ",".join(str(rid) for rid in sambar_sweet["review_ids"])
        rev_res = client.get(f"/api/reviews?restaurant_id={rest_id}&review_ids={id_str}", headers=headers)
        assert rev_res.status_code == 200
        assert rev_res.json()["total"] == 2
    finally:
        app.dependency_overrides.clear()
