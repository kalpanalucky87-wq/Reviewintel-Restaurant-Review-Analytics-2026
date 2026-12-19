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
    for slug, name, short_name, region in [
        ("harbor-hearth", "Harbor & Hearth Bistro", "Harbor & Hearth", "Seattle, WA"),
        ("harbor-hearth-ballard", "Harbor & Hearth — Ballard", "Ballard Annex", "Seattle, WA"),
        ("zomato-609", "Mane Thindi", "Mane Thindi", "Bangalore"),
        ("zomato-4", "Biriyani Nights (New BEL Road)", "Biriyani Nights", "Bangalore"),
        ("zomato-21", "Truffles (Koramangala 5th Block)", "Truffles", "Bangalore"),
    ]:
        rest = db.scalar(select(Restaurant).where(Restaurant.slug == slug))
        if not rest:
            rest = Restaurant(
                slug=slug,
                owner_id=user.id,
                name=name,
                short_name=short_name,
                region=region,
            )
            db.add(rest)
            db.flush()
        restaurants_by_slug[slug] = rest

    zomato_seed_reviews = [
        ("Z-60901", "zomato-609", "Crispy masala dosa and filter coffee were awesome, quick morning service.", 5.0, "Positive", ["Food Quality", "Taste", "Staff Behaviour"], "Verified", date(2026, 11, 28)),
        ("Z-60902", "zomato-609", "Idli vada combo was fresh and hot, sambar tasted slightly sweet.", 4.0, "Positive", ["Taste", "Food Quality"], "Verified", date(2026, 11, 22)),
        ("Z-60903", "zomato-609", "Good South Indian breakfast spot in Bangalore, seating gets crowded on weekends.", 4.0, "Positive", ["Food Quality", "Waiting Time"], "Verified", date(2026, 11, 15)),
        ("Z-60904", "zomato-609", "Tables needed faster cleaning during peak hours though dosa was tasty.", 3.0, "Neutral", ["Cleanliness", "Taste"], "Verified", date(2026, 10, 29)),
        ("Z-60905", "zomato-609", "Filter coffee was lukewarm and waited 25 minutes for parcel.", 2.0, "Negative", ["Waiting Time", "Taste"], "Verified", date(2026, 10, 12)),
        ("Z-40001", "zomato-4", "Chicken biryani and kabab combo were flavorful and generous portions.", 4.5, "Positive", ["Food Quality", "Taste"], "Verified", date(2026, 11, 26)),
        ("Z-40002", "zomato-4", "Delivery took 50 minutes and biryani arrived cold.", 2.0, "Negative", ["Delivery", "Waiting Time"], "Verified", date(2026, 11, 18)),
        ("Z-40003", "zomato-4", "Good late night biryani option on New BEL Road.", 4.0, "Positive", ["Food Quality", "Price"], "Verified", date(2026, 10, 20)),
        ("Z-21001", "zomato-21", "All American cheese burger and ferrero rocher shake are unbeatable!", 5.0, "Positive", ["Food Quality", "Taste"], "Verified", date(2026, 11, 29)),
        ("Z-21002", "zomato-21", "Long queue outside on Friday evening, but staff managed it politely.", 3.5, "Neutral", ["Waiting Time", "Staff Behaviour"], "Verified", date(2026, 11, 10)),
    ]

    for code, slug, text, rating, sentiment, aspects, q_status, rev_date in SEED_REVIEWS + zomato_seed_reviews:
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
