"""Deterministic batch sample data generator for ReviewIntel Bangalore demo.

Adds 125+ Bangalore restaurants (155 total with the 30 real CSV restaurants) and
80-300 reviews per restaurant over the last 12 months, plus module data across
menu items, offers, recommendations, quality flags, business health, ambience,
reports, and agentic AI. All generated restaurants and reviews are marked with
is_sample=True so they can be identified or removed without touching real CSV data
or existing user accounts.
"""

from __future__ import annotations

import hashlib
import random
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Tuple

from sqlalchemy import func, insert, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Restaurant, Review, ReviewRating, User
from app.models.agentic import AgentActivityLog, AgentTask
from app.models.ambience import AmbienceSuggestion
from app.models.engagement import RestaurantOffer, ReviewReply
from app.models.health import (
    BusinessActionTask,
    BusinessAssumptionState,
    BusinessChecklistItem,
)
from app.models.menu import (
    CustomerRequestState,
    MenuDishIdea,
    MenuItem,
    ReviewDishExtraction,
)
from app.models.report import BusinessReport, CustomerFeedback, ReportSchedule

BANGALORE_AREAS = [
    "Indiranagar",
    "Koramangala",
    "HSR Layout",
    "Whitefield",
    "Jayanagar",
    "MG Road",
    "Malleshwaram",
    "JP Nagar",
    "BTM Layout",
    "Electronic City",
]

CUISINE_CATALOG: Dict[str, Dict[str, Any]] = {
    "North Indian": {
        "prefixes": ["Tandoor", "Pind", "Dhaba", "Saffron", "Kebab", "Dilli", "Royal", "Amritsari"],
        "suffixes": ["Junction", "Darbar", "Kitchen", "House", "Express", "Haveli", "Bistro", "Table"],
        "dishes": ["Butter Chicken", "Dal Makhani", "Paneer Tikka", "Garlic Naan", "Kadai Paneer", "Tandoori Roti"],
    },
    "South Indian": {
        "prefixes": ["Udupi", "Dakshin", "Malgudi", "Namma", "Kaveri", "Sri Krishna", "Vidya", "Carnatic"],
        "suffixes": ["Sagar", "Bhavan", "Tiffins", "Cafe", "Mane", "Bhojanam", "Upahar", "Kitchen"],
        "dishes": ["Masala Dosa", "Idli Vada", "Filter Coffee", "Kesari Bath", "Rava Idli", "Bisi Bele Bath"],
    },
    "Chinese": {
        "prefixes": ["Wok", "Dragon", "Bamboo", "Red Lantern", "Sichuan", "Hakka", "Golden", "Lotus"],
        "suffixes": ["Bowl", "Express", "Pavilion", "Kitchen", "Wok", "House", "Noodle Bar", "Bistro"],
        "dishes": ["Hakka Noodles", "Gobi Manchurian", "Dim Sum", "Chilli Chicken", "Fried Rice", "Hot & Sour Soup"],
    },
    "Biryani": {
        "prefixes": ["Nizam", "Deccan", "Donne", "Royal", "Banjara", "Hyderabadi", "Charminar", "Spice"],
        "suffixes": ["Biryani", "Pot", "House", "Darbar", "Kitchen", "Express", "Handi", "Palace"],
        "dishes": ["Chicken Donne Biryani", "Mutton Dum Biryani", "Chicken 65", "Raita", "Kebab Platter", "Shorba"],
    },
    "Cafe": {
        "prefixes": ["Roast", "Third Wave", "Filter", "Bean", "Banyan", "Copper", "Aroma", "Bloom"],
        "suffixes": ["Roasters", "Cafe", "Brewery", "Collective", "Lounge", "Corner", "Studio", "Bistro"],
        "dishes": ["Cold Brew", "Cappuccino", "Avocado Toast", "Croissant", "Pesto Sandwich", "Blueberry Muffin"],
    },
    "Italian": {
        "prefixes": ["Trattoria", "Bella", "Napoli", "Toscana", "Vero", "Olive", "Basil", "Roma"],
        "suffixes": ["Cucina", "Pizzeria", "Bistro", "Kitchen", "Table", "Osteria", "Corner", "House"],
        "dishes": ["Margherita Pizza", "Truffle Pasta", "Garlic Bread", "Tiramisu", "Penne Arrabbiata", "Risotto"],
    },
    "Street Food": {
        "prefixes": ["Chaat", "Bombay", "Galli", "Desi", "Masala", "Khao", "Tikki", "Bazaar"],
        "suffixes": ["Point", "Street", "Cart", "Junction", "Corner", "Hub", "Express", "Adda"],
        "dishes": ["Pani Puri", "Pav Bhaji", "Vada Pav", "Dahi Puri", "Aloo Tikki", "Masala Chai"],
    },
    "Desserts": {
        "prefixes": ["Velvet", "Cocoa", "Sugar", "Cream", "Berry", "Sweet", "Honey", "Gelato"],
        "suffixes": ["Creamery", "Patisserie", "Bakehouse", "Parlour", "Boutique", "Bar", "Studio", "Box"],
        "dishes": ["Belgian Chocolate Waffle", "Red Velvet Cake", "Mango Gelato", "Brownie Sundae", "Cheesecake", "Macarons"],
    },
    "Seafood": {
        "prefixes": ["Coastal", "Karavali", "Malabar", "Mangalore", "Kundapur", "Ocean", "Harbour", "Pearl"],
        "suffixes": ["Catch", "Curry", "Kitchen", "Shack", "Coast", "Table", "Grill", "House"],
        "dishes": ["Anjal Tawa Fry", "Prawn Ghee Roast", "Neer Dosa", "Crab Masala", "Fish Curry", "Squid Pepper Fry"],
    },
}

INDIAN_REVIEWERS = [
    "Aarav Sharma", "Priya Nair", "Rohan Kulkarni", "Ananya Iyer", "Vikram Reddy",
    "Sneha Menon", "Karthik Rao", "Divya Hegde", "Arjun Deshmukh", "Meera Krishnan",
    "Siddharth Joshi", "Neha Gupta", "Aditya Verma", "Kavya Shetty", "Rahul Bhat",
    "Pooja Gowda", "Nikhil Kamath", "Shreya Patel", "Varun Subramanian", "Ishita Bose",
    "Pranav Murthy", "Tanvi Agarwal", "Manish Tiwari", "Ritu Choudhary", "Gaurav Mishra",
    "Aditi Kulkarni", "Saurabh Jain", "Nandini Pai", "Deepak Malhotra", "Swati Deshpande",
]

POS_TEMPLATES = [
    "Loved the {dish} here! Flavours were authentic, staff was attentive, and the {area} vibe felt super welcoming.",
    "Ordered {dish} and a side via delivery — arrived piping hot in spill-proof packaging within 25 minutes.",
    "Great value for money at this {area} spot. {dish} portion was generous and service was quick even on a busy evening.",
    "Spotless dining area, pleasant lighting, and polite servers. The {dish} stood out as the highlight of our meal.",
    "Zero wait time for a table of four on Friday night. {dish} was fresh and well-seasoned, will definitely return.",
    "Consistently one of the best places in {area} for {cuisine}. {dish} never disappoints and pricing is very reasonable.",
]

NEU_TEMPLATES = [
    "{dish} tasted decent, though the dining hall was slightly noisy and we waited 18 minutes for a table.",
    "Good {cuisine} flavours overall, but pricing feels a little steep for the portion size.",
    "Delivery took around 40 minutes to {area}; {dish} was lukewarm by the time it arrived, though taste was okay.",
    "Friendly staff and clean tables, however {dish} needed a bit more seasoning to really shine.",
    "Average experience — weekend rush slowed down service, though the {dish} quality was acceptable.",
]

NEG_TEMPLATES = [
    "Waited 35 minutes past our seating time in {area} and the {dish} arrived cold. Disappointing service.",
    "Delivery order was delayed by 50 minutes and the container leaked inside the bag. Expected much better.",
    "Overpriced for the quality. Tables weren't cleared promptly and the staff seemed overwhelmed.",
    "{dish} tasted stale and overly salty. Had to remind the server twice just for water and cutlery.",
    "Very noisy ambience and slow billing. Will skip this place next time we visit {area}.",
]

SHORT_GENERIC_TEXTS = [
    "Good food.",
    "Nice place.",
    "Ok ok.",
    "Great!",
    "Average.",
]


def _pick_sentiment_and_rating(rng: random.Random) -> Tuple[str, float, List[str]]:
    roll = rng.random()
    if roll < 0.60:
        rating = rng.choice([4.0, 4.5, 5.0, 5.0])
        return "Positive", rating, ["Food Quality", "Taste", "Staff Behaviour"]
    if roll < 0.85:
        rating = rng.choice([3.0, 3.5])
        return "Neutral", rating, ["Waiting Time", "Price", "Ambience"]
    rating = rng.choice([1.0, 1.5, 2.0, 2.5])
    return "Negative", rating, ["Waiting Time", "Delivery", "Cleanliness"]


def _seed_sample_module_extras(
    db: Session,
    owner_id: int,
    sample_restaurants: List[Tuple[int, str, str, str, List[str]]],
    today: date,
    rng: random.Random,
) -> None:
    """Populate offers, menu items, health tasks, reports, and agentic logs for sample data."""
    # Add MenuItems & Offers for top 20 sample restaurants
    menu_rows: List[Dict[str, Any]] = []
    offer_rows: List[Dict[str, Any]] = []
    for rid, name, short_name, area, cuisine_info in sample_restaurants[:20]:
        cuisine_tag = cuisine_info[0]
        dishes = cuisine_info[1]
        for dish in dishes[:5]:
            menu_rows.append(
                {
                    "restaurant_id": rid,
                    "canonical_name": dish,
                    "cuisine": cuisine_tag,
                    "source": "structured_menu",
                    "is_hidden": False,
                    "merged_into": None,
                    "aliases": [dish.lower()],
                    "created_at": datetime.now(timezone.utc),
                    "updated_at": datetime.now(timezone.utc),
                }
            )
        offer_rows.append(
            {
                "restaurant_id": rid,
                "title": f"{short_name} {area} Special Combo",
                "description": f"Enjoy {dishes[0]} + beverage combo at special weekday pricing.",
                "price_or_discount": rng.choice(["15% OFF", "20% OFF", "Flat ₹100 OFF"]),
                "festival_name": "Bangalore Culinary Fest",
                "start_date": today - timedelta(days=10),
                "end_date": today + timedelta(days=30),
                "terms": "Valid on dine-in orders above ₹399.",
                "is_paused": False,
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            }
        )
    if menu_rows:
        db.execute(insert(MenuItem), menu_rows)
    if offer_rows:
        db.execute(insert(RestaurantOffer), offer_rows)

    # Enrich 609 (Mane Thindi) with CustomerFeedback, ReviewReplies, BusinessReport, ReportSchedule, AgentTask
    existing_609 = db.scalar(select(Restaurant.id).where(Restaurant.id == 609))
    if existing_609:
        sample_609_revs = db.execute(
            select(Review.id, Review.review_text, Review.sentiment, Review.aspects)
            .where(Review.restaurant_id == 609)
            .order_by(Review.id.desc())
            .limit(40)
        ).all()

        fb_rows = []
        reply_rows = []
        for idx, (rev_id, rtext, sent, aspects) in enumerate(sample_609_revs):
            reviewer = INDIAN_REVIEWERS[idx % len(INDIAN_REVIEWERS)]
            fb_rows.append(
                {
                    "restaurant_id": 609,
                    "review_id": rev_id,
                    "customer_name": reviewer,
                    "rating": 4.5 if sent == "Positive" else (3.0 if sent == "Neutral" else 2.0),
                    "comment_text": rtext[:300],
                    "sentiment": sent,
                    "category": (aspects[0] if aspects else "Food Quality"),
                    "submitted_at": datetime.now(timezone.utc) - timedelta(days=idx * 2),
                }
            )
            if idx < 18:
                reply_text = (
                    f"Thank you {reviewer.split()[0]} for visiting Mane Thindi! Glad you enjoyed our food."
                    if sent == "Positive"
                    else f"Hi {reviewer.split()[0]}, thank you for the feedback — we are improving our peak-hour turnaround."
                )
                reply_rows.append(
                    {
                        "review_id": rev_id,
                        "restaurant_id": 609,
                        "owner_name": "Restaurant Owner",
                        "reply_text": reply_text,
                        "offer_id": None,
                        "replied_at": datetime.now(timezone.utc) - timedelta(days=idx),
                        "updated_at": datetime.now(timezone.utc) - timedelta(days=idx),
                    }
                )
        if fb_rows:
            db.execute(insert(CustomerFeedback), fb_rows)
        if reply_rows:
            db.execute(insert(ReviewReply), reply_rows)

        if not db.scalar(select(BusinessReport.id).where(BusinessReport.restaurant_id == 609)):
            db.add(
                BusinessReport(
                    restaurant_id=609,
                    report_type="monthly",
                    title="Mane Thindi — Monthly Performance & Sentiment Digest",
                    start_date=today - timedelta(days=30),
                    end_date=today,
                    total_reviews=280,
                    avg_rating=4.1,
                    positive_pct=62,
                    summary_payload={
                        "highlights": ["Masala Dosa & Filter Coffee drive 65% of positive mentions."],
                        "watch_areas": ["Weekend morning wait time in Banashankari."],
                    },
                    is_scheduled=True,
                )
            )
        if not db.scalar(select(ReportSchedule.id).where(ReportSchedule.restaurant_id == 609)):
            db.add(
                ReportSchedule(
                    restaurant_id=609,
                    frequency="weekly",
                    enabled=True,
                    last_run_at=datetime.now(timezone.utc) - timedelta(days=7),
                    next_run_at=datetime.now(timezone.utc) + timedelta(days=7),
                )
            )
        if not db.scalar(select(AgentTask.id).where(AgentTask.restaurant_id == 609)):
            db.add_all(
                [
                    AgentTask(
                        restaurant_id=609,
                        title="Optimize 8:30-10:30 AM Weekend Takeaway Queue",
                        description="18 reviews mention waiting >20 minutes for morning parcel orders.",
                        category="service",
                        priority="high",
                        priority_score=91.5,
                        frequency=18,
                        severity_score=4.2,
                        evidence=[
                            {
                                "review_code": "SMP-609-0010",
                                "rating": 2.0,
                                "excerpt": "Waited 35 minutes past our seating time in Banashankari and the Masala Dosa arrived cold.",
                            }
                        ],
                        status="pending",
                    ),
                    AgentTask(
                        restaurant_id=609,
                        title="Promote Filter Coffee + Masala Dosa Morning Combo",
                        description="High positive sentiment (88%) when ordered together.",
                        category="food",
                        priority="medium",
                        priority_score=78.0,
                        frequency=24,
                        severity_score=2.1,
                        evidence=[
                            {
                                "review_code": "SMP-609-0001",
                                "rating": 5.0,
                                "excerpt": "Loved the Masala Dosa here! Flavours were authentic and staff was attentive.",
                            }
                        ],
                        status="approved",
                    ),
                ]
            )
        if not db.scalar(select(AgentActivityLog.id).where(AgentActivityLog.restaurant_id == 609)):
            db.add(
                AgentActivityLog(
                    restaurant_id=609,
                    run_id="seed-run-609",
                    step="scan_reviews",
                    status="completed",
                    message="Scanned 280 reviews and surfaced 2 prioritized action tasks.",
                    details={"reviews_scanned": 280, "tasks_created": 2},
                )
            )
        if not db.scalar(select(CustomerRequestState.id).where(CustomerRequestState.restaurant_id == 609)):
            db.add(
                CustomerRequestState(
                    restaurant_id=609,
                    request_key="less-oil-ghee-option",
                    status="Considering",
                    owner_note="Testing low-oil dosa option on weekday mornings.",
                    action_date=today + timedelta(days=5),
                )
            )


def seed_sample_data(db: Session) -> None:
    """Deterministically generate 125+ Bangalore sample restaurants and rich reviews."""
    rng = random.Random(20261219)
    today = date.today()
    now_utc = datetime.now(timezone.utc)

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

    # 1. Generate 125 sample Bangalore restaurants (id 701..825) -> 155 total with 30 real CSV
    cuisine_keys = list(CUISINE_CATALOG.keys())
    used_names = {
        n.lower()
        for n in db.scalars(select(Restaurant.name)).all()
    }
    sample_restaurants: List[Tuple[int, str, str, str, List[str]]] = []
    rest_rows: List[Dict[str, Any]] = []

    next_id = max(701, (db.scalar(select(func.max(Restaurant.id))) or 700) + 1)
    for i in range(125):
        rid = next_id + i
        area = BANGALORE_AREAS[i % len(BANGALORE_AREAS)]
        cuisine = cuisine_keys[i % len(cuisine_keys)]
        cat = CUISINE_CATALOG[cuisine]
        prefix = cat["prefixes"][(i // len(cuisine_keys)) % len(cat["prefixes"])]
        suffix = cat["suffixes"][(i + rng.randint(0, 7)) % len(cat["suffixes"])]
        base_name = f"{prefix} {suffix}"
        full_name = f"{base_name} ({area})"
        if full_name.lower() in used_names:
            full_name = f"{base_name} {i + 1} ({area})"
        used_names.add(full_name.lower())

        rest_rows.append(
            {
                "id": rid,
                "slug": f"zomato-sample-{rid}",
                "owner_id": user.id,
                "name": full_name[:160],
                "short_name": base_name[:100],
                "region": area,
                "is_sample": True,
                "created_at": now_utc,
            }
        )
        sample_restaurants.append((rid, full_name, base_name, area, [cuisine, cat["dishes"]]))

    db.execute(insert(Restaurant), rest_rows)
    db.flush()

    # 2. Determine review counts per restaurant (80 to 300; 609 & top real restaurants richest)
    existing_real = db.execute(
        select(Restaurant.id, Restaurant.name, Restaurant.region)
        .where(Restaurant.is_sample.is_(False), Restaurant.slug.like("zomato-%"))
    ).all()

    review_plan: List[Tuple[int, str, str, str, List[str], int]] = []
    for rid, rname, rarea in existing_real:
        target_extra = 240 if rid == 609 else rng.randint(90, 160)
        dishes = ["Masala Dosa", "Filter Coffee", "Idli Vada"] if rid == 609 else ["Signature Biryani", "Chef Special", "Masala Chai"]
        review_plan.append((rid, rname, rarea or "Bangalore", "South Indian", dishes, target_extra))

    for idx, (rid, full_name, _short, area, c_info) in enumerate(sample_restaurants):
        count = rng.randint(150, 260) if idx < 10 else rng.randint(80, 130)
        review_plan.append((rid, full_name, area, c_info[0], c_info[1], count))

    # 3. Batch-generate Reviews + ReviewRatings
    next_rev_id = (db.scalar(select(func.max(Review.id))) or 0) + 1
    review_batch: List[Dict[str, Any]] = []
    rating_batch: List[Dict[str, Any]] = []
    dish_ext_batch: List[Dict[str, Any]] = []

    for rid, _rname, area, cuisine, dishes, count in review_plan:
        for j in range(count):
            rev_id = next_rev_id
            next_rev_id += 1
            dish = dishes[j % len(dishes)]
            sentiment, rating, aspects = _pick_sentiment_and_rating(rng)

            if j % 37 == 0:
                text = rng.choice(SHORT_GENERIC_TEXTS)
                q_status = "Pending Review"
            elif j % 43 == 0:
                text = POS_TEMPLATES[0].format(dish=dish, area=area, cuisine=cuisine)
                q_status = "Excluded Duplicate"
            else:
                if sentiment == "Positive":
                    tpl = rng.choice(POS_TEMPLATES)
                elif sentiment == "Neutral":
                    tpl = rng.choice(NEU_TEMPLATES)
                else:
                    tpl = rng.choice(NEG_TEMPLATES)
                reviewer = rng.choice(INDIAN_REVIEWERS)
                text = f"{tpl.format(dish=dish, area=area, cuisine=cuisine)} — {reviewer}"
                q_status = "Verified"

            rev_date = today - timedelta(days=rng.randint(0, 364))
            review_batch.append(
                {
                    "id": rev_id,
                    "review_code": f"SMP-{rid}-{j + 1:04d}",
                    "restaurant_id": rid,
                    "review_text": text,
                    "sentiment": sentiment,
                    "aspects": aspects,
                    "quality_status": q_status,
                    "review_date": rev_date,
                    "is_sample": True,
                    "created_at": now_utc,
                }
            )
            rating_batch.append(
                {
                    "review_id": rev_id,
                    "overall_rating": rating,
                    "food_score": rating if ("Food Quality" in aspects or "Taste" in aspects) else None,
                    "service_score": rating if "Staff Behaviour" in aspects else None,
                    "cleanliness_score": rating if "Cleanliness" in aspects else None,
                    "wait_time_score": rating if "Waiting Time" in aspects else None,
                }
            )
            if rid == 609 or (rid >= 701 and rid < 721 and j % 3 == 0):
                dish_ext_batch.append(
                    {
                        "restaurant_id": rid,
                        "review_id": rev_id,
                        "canonical_dish": dish,
                        "matched_text": dish,
                        "cuisine": cuisine,
                        "sentiment": sentiment,
                        "confidence": 0.88,
                        "attributes": {"source": "sample_seed"},
                        "content_hash": hashlib.sha256(text.encode("utf-8")).hexdigest()[:16],
                        "model_version": "sample-v1",
                        "processed_at": now_utc,
                    }
                )

    CHUNK = 2000
    for start in range(0, len(review_batch), CHUNK):
        db.execute(insert(Review), review_batch[start : start + CHUNK])
    for start in range(0, len(rating_batch), CHUNK):
        db.execute(insert(ReviewRating), rating_batch[start : start + CHUNK])
    for start in range(0, len(dish_ext_batch), CHUNK):
        db.execute(insert(ReviewDishExtraction), dish_ext_batch[start : start + CHUNK])

    _seed_sample_module_extras(db, user.id, sample_restaurants, today, rng)
    ensure_classic_bangalore_restaurants(db)
    db.commit()


CLASSIC_BANGALORE_RESTAURANTS = [
    ("Udupi Upahar", "Udupi Upahar", "Banashankari", "South Indian", ["Masala Dosa", "Idli Vada", "Filter Coffee", "Kesari Bath"]),
    ("MTR", "MTR", "Jayanagar", "South Indian", ["Rava Idli", "Masala Dosa", "Bisi Bele Bath", "Filter Coffee"]),
    ("CTR", "CTR", "Malleshwaram", "South Indian", ["Benne Masala Dosa", "Mangalore Bajji", "Filter Coffee", "Kesari Bath"]),
    ("Vidyarthi Bhavan", "Vidyarthi Bhavan", "Banashankari", "South Indian", ["Crispy Masala Dosa", "Idli Vada", "Khara Bath", "Filter Coffee"]),
    ("Brahmin's Coffee Bar", "Brahmin's Coffee Bar", "Jayanagar", "South Indian", ["Idli Vada", "Khara Bath", "Kesari Bath", "Filter Coffee"]),
    ("Veena Stores", "Veena Stores", "Malleshwaram", "South Indian", ["Idli Vada", "Khara Bath", "Shavige Bath", "Filter Coffee"]),
]


def ensure_classic_bangalore_restaurants(db: Session) -> None:
    """Idempotently ensure classic Bangalore South Indian peers exist with rich reviews."""
    rng = random.Random(20261220)
    today = date.today()
    now_utc = datetime.now(timezone.utc)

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

    next_rev_id = (db.scalar(select(func.max(Review.id))) or 0) + 1
    review_batch: List[Dict[str, Any]] = []
    rating_batch: List[Dict[str, Any]] = []
    menu_rows: List[Dict[str, Any]] = []

    for idx, (name, short_name, area, cuisine, dishes) in enumerate(CLASSIC_BANGALORE_RESTAURANTS):
        existing = db.scalar(select(Restaurant).where(Restaurant.name.ilike(name)))
        if existing:
            continue
        rid = 901 + idx
        while db.scalar(select(Restaurant.id).where(Restaurant.id == rid)):
            rid += 1
        rest = Restaurant(
            id=rid,
            slug=f"zomato-sample-{rid}",
            owner_id=user.id,
            name=name,
            short_name=short_name,
            region=area,
            is_sample=True,
            created_at=now_utc,
        )
        db.add(rest)
        db.flush()

        for dish in dishes:
            menu_rows.append(
                {
                    "restaurant_id": rid,
                    "canonical_name": dish,
                    "cuisine": cuisine,
                    "source": "structured_menu",
                    "is_hidden": False,
                    "merged_into": None,
                    "aliases": [dish.lower()],
                    "created_at": now_utc,
                    "updated_at": now_utc,
                }
            )

        rev_count = rng.randint(120, 185)
        for j in range(rev_count):
            rev_id = next_rev_id
            next_rev_id += 1
            dish = dishes[j % len(dishes)]
            sentiment, rating, aspects = _pick_sentiment_and_rating(rng)
            if sentiment == "Positive":
                tpl = rng.choice(POS_TEMPLATES)
            elif sentiment == "Neutral":
                tpl = rng.choice(NEU_TEMPLATES)
            else:
                tpl = rng.choice(NEG_TEMPLATES)
            reviewer = rng.choice(INDIAN_REVIEWERS)
            text = f"{tpl.format(dish=dish, area=area, cuisine=cuisine)} — {reviewer}"
            rev_date = today - timedelta(days=rng.randint(0, 364))

            review_batch.append(
                {
                    "id": rev_id,
                    "review_code": f"CLS-{rid}-{j + 1:04d}",
                    "restaurant_id": rid,
                    "review_text": text,
                    "sentiment": sentiment,
                    "aspects": aspects,
                    "quality_status": "Verified",
                    "review_date": rev_date,
                    "is_sample": True,
                    "created_at": now_utc,
                }
            )
            rating_batch.append(
                {
                    "review_id": rev_id,
                    "overall_rating": rating,
                    "food_score": rating if ("Food Quality" in aspects or "Taste" in aspects) else None,
                    "service_score": rating if "Staff Behaviour" in aspects else None,
                    "cleanliness_score": rating if "Cleanliness" in aspects else None,
                    "wait_time_score": rating if "Waiting Time" in aspects else None,
                }
            )

    if menu_rows:
        db.execute(insert(MenuItem), menu_rows)
    if review_batch:
        db.execute(insert(Review), review_batch)
    if rating_batch:
        db.execute(insert(ReviewRating), rating_batch)
    db.commit()
