"""Idempotent seed script for ReviewIntel local PostgreSQL database."""
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import Restaurant, Review, ReviewRating, User

SEED_REVIEWS = [
    ("R-1284", "harbor-hearth", "Wood-fired sea bass was outstanding and our server Maya checked on us without hovering.", 5.0, "Positive", ["Food Quality", "Staff Behaviour"], "Verified", date(2026, 11, 30)),
    ("R-1283", "harbor-hearth", "Waited 38 minutes past our 7:30 PM reservation; truffle pasta arrived lukewarm.", 2.0, "Negative", ["Waiting Time", "Taste"], "Verified", date(2026, 11, 29)),
    ("R-1282", "harbor-hearth", "Lovely patio lighting and spotless restrooms, though cocktails feel slightly pricey for the portion.", 3.5, "Neutral", ["Ambience", "Cleanliness", "Price"], "Verified", date(2026, 11, 28)),
    ("R-1281", "harbor-hearth", "Delivery order arrived 20 minutes late and the soup container leaked inside the paper bag.", 2.0, "Negative", ["Delivery", "Waiting Time"], "Verified", date(2026, 11, 27)),
    ("R-1280", "harbor-hearth", "Best sourdough focaccia in Seattle. Warm hospitality from the host stand to dessert.", 5.0, "Positive", ["Taste", "Staff Behaviour"], "Verified", date(2026, 11, 26)),
    ("R-1279", "harbor-hearth", "Charred octopus and roasted heirloom carrots were memorable; dining room noise stayed comfortable.", 5.0, "Positive", ["Food Quality", "Ambience"], "Verified", date(2026, 11, 25)),
    ("R-1278", "harbor-hearth", "Saturday 8 PM table took 42 minutes even with a confirmed booking, though the staff apologized sincerely.", 2.5, "Negative", ["Waiting Time", "Staff Behaviour"], "Verified", date(2026, 11, 23)),
    ("R-1277", "harbor-hearth", "Takeout risotto was packed neatly in a vented box and arrived steaming hot.", 4.5, "Positive", ["Delivery", "Food Quality"], "Verified", date(2026, 11, 22)),
    ("R-1276", "harbor-hearth", "Spotless open kitchen and crisp linen service, but $19 for a mocktail felt steep.", 3.5, "Neutral", ["Cleanliness", "Price"], "Verified", date(2026, 11, 20)),
    ("R-1275", "harbor-hearth", "Cedar-plank salmon was cooked medium-rare as requested and the lemon beurre blanc was bright.", 5.0, "Positive", ["Food Quality", "Taste"], "Verified", date(2026, 11, 18)),
    ("R-1274", "harbor-hearth", "Courier handed over a tilted bag; braised short rib jus spilled onto the bread box.", 2.0, "Negative", ["Delivery"], "Verified", date(2026, 10, 17)),
    ("R-1273", "harbor-hearth", "Friday night hostess kept us updated every ten minutes and offered complimentary sparkling water.", 4.0, "Positive", ["Staff Behaviour", "Waiting Time"], "Verified", date(2026, 10, 15)),
    ("R-1272", "harbor-hearth", "House-made tagliatelle had rich wild mushroom flavor and generous portions for the price.", 5.0, "Positive", ["Taste", "Price", "Food Quality"], "Verified", date(2026, 9, 13)),
    ("R-1271", "harbor-hearth", "Restrooms and bar counter were gleaming even during the late Friday dinner rush.", 4.5, "Positive", ["Cleanliness", "Ambience"], "Verified", date(2026, 8, 11)),
    ("R-1270", "harbor-hearth", "Waited 30 minutes for brunch seating and then another 25 minutes for cold brew and eggs.", 2.0, "Negative", ["Waiting Time"], "Verified", date(2026, 7, 9)),
    ("R-1269", "harbor-hearth", "Summer heirloom tomato salad and grilled prawns tasted remarkably fresh.", 5.0, "Positive", ["Food Quality", "Taste"], "Verified", date(2026, 6, 18)),
    ("R-1104", "harbor-hearth", "Great food great service best place ever visited five stars!", 5.0, "Positive", ["Food Quality", "Staff Behaviour"], "Pending Review", date(2026, 10, 14)),
    ("R-1098", "harbor-hearth", "Amazing experience, will definitely come back with friends soon.", 5.0, "Positive", ["Ambience", "Staff Behaviour"], "Pending Review", date(2026, 10, 12)),
    ("R-2104", "harbor-hearth-ballard", "Ballard patio firepits are cozy and the smoked trout dip is a standout.", 5.0, "Positive", ["Ambience", "Taste"], "Verified", date(2026, 11, 24)),
    ("R-2103", "harbor-hearth-ballard", "Street parking was tricky and takeout clams cooled down during delivery.", 2.5, "Negative", ["Delivery", "Waiting Time"], "Verified", date(2026, 11, 14)),
]


def seed_database(db: Session) -> None:
    """Seed initial owner, restaurants, reviews, and review ratings if missing."""
    user = db.scalar(select(User).where(User.email == "elena@harborhearth.com"))
    if not user:
        user = User(
            full_name="Elena Vance",
            initials="EV",
            email="elena@harborhearth.com",
            hashed_password=hash_password("demo-password-2026"),
            region="Seattle, WA",
        )
        db.add(user)
        db.flush()

    restaurants_by_slug = {}
    for slug, name, short_name in [
        ("harbor-hearth", "Harbor & Hearth Bistro", "Harbor & Hearth"),
        ("harbor-hearth-ballard", "Harbor & Hearth — Ballard", "Ballard Annex"),
    ]:
        rest = db.scalar(select(Restaurant).where(Restaurant.slug == slug))
        if not rest:
            rest = Restaurant(
                slug=slug,
                owner_id=user.id,
                name=name,
                short_name=short_name,
                region="Seattle, WA",
            )
            db.add(rest)
            db.flush()
        restaurants_by_slug[slug] = rest

    for code, slug, text, rating, sentiment, aspects, q_status, rev_date in SEED_REVIEWS:
        existing = db.scalar(select(Review).where(Review.review_code == code))
        if existing:
            continue
        review = Review(
            review_code=code,
            restaurant_id=restaurants_by_slug[slug].id,
            review_text=text,
            sentiment=sentiment,
            aspects=aspects,
            quality_status=q_status,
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

    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_database(session)
    print("Seed completed successfully.")
