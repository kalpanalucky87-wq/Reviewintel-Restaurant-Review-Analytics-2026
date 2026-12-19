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
            slug="zomato-amb-1",
            owner_id=owner.id,
            name="Ambience Bistro",
            short_name="Ambience Bistro",
            region="Bangalore",
        )
        db.add(rest)
        db.flush()

        samples = [
            ("Z-201", "loved the window seats and bright lighting", 5.0, "Positive", ["Ambience"], date(2026, 1, 5)),
            ("Z-202", "toilet was dirty and smelly", 1.5, "Negative", ["Cleanliness"], date(2026, 1, 10)),
            ("Z-203", "nice decor but dirty tables", 3.0, "Neutral", ["Ambience", "Cleanliness"], date(2026, 1, 15)),
            ("Z-204", "very noisy and loud music, cramped seating", 2.0, "Negative", ["Ambience"], date(2026, 1, 20)),
            ("Z-205", "aesthetic interior, great for photos and warm lighting", 5.0, "Positive", ["Ambience"], date(2026, 2, 1)),
            ("Z-206", "dull lighting and uncomfortable chairs", 2.0, "Negative", ["Ambience"], date(2026, 2, 5)),
            ("Z-207", "food was great and price was reasonable", 5.0, "Positive", ["Food Quality", "Price"], date(2026, 2, 6)),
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
    token = client.post(
        "/api/auth/login",
        json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
    ).json()["access_token"]
    return client, {"Authorization": f"Bearer {token}"}, rest_id


def test_ambience_good_vs_bad_qa_followup_and_suggestions(tmp_path, monkeypatch):
    client, headers, rest_id = _make_client(tmp_path, monkeypatch)
    try:
        # 1. Good vs Bad analysis
        ana = client.get(f"/api/ambience/analysis?restaurant_id={rest_id}", headers=headers)
        assert ana.status_code == 200
        data = ana.json()

        # Window seats positive (Z-201), Washroom negative (Z-202), Rooftop unmentioned
        areas = {a["area"]: a for a in data["areas"]}
        assert areas["Window seats"]["positive_count"] == 1
        assert areas["Window seats"]["negative_count"] == 0
        assert areas["Washroom"]["negative_count"] == 1
        assert areas["Rooftop"]["label"] == "No feedback yet"

        # "nice decor but dirty tables" -> positive Decor AND negative Cleanliness + Tables
        likes = {l["aspect"]: l for l in data["likes"]}
        dislikes = {d["aspect"]: d for d in data["dislikes"]}
        assert "Decor" in likes
        assert "Cleanliness" in dislikes
        clean_tables = next(c for c in data["cleanliness"] if c["area"] == "Tables")
        assert clean_tables["complaint_count"] == 1

        # 2. All 8 example questions give distinct, relevant answers
        example_questions = [
            "Which spot do customers like most?",
            "Which spot do customers dislike?",
            "Are customers complaining about cleanliness?",
            "Which area looks attractive for photos?",
            "Why do customers say the place feels dull or uncomfortable?",
            "What should I fix first?",
            "Is my ambience improving over time?",
            "What do customers appreciate most about the environment?",
        ]
        answers = []
        for q in example_questions:
            r = client.post(
                "/api/ambience/qa",
                headers=headers,
                json={"restaurant_id": rest_id, "question": q, "history": []},
            )
            assert r.status_code == 200
            answers.append(r.json()["direct_answer"])
        assert len(set(answers)) == len(example_questions)

        # 3. Follow-up question uses earlier context
        followup = client.post(
            "/api/ambience/qa",
            headers=headers,
            json={
                "restaurant_id": rest_id,
                "question": "and what about the washroom?",
                "history": [{"question": "Which spot do customers like most?"}],
            },
        )
        assert followup.status_code == 200
        fu_data = followup.json()
        assert fu_data["area_or_aspect"] == "Washroom"
        assert fu_data["what_customers_said"]["negative_count"] == 1

        # 4. Question with no evidence -> not_enough_data
        no_ev = client.post(
            "/api/ambience/qa",
            headers=headers,
            json={"restaurant_id": rest_id, "question": "How is the rooftop?", "history": []},
        )
        assert no_ev.status_code == 200
        assert no_ev.json()["not_enough_data"] is True
        assert "Not enough data" in no_ev.json()["direct_answer"]

        # 5. Ask AI routes ambience questions to same logic
        ask_ai = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": rest_id, "question": "Are customers complaining about cleanliness?"},
        )
        assert ask_ai.status_code == 200
        headings = [s["heading"] for s in ask_ai.json()["sections"]]
        assert "Direct Answer" in headings
        assert "What Customers Said" in headings
        assert "AI Suggestion" in headings

        # 6. Suggestions persistence (To do -> In progress -> Done)
        created = client.post(
            "/api/ambience/suggestions",
            headers=headers,
            json={
                "restaurant_id": rest_id,
                "title": "Washroom: Fix cleanliness",
                "suggestion_text": "Add 30-min check-off log.",
                "area_or_aspect": "Washroom",
                "review_ids": fu_data["review_ids"],
            },
        )
        assert created.status_code == 201
        sid = created.json()["id"]
        patched = client.patch(
            f"/api/ambience/suggestions/{sid}",
            headers=headers,
            json={"status": "Done"},
        )
        assert patched.status_code == 200
        assert patched.json()["status"] == "Done"
    finally:
        app.dependency_overrides.clear()
