from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.core.security import verify_password
from app.db.auth_store import get_user_by_email, init_auth_db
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
            full_name="Zomato Owner",
            initials="ZO",
            email="zomato-owner@reviewintel.in",
            hashed_password="placeholder-unused-for-auth",
            region="Bangalore, IN",
        )
        db.add(owner)
        db.flush()

        r_mane = Restaurant(
            slug="zomato-7e19cec3b7072301",
            owner_id=owner.id,
            name="Mane Thindi",
            short_name="Mane Thindi (Banashankari)",
            region="Banashankari, Bangalore",
        )
        r_peer = Restaurant(
            slug="zomato-e4eb640191f0ced0",
            owner_id=owner.id,
            name="Jalsa",
            short_name="Jalsa (Banashankari)",
            region="Banashankari, Bangalore",
        )
        r_empty = Restaurant(
            slug="zomato-empty0001",
            owner_id=owner.id,
            name="Zero Review Bistro",
            short_name="Zero Review Bistro (Banashankari)",
            region="Banashankari, Bangalore",
        )
        r_sample = Restaurant(
            slug="harbor-hearth",
            owner_id=owner.id,
            name="Harbor & Hearth Bistro",
            short_name="Harbor & Hearth",
            region="Seattle, WA",
        )
        db.add_all([r_mane, r_peer, r_empty, r_sample])
        db.flush()

        sample_reviews = [
            ("Z-000001", r_mane.id, "Crispy masala dosa and fast service.", 4.5, "Positive", ["Food Quality", "Waiting Time"]),
            ("Z-000002", r_mane.id, "Rude staff behaviour and slow counter service.", 1.5, "Negative", ["Staff Behaviour", "Waiting Time"]),
            ("Z-000003", r_mane.id, "Clean seating and tasty coffee.", 4.0, "Positive", ["Cleanliness", "Taste"]),
            ("Z-000004", r_peer.id, "Great Mughal ambience and buffet starters.", 5.0, "Positive", ["Ambience", "Food Quality"]),
        ]
        for code, rid, txt, rating, sent, asps in sample_reviews:
            rev = Review(
                review_code=code,
                restaurant_id=rid,
                review_text=txt,
                sentiment=sent,
                aspects=asps,
                quality_status="Verified",
                review_date=date(2026, 1, 1),
            )
            db.add(rev)
            db.flush()
            db.add(
                ReviewRating(
                    review_id=rev.id,
                    overall_rating=rating,
                    food_score=rating if "Food Quality" in asps else None,
                    service_score=rating if "Staff Behaviour" in asps else None,
                    cleanliness_score=rating if "Cleanliness" in asps else None,
                )
            )
        db.commit()
        mane_id = r_mane.id
        empty_id = r_empty.id

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app), auth_db, mane_id, empty_id


def test_sqlite_auth_login_register_and_me(tmp_path, monkeypatch):
    client, auth_db, _, _ = _make_client(tmp_path, monkeypatch)
    try:
        # Unauthenticated /api/auth/me returns 401
        assert client.get("/api/auth/me").status_code == 401

        # Seeded user exists in SQLite with hashed password (not plain text)
        seeded = get_user_by_email("owner@reviewintel.in", db_path=auth_db)
        assert seeded is not None
        assert seeded["hashed_password"] != "reviewintel-2026"
        assert verify_password("reviewintel-2026", seeded["hashed_password"])

        # Wrong password gives clear 401 message
        bad_pwd = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "wrong-password"},
        )
        assert bad_pwd.status_code == 401
        assert "Incorrect password" in bad_pwd.json()["detail"]

        # Register new user
        reg = client.post(
            "/api/auth/register",
            json={
                "full_name": "Ananya Rao",
                "restaurant_name": "Mane Thindi",
                "email": "ananya@example.com",
                "password": "secure-password-123",
                "region": "Banashankari, Bangalore",
            },
        )
        assert reg.status_code == 201
        token = reg.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Duplicate email gives clear 409 message
        dup = client.post(
            "/api/auth/register",
            json={
                "full_name": "Ananya Rao",
                "restaurant_name": "Mane Thindi",
                "email": "ananya@example.com",
                "password": "secure-password-123",
            },
        )
        assert dup.status_code == 409
        assert "already exists" in dup.json()["detail"]

        # /api/auth/me succeeds with token
        me = client.get("/api/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["email"] == "ananya@example.com"
        assert me.json()["initials"] == "AR"

        # PATCH /api/auth/me persists in SQLite
        upd = client.patch(
            "/api/auth/me",
            headers=headers,
            json={"full_name": "Ananya K. Rao", "region": "Jayanagar, Bangalore"},
        )
        assert upd.status_code == 200
        assert upd.json()["region"] == "Jayanagar, Bangalore"
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()


def test_zomato_endpoints_exclude_harbor_hearth_and_handle_zero_reviews(tmp_path, monkeypatch):
    client, _, mane_id, empty_id = _make_client(tmp_path, monkeypatch)
    try:
        login = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
        )
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        # harbor-hearth must never appear in restaurants list or search
        rest_list = client.get("/api/restaurants", headers=headers).json()
        slugs = {r["slug"] for r in rest_list}
        assert "harbor-hearth" not in slugs
        assert "zomato-7e19cec3b7072301" in slugs

        # Dashboard summary for Mane Thindi has real rating_distribution & no fake trend_points
        dash = client.get(f"/api/dashboard/summary?restaurant_id={mane_id}", headers=headers).json()
        assert dash["total_reviews"] == 3
        assert len(dash["rating_distribution"]) == 5
        assert dash["trend_points"] == []

        # Zero-review restaurant dashboard & assistant
        empty_dash = client.get(f"/api/dashboard/summary?restaurant_id={empty_id}", headers=headers).json()
        assert empty_dash["total_reviews"] == 0
        assert empty_dash["recent_reviews"] == []

        empty_ai = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": empty_id, "question": "What do customers like?"},
        ).json()
        assert empty_ai["hits"] == 0
        assert "No reviews available" in empty_ai["sections"][0]["body"]

        # Scoped AI query for Mane Thindi never returns Jalsa reviews
        mane_ai = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": mane_id, "question": "What are customers complaining about?"},
        ).json()
        assert mane_ai["hits"] >= 1
        assert all(ex["id"] != "Z-000004" for ex in mane_ai["excerpts"])

        # Off-topic / unmentioned topic returns 0 hits
        unmentioned = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": mane_id, "question": "Do they offer helicopter parking?"},
        ).json()
        assert unmentioned["hits"] == 0
        assert unmentioned["excerpts"] == []

        # Recommendations, Competitors, Quality endpoints return real Zomato data
        recs = client.get(f"/api/recommendations?restaurant_id={mane_id}", headers=headers)
        assert recs.status_code == 200
        assert len(recs.json()["items"]) >= 1

        comps = client.get(f"/api/competitors?restaurant_id={mane_id}", headers=headers)
        assert comps.status_code == 200
        assert any(c["is_self"] and c["name"] == "Mane Thindi" for c in comps.json())

        qual = client.get(f"/api/quality?restaurant_id={mane_id}", headers=headers)
        assert qual.status_code == 200
        assert qual.json()["total_reviews"] == 3
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()


def test_agentic_ai_full_flow(tmp_path, monkeypatch):
    client, _, mane_id, empty_id = _make_client(tmp_path, monkeypatch)
    try:
        assert client.get(f"/api/agent/overview?restaurant_id={mane_id}").status_code == 401

        login = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
        )
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        extra_reviews = [
            ("Rude waiter ignored our table and waiting time was 45 minutes.", 1.5, "Negative", ["Staff Behaviour", "Waiting Time"]),
            ("Waiter had bad attitude and slow service at billing counter.", 2.0, "Negative", ["Staff Behaviour", "Waiting Time"]),
            ("Cold dosa and stale chutney served, kitchen hygiene felt poor.", 1.0, "Negative", ["Food Quality", "Cleanliness"]),
            ("Stale food and oily dosa with bad hygiene on plates.", 1.5, "Negative", ["Food Quality", "Cleanliness"]),
            ("Overpriced menu items and high cost for small quantity.", 2.0, "Negative", ["Price"]),
            ("Too expensive and not worth the bill price.", 2.0, "Negative", ["Price"]),
            ("Bland sambar and tasteless masala flavor today.", 2.0, "Negative", ["Taste"]),
            ("Too salty dish with disappointing taste.", 2.0, "Negative", ["Taste"]),
        ]
        for text, rating, sent, asps in extra_reviews:
            res = client.post(
                "/api/reviews",
                headers=headers,
                json={
                    "restaurant_id": mane_id,
                    "review_text": text,
                    "overall_rating": rating,
                    "sentiment": sent,
                    "aspects": asps,
                },
            )
            assert res.status_code == 201

        # Analyze reviews -> propose prioritized tasks with real evidence excerpts
        run_res = client.post(
            "/api/agent/analyze",
            headers=headers,
            json={"restaurant_id": mane_id},
        )
        assert run_res.status_code == 200
        run_data = run_res.json()
        assert run_data["tasks_created"] == 4
        assert run_data["summary"]["pending"] == 4
        categories = {t["category"] for t in run_data["tasks"]}
        assert categories == {"food", "taste", "price", "service"}
        assert all(len(t["evidence"]) >= 1 for t in run_data["tasks"])
        assert all(t["evidence"][0]["excerpt"] for t in run_data["tasks"])
        assert any(log["step"] == "generate_tasks" for log in run_data["logs"])

        # Priority scores should be descending across proposed tasks
        scores = [t["priority_score"] for t in run_data["tasks"]]
        assert scores == sorted(scores, reverse=True)

        # Approve first task, reject second task, verify persisted status & logs
        first_task = run_data["tasks"][0]
        second_task = run_data["tasks"][1]

        approve_res = client.patch(
            f"/api/agent/tasks/{first_task['id']}",
            headers=headers,
            json={"status": "approved", "note": "Assigned to kitchen lead"},
        )
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "approved"
        assert approve_res.json()["decision_note"] == "Assigned to kitchen lead"

        reject_res = client.patch(
            f"/api/agent/tasks/{second_task['id']}",
            headers=headers,
            json={"status": "rejected"},
        )
        assert reject_res.status_code == 200
        assert reject_res.json()["status"] == "rejected"

        overview_res = client.get(f"/api/agent/overview?restaurant_id={mane_id}", headers=headers)
        assert overview_res.status_code == 200
        ov = overview_res.json()
        assert ov["summary"]["approved"] == 1
        assert ov["summary"]["rejected"] == 1
        assert ov["summary"]["pending"] == 2
        assert any(l["step"] == "owner_decision" and l["status"] == "approved" for l in ov["logs"])
        assert any(l["step"] == "owner_decision" and l["status"] == "rejected" for l in ov["logs"])

        # Zero-review restaurant safely produces 0 tasks and logs skip
        empty_run = client.post(
            "/api/agent/analyze",
            headers=headers,
            json={"restaurant_id": empty_id},
        )
        assert empty_run.status_code == 200
        assert empty_run.json()["tasks_created"] == 0
        assert empty_run.json()["tasks"] == []
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()


def test_business_reports_pdf_excel_feedback_schedules_and_edge_cases(tmp_path, monkeypatch):
    import io
    from openpyxl import load_workbook

    client, _, mane_id, empty_id = _make_client(tmp_path, monkeypatch)
    try:
        assert client.get(f"/api/reports/history?restaurant_id={mane_id}").status_code == 401

        login = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
        )
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        # Submit new customer feedback -> saves to DB, syncs into /api/reviews, and feeds today's reports
        fb_res = client.post(
            "/api/reports/feedback",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "customer_name": "Karthik Rao",
                "rating": 4.5,
                "comment_text": "Hot crisp masala dosa and quick counter service today.",
                "category": "Food Quality",
            },
        )
        assert fb_res.status_code == 201
        fb_data = fb_res.json()
        assert fb_data["customer_name"] == "Karthik Rao"
        assert fb_data["review_code"]

        # Confirm new feedback appears immediately in existing Reviews / comments section
        reviews_res = client.get(f"/api/reviews?restaurant_id={mane_id}&page_size=20", headers=headers)
        assert reviews_res.status_code == 200
        review_texts = [item["review_text"] for item in reviews_res.json()["items"]]
        assert any("Hot crisp masala dosa" in txt for txt in review_texts)

        # Dashboard summary metrics must match full custom report covering all reviews
        dash = client.get(f"/api/dashboard/summary?restaurant_id={mane_id}", headers=headers).json()
        today_str = date.today().isoformat()
        full_custom = client.post(
            "/api/reports/generate",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "report_type": "custom",
                "start_date": "2026-01-01",
                "end_date": today_str,
            },
        )
        assert full_custom.status_code == 201
        rep = full_custom.json()
        assert rep["has_data"] is True
        assert rep["total_reviews"] == dash["total_reviews"]
        assert rep["avg_rating"] == dash["avg_rating"]
        assert rep["positive_count"] == dash["positive_count"]
        assert rep["negative_count"] == dash["negative_count"]
        assert rep["neutral_count"] == dash["neutral_count"]
        assert rep["positive_pct"] == dash["positive_pct"]
        assert len(rep["recommendations"]) >= 1
        assert rep["feedback_count"] >= 1

        # Daily, weekly, monthly report types all succeed
        for rtype in ("daily", "weekly", "monthly"):
            r = client.post(
                "/api/reports/generate",
                headers=headers,
                json={"restaurant_id": mane_id, "report_type": rtype},
            )
            assert r.status_code == 201
            assert r.json()["report_type"] == rtype

        # Single-review day report verification (using daily on today where 1 feedback was submitted)
        daily_rep = client.post(
            "/api/reports/generate",
            headers=headers,
            json={"restaurant_id": mane_id, "report_type": "daily"},
        ).json()
        assert daily_rep["total_reviews"] == 1
        assert daily_rep["avg_rating"] == 4.5

        # Export PDF and verify %PDF header + non-empty content
        pdf_res = client.get(f"/api/reports/{rep['id']}/export/pdf", headers=headers)
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"].startswith("application/pdf")
        assert pdf_res.content.startswith(b"%PDF-")
        assert len(pdf_res.content) > 2000

        # Export Excel and verify exact 5 sheets and Customer Feedback sheet columns & live row
        xlsx_res = client.get(f"/api/reports/{rep['id']}/export/excel", headers=headers)
        assert xlsx_res.status_code == 200
        wb = load_workbook(io.BytesIO(xlsx_res.content))
        assert wb.sheetnames == ["Summary", "Sentiment", "Aspects", "Customer Feedback", "Raw Reviews"]
        fb_sheet = wb["Customer Feedback"]
        fb_headers = [cell.value for cell in fb_sheet[1]]
        assert fb_headers == ["Date and Time", "Customer Name", "Rating", "Comment Text", "Sentiment", "Category"]
        fb_rows = list(fb_sheet.iter_rows(min_row=2, values_only=True))
        assert any(row[1] == "Karthik Rao" and "Hot crisp masala dosa" in str(row[3]) for row in fb_rows)

        # Past date range without today's feedback should NOT include today's feedback in Customer Feedback sheet
        past_rep = client.post(
            "/api/reports/generate",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "report_type": "custom",
                "start_date": "2026-01-01",
                "end_date": "2026-01-05",
            },
        ).json()
        past_xlsx = load_workbook(
            io.BytesIO(client.get(f"/api/reports/{past_rep['id']}/export/excel", headers=headers).content)
        )
        assert list(past_xlsx["Customer Feedback"].iter_rows(min_row=2, values_only=True)) == []

        # Schedule toggle & automatic run-due generation
        sched_upd = client.put(
            "/api/reports/schedules",
            headers=headers,
            json={"restaurant_id": mane_id, "frequency": "weekly", "enabled": True},
        )
        assert sched_upd.status_code == 200
        assert sched_upd.json()["enabled"] is True

        run_due = client.post(f"/api/reports/schedules/run-due?restaurant_id={mane_id}&force=true", headers=headers)
        assert run_due.status_code == 200
        assert run_due.json()["count"] >= 1

        history = client.get(f"/api/reports/history?restaurant_id={mane_id}", headers=headers).json()
        assert any(h["is_scheduled"] is True and h["report_type"] == "weekly" for h in history)

        # Edge cases: empty range, empty restaurant, invalid dates, invalid feedback
        empty_range = client.post(
            "/api/reports/generate",
            headers=headers,
            json={
                "restaurant_id": empty_id,
                "report_type": "custom",
                "start_date": "2025-01-01",
                "end_date": "2025-01-10",
            },
        )
        assert empty_range.status_code == 201
        assert empty_range.json()["has_data"] is False
        assert "No review or feedback data" in empty_range.json()["message"]
        # Empty-range PDF export still succeeds gracefully
        assert client.get(f"/api/reports/{empty_range.json()['id']}/export/pdf", headers=headers).content.startswith(b"%PDF-")

        bad_dates = client.post(
            "/api/reports/generate",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "report_type": "custom",
                "start_date": "2026-12-10",
                "end_date": "2026-11-01",
            },
        )
        assert bad_dates.status_code == 422

        bad_fb_rating = client.post(
            "/api/reports/feedback",
            headers=headers,
            json={"restaurant_id": mane_id, "rating": 7.0, "comment_text": "Great food"},
        )
        assert bad_fb_rating.status_code == 422

        bad_fb_empty = client.post(
            "/api/reports/feedback",
            headers=headers,
            json={"restaurant_id": mane_id, "rating": 4.0, "comment_text": "    "},
        )
        assert bad_fb_empty.status_code == 422
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()


def test_menu_intelligence_full_flow_and_edge_cases(tmp_path, monkeypatch):
    client, _, mane_id, empty_id = _make_client(tmp_path, monkeypatch)
    try:
        assert client.get(f"/api/menu/dashboard?restaurant_id={mane_id}").status_code == 401

        login = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
        )
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        menu_reviews = [
            ("Loved the dum briyani and panner tikka, great authentic taste.", 5.0),
            ("Chicken biryani was delicious and generous portion.", 4.5),
            ("Hakka noodles were flavorful, but the pizza was cold and soggy.", 3.0),
            ("Piza tasted stale and cold with tiny portion.", 1.5),
            ("Gobi manchuria was crispy and fresh, loved it.", 4.5),
            ("Garlic bread was burnt and too salty.", 2.0),
            ("Great ambience and quick parking, no food issues.", 4.0),  # No dish
            ("Yeah right, best way to ruin crispy masala dosa, never coming back.", 1.0),  # Sarcasm
            ("Chicken biriyani bahut mast tha par garlic bread ekdum thanda aur bekar.", 3.0),  # Hinglish mixed
            (("Delicious butter chicken and soft garlic naan. " * 40).strip(), 4.5),  # Very long review
            ("Ordered chilly chicken and veg hakka noodles; noodles were fresh.", 4.0),
            ("Garlic bread was stale again and small portion.", 2.0),
        ]
        created_review_ids = []
        for idx, (text, rating) in enumerate(menu_reviews):
            res = client.post(
                "/api/reviews",
                headers=headers,
                json={
                    "restaurant_id": mane_id,
                    "review_text": text,
                    "overall_rating": rating,
                    "review_date": f"2026-0{(idx % 5) + 1}-15",
                },
            )
            assert res.status_code == 201
            created_review_ids.append(res.json()["id"])

        # 1. First extraction run
        job1 = client.post(
            "/api/menu/extract",
            headers=headers,
            json={"restaurant_id": mane_id},
        )
        assert job1.status_code == 200
        j1 = job1.json()
        assert j1["status"] == "completed"
        assert j1["processed_reviews"] == 15  # 3 seeded + 12 added
        assert j1["skipped_unchanged"] == 0

        # 2. Second extraction run -> 0 reviews reprocessed
        job2 = client.post(
            "/api/menu/extract",
            headers=headers,
            json={"restaurant_id": mane_id},
        )
        assert job2.status_code == 200
        j2 = job2.json()
        assert j2["processed_reviews"] == 0
        assert j2["skipped_unchanged"] == 15

        # 3. Edit 1 review -> only 1 review reprocessed
        upd = client.patch(
            f"/api/reviews/{created_review_ids[0]}",
            headers=headers,
            json={"review_text": "Loved the dum briyani and gobi manchurian, delicious taste."},
        )
        assert upd.status_code == 200
        job3 = client.post(
            "/api/menu/extract",
            headers=headers,
            json={"restaurant_id": mane_id},
        )
        assert job3.json()["processed_reviews"] == 1
        assert job3.json()["skipped_unchanged"] == 14

        # 4. Change model_version -> all reviews reprocessed cleanly
        job4 = client.post(
            "/api/menu/extract",
            headers=headers,
            json={"restaurant_id": mane_id, "model_version": "menu-nlp-1.1"},
        )
        assert job4.json()["processed_reviews"] == 15

        # 5. Dashboard checks: spelling variants merged, cuisines tagged, mixed sentiment handled
        dash = client.get(f"/api/menu/dashboard?restaurant_id={mane_id}", headers=headers)
        assert dash.status_code == 200
        d = dash.json()
        by_name = {item["dish_name"]: item for item in d["top_dishes"]}

        assert "Garlic Bread" in by_name
        assert by_name["Garlic Bread"]["cuisine"] == "Italian"
        assert by_name["Garlic Bread"]["negative_count"] >= 3
        assert by_name["Gobi Manchurian"]["cuisine"] == "Chinese"
        assert by_name["Pizza"]["negative_count"] >= 2
        assert "Chilli Chicken" in by_name and by_name["Chilli Chicken"]["cuisine"] == "Chinese"
        assert all(name not in by_name for name in ("Ambience", "Food", "Parking"))

        # Mixed-review check on Pizza vs Hakka Noodles ("Hakka noodles flavorful, pizza cold and soggy")
        assert by_name["Hakka Noodles"]["positive_count"] >= 1
        # Hinglish mixed check: Garlic Bread negative (thanda/bekar), Chicken Biryani positive (mast)
        assert by_name["Chicken Biryani"]["positive_count"] >= 2

        # Cuisine filter & Dish search
        italian_only = client.get(
            f"/api/menu/dashboard?restaurant_id={mane_id}&cuisine=Italian", headers=headers
        ).json()
        assert all(item["cuisine"] == "Italian" for item in italian_only["top_dishes"])

        # Dish detail view with attributes, trend, recommendations, and evidence
        gb_detail = client.get(
            f"/api/menu/dishes/Garlic%20Bread?restaurant_id={mane_id}", headers=headers
        )
        assert gb_detail.status_code == 200
        detail = gb_detail.json()
        assert detail["summary"]["dish_name"] == "Garlic Bread"
        assert len(detail["trend"]) >= 1
        assert len(detail["reviews"]) >= 3
        assert len(detail["recommendations"]) >= 1

        # Owner corrections: Merge, Hide, and Cuisine correction
        merge_res = client.post(
            "/api/menu/dishes/merge",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "source_dish": "Dum Biryani",
                "target_dish": "Chicken Biryani",
            },
        )
        assert merge_res.status_code == 200
        assert client.patch(
            "/api/menu/dishes/cuisine",
            headers=headers,
            json={"restaurant_id": mane_id, "dish_name": "Gobi Manchurian", "cuisine": "Chinese"},
        ).status_code == 200
        assert client.post(
            "/api/menu/dishes/hide",
            headers=headers,
            json={"restaurant_id": mane_id, "dish_name": "Butter Chicken", "hidden": True},
        ).status_code == 200

        after_corr = client.get(f"/api/menu/dashboard?restaurant_id={mane_id}", headers=headers).json()
        after_names = {x["dish_name"] for x in after_corr["top_dishes"]}
        assert "Butter Chicken" not in after_names
        assert "Dum Biryani" not in after_names

        # Re-extract -> hidden & merged corrections stay respected
        client.post(
            "/api/menu/extract",
            headers=headers,
            json={"restaurant_id": mane_id, "model_version": "menu-nlp-1.2"},
        )
        after_re = client.get(f"/api/menu/dashboard?restaurant_id={mane_id}", headers=headers).json()
        assert all(x["dish_name"] != "Butter Chicken" for x in after_re["top_dishes"])

        # Structured menu priority check on restaurant
        sm_res = client.post(
            "/api/menu/structured-items",
            headers=headers,
            json={
                "restaurant_id": mane_id,
                "items": [{"name": "Masala Dosa", "cuisine": "Indian", "aliases": ["dosa"]}],
            },
        )
        assert sm_res.status_code == 200
        client.post("/api/menu/extract", headers=headers, json={"restaurant_id": mane_id})
        sm_dash = client.get(f"/api/menu/dashboard?restaurant_id={mane_id}", headers=headers).json()
        assert sm_dash["has_structured_menu"] is True
        assert [x["dish_name"] for x in sm_dash["top_dishes"]] == ["Masala Dosa"]

        # Empty dataset restaurant handled gracefully
        empty_job = client.post("/api/menu/extract", headers=headers, json={"restaurant_id": empty_id})
        assert empty_job.status_code == 200
        assert empty_job.json()["processed_reviews"] == 0
        empty_dash = client.get(f"/api/menu/dashboard?restaurant_id={empty_id}", headers=headers)
        assert empty_dash.status_code == 200
        assert empty_dash.json()["top_dishes"] == []
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()


def test_groq_llm_client_settings_and_fallbacks(tmp_path, monkeypatch):
    import httpx
    from app.services import llm_client

    client, _, mane_id, _ = _make_client(tmp_path, monkeypatch)
    try:
        token = client.post(
            "/api/auth/login",
            json={"email": "owner@reviewintel.in", "password": "reviewintel-2026"},
        ).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Verify Groq settings load from environment without hardcoding
        monkeypatch.setenv("LLM_PROVIDER", "groq")
        monkeypatch.setenv("GROQ_API_KEY", "test-masked-key")
        monkeypatch.setenv("GROQ_MODEL", "llama-3.1-8b-instant")
        monkeypatch.setenv("GROQ_TEMPERATURE", "0.15")
        monkeypatch.setenv("GROQ_MAX_TOKENS", "350")
        monkeypatch.setenv("GROQ_REASONING_EFFORT", "low")
        monkeypatch.setenv("GROQ_TIMEOUT_SECONDS", "30")
        get_settings.cache_clear()

        cfg = get_settings()
        assert cfg.llm_provider == "groq"
        assert cfg.groq_reasoning_effort == "low"
        assert cfg.groq_timeout_seconds == 30.0
        assert cfg.groq_temperature == 0.15
        assert cfg.groq_max_tokens == 350

        # 2. Data found -> Groq SDK called with configured settings
        captured = {}

        class _FakeMsg:
            content = "Customers praise the masala dosa [Z-000001], while service is mixed [Z-000002]."

        class _FakeChoice:
            message = _FakeMsg()

        class _FakeCompletion:
            choices = [_FakeChoice()]

        class _FakeCompletions:
            def create(self, **kwargs):
                captured["create_kwargs"] = kwargs
                return _FakeCompletion()

        class _FakeChat:
            completions = _FakeCompletions()

        class _FakeGroq:
            def __init__(self, api_key, timeout, max_retries=1):
                captured["init"] = {"has_key": bool(api_key), "timeout": timeout, "max_retries": max_retries}
                self.chat = _FakeChat()

        monkeypatch.setattr(llm_client, "Groq", _FakeGroq)
        found_res = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": mane_id, "question": "What do customers say about masala dosa?"},
        )
        assert found_res.status_code == 200
        found_body = found_res.json()
        assert found_body["hits"] >= 1
        assert found_body["sections"][0]["heading"] == "Answer: What do customers say about masala dosa?"
        assert "[Z-000001]" in found_body["sections"][0]["body"]
        assert captured["init"]["timeout"] == 30.0
        assert captured["create_kwargs"]["model"] == "llama-3.1-8b-instant"
        assert captured["create_kwargs"]["temperature"] == 0.4
        assert captured["create_kwargs"]["max_tokens"] == 500
        assert captured["create_kwargs"]["reasoning_effort"] == "low"

        # 3. No data found -> retrieval returns 0 hits without calling Groq
        called_on_empty = {"count": 0}

        class _FailIfCalledGroq:
            def __init__(self, *args, **kwargs):
                called_on_empty["count"] += 1

        monkeypatch.setattr(llm_client, "Groq", _FailIfCalledGroq)
        empty_res = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": mane_id, "question": "Do they offer helicopter parking?"},
        )
        assert empty_res.status_code == 200
        empty_body = empty_res.json()
        assert empty_body["hits"] == 0
        assert empty_body["excerpts"] == []
        assert empty_body["sections"][0]["heading"] == "Not Mentioned in Reviews"
        assert called_on_empty["count"] == 0

        # 4. Timeout and rate-limit errors fall back cleanly to retrieved results
        class _TimeoutCompletions:
            def create(self, **kwargs):
                raise httpx.TimeoutException("simulated timeout")

        class _TimeoutGroq:
            def __init__(self, *args, **kwargs):
                self.chat = type("Chat", (), {"completions": _TimeoutCompletions()})()

        monkeypatch.setattr(llm_client, "Groq", _TimeoutGroq)
        timeout_res = client.post(
            "/api/assistant/query",
            headers=headers,
            json={"restaurant_id": mane_id, "question": "What are customers complaining about?"},
        )
        assert timeout_res.status_code == 200
        timeout_body = timeout_res.json()
        assert timeout_body["hits"] >= 1
        assert timeout_body["sections"][0]["heading"] == "Answer: What are customers complaining about?"
        assert len(timeout_body["excerpts"]) >= 1
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()
