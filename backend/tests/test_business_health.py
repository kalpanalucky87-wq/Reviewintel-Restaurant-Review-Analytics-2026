from datetime import date, timedelta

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
            region="Indiranagar, Bangalore",
        )
        db.add(owner)
        db.flush()

        target = Restaurant(
            slug="zomato-bh-1",
            owner_id=owner.id,
            name="Target Kitchen",
            short_name="Target Kitchen",
            region="Indiranagar, Bangalore",
        )
        peer = Restaurant(
            slug="zomato-bh-peer",
            owner_id=owner.id,
            name="Peer Cafe",
            short_name="Peer Cafe",
            region="Indiranagar, Bangalore",
        )
        isolated = Restaurant(
            slug="zomato-bh-iso",
            owner_id=owner.id,
            name="Isolated Place",
            short_name="Isolated Place",
            region="RemoteTown",
        )
        db.add_all([target, peer, isolated])
        db.flush()

        target_reviews = [
            ("Z-301", "dirty tables and unhygienic washroom", 1.0, "Negative", ["Cleanliness"], date(2026, 1, 2)),
            ("Z-302", "toilet was dirty and floor sticky", 1.5, "Negative", ["Cleanliness"], date(2026, 1, 4)),
            ("Z-303", "hygiene is very poor, flies around", 1.0, "Negative", ["Cleanliness"], date(2026, 1, 6)),
            ("Z-304", "kitchen looked messy and dirty", 2.0, "Negative", ["Cleanliness"], date(2026, 1, 8)),
            ("Z-305", "slow service and long wait", 2.0, "Negative", ["Waiting Time"], date(2026, 1, 10)),
            ("Z-306", "tasty masala dosa", 5.0, "Positive", ["Food Quality", "Taste"], date(2026, 1, 12)),
        ]
        for code, txt, rating, sent, asps, rdate in target_reviews:
            rev = Review(
                review_code=code,
                restaurant_id=target.id,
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

        # Peer reviews for Outsider View
        for idx in range(3):
            prev = Review(
                review_code=f"Z-P{idx}",
                restaurant_id=peer.id,
                review_text="Spotless dining hall and great food",
                sentiment="Positive",
                aspects=["Cleanliness", "Food Quality"],
                quality_status="Verified",
                review_date=date(2026, 1, 15),
            )
            db.add(prev)
            db.flush()
            db.add(
                ReviewRating(
                    review_id=prev.id,
                    overall_rating=4.8,
                    food_score=4.8,
                    service_score=4.5,
                    cleanliness_score=4.9,
                    wait_time_score=4.5,
                )
            )

        db.commit()
        target_id, iso_id = target.id, isolated.id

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
    return client, {"Authorization": f"Bearer {token}"}, target_id, iso_id


def test_business_health_advisor_end_to_end(tmp_path, monkeypatch):
    client, headers, target_id, iso_id = _make_client(tmp_path, monkeypatch)
    try:
        # 1. Risks, Limited evidence, Health Score, Outsider View
        rep = client.get(f"/api/health-advisor/report?restaurant_id={target_id}", headers=headers)
        assert rep.status_code == 200
        data = rep.json()

        risks = {r["key"]: r for r in data["risks"]}
        assert risks["hygiene_cleanliness"]["risk_level"] == "High"
        assert risks["hygiene_cleanliness"]["affected_count"] == 4
        assert len(risks["hygiene_cleanliness"]["review_ids"]) == 4

        # Pricing & Value has < 3 mentions -> Limited evidence
        assert risks["pricing_value"]["risk_level"] == "Limited evidence"
        assert risks["pricing_value"]["limited_evidence"] is True

        # Health score & explanation
        score_before = data["health_score"]
        assert 0 <= score_before <= 100
        assert str(score_before) in data["score_explanation"]

        # Outsider View uses real competitor data + AI disclaimer
        assert data["outsider_view"]["has_competitor_data"] is True
        assert "not a review written by a real owner" in data["outsider_view"]["disclaimer"]

        # Isolated restaurant has no competitor data -> says so
        iso_rep = client.get(f"/api/health-advisor/report?restaurant_id={iso_id}", headers=headers).json()
        assert iso_rep["outsider_view"]["has_competitor_data"] is False

        # 2. Assumptions: mark Wrong -> flags related advice "review_needed"
        verdict_res = client.put(
            "/api/health-advisor/assumptions",
            headers=headers,
            json={
                "restaurant_id": target_id,
                "assumption_key": "sample_representativeness",
                "owner_verdict": "Wrong",
                "owner_note": "Offline dine-in guests are happier.",
            },
        )
        assert verdict_res.status_code == 200
        rep2 = client.get(f"/api/health-advisor/report?restaurant_id={target_id}", headers=headers).json()
        assump = next(a for a in rep2["assumptions"] if a["assumption_key"] == "sample_representativeness")
        assert assump["owner_verdict"] == "Wrong"
        assert assump["review_needed"] is True
        assert rep2["risks"][0]["review_needed"] is True

        # 2b. Explain with AI returns 5-part simple English explanation without changing verdict
        exp_res = client.post(
            "/api/health-advisor/assumptions/explain",
            headers=headers,
            json={"restaurant_id": target_id, "assumption_key": "no_sales_data"},
        )
        assert exp_res.status_code == 200
        exp_data = exp_res.json()
        assert exp_data["suggested_verdict"] == "Not enough data"
        assert exp_data["what_it_means"]
        assert exp_data["what_data_shows"]
        assert exp_data["suggested_note"]
        assert exp_data["one_action"]

        # 3. Action Plan: create overdue task, mark Done -> before/after
        yesterday = (date.today() - timedelta(days=1)).isoformat()
        t_res = client.post(
            "/api/health-advisor/tasks",
            headers=headers,
            json={
                "restaurant_id": target_id,
                "title": "Deep clean washrooms",
                "linked_risk": "Hygiene & Cleanliness",
                "assigned_to": "Cleaner",
                "due_date": yesterday,
                "priority": "High",
            },
        )
        assert t_res.status_code == 201
        tid = t_res.json()["id"]

        rep3 = client.get(f"/api/health-advisor/report?restaurant_id={target_id}", headers=headers).json()
        task_row = next(t for t in rep3["tasks"] if t["id"] == tid)
        assert task_row["is_overdue"] is True

        done_res = client.patch(
            f"/api/health-advisor/tasks/{tid}",
            headers=headers,
            json={"status": "Done"},
        )
        assert done_res.status_code == 200
        rep4 = client.get(f"/api/health-advisor/report?restaurant_id={target_id}", headers=headers).json()
        done_task = next(t for t in rep4["tasks"] if t["id"] == tid)
        assert done_task["status"] == "Done"
        assert done_task["before_after"] is not None

        # 4. CSV export
        csv_res = client.get(f"/api/health-advisor/export-csv?restaurant_id={target_id}", headers=headers)
        assert csv_res.status_code == 200
        assert "Deep clean washrooms" in csv_res.text

        # 5. All 8 example questions produce distinct answers
        prompts = [
            "Why might my restaurant fail?",
            "What are my biggest risks?",
            "What assumptions are you making?",
            "How do I compare with nearby restaurants?",
            "What should I fix first?",
            "Give me an action plan for this month.",
            "What is overdue in my plan?",
            "Has my hygiene improved since I fixed it?",
        ]
        ans_texts = []
        for q in prompts:
            qa = client.post(
                "/api/health-advisor/qa",
                headers=headers,
                json={"restaurant_id": target_id, "question": q, "history": []},
            )
            assert qa.status_code == 200
            ans_texts.append(qa.json()["direct_answer"])
        assert len(set(ans_texts)) == len(prompts)

        # Follow-up question uses context
        fu = client.post(
            "/api/health-advisor/qa",
            headers=headers,
            json={
                "restaurant_id": target_id,
                "question": "What else?",
                "history": [{"question": "How do I compare with nearby restaurants?"}],
            },
        )
        assert fu.status_code == 200
        assert fu.json()["intent"] == "compare_competitors"

        # 6. Score changes when new positive reviews are added
        for idx in range(3):
            client.post(
                "/api/reviews",
                headers=headers,
                json={
                    "restaurant_id": target_id,
                    "review_text": f"Excellent food and spotless tables #{idx}",
                    "overall_rating": 5.0,
                    "sentiment": "Positive",
                    "aspects": ["Food Quality", "Cleanliness"],
                },
            )
        rep5 = client.get(f"/api/health-advisor/report?restaurant_id={target_id}", headers=headers).json()
        assert rep5["health_score"] > score_before
    finally:
        app.dependency_overrides.clear()
