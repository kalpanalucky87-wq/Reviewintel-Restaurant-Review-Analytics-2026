"""Lightweight local SQLite user store for authentication and profiles."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Any, Dict, Optional

from app.core.config import BASE_DIR, get_settings
from app.core.security import hash_password


def get_auth_db_path() -> Path:
    """Return the configured local SQLite file path for user accounts."""
    s = get_settings()
    db_path_str = (s.database_path or "").strip()
    if db_path_str and s.auth_sqlite_path == str(BASE_DIR / "users.db"):
        db_path = Path(db_path_str)
        db_dir = db_path if (db_path_str.endswith(("/", "\\")) or db_path.is_dir() or not db_path.suffix) else db_path.parent
        return db_dir / "users.db"
    return Path(s.auth_sqlite_path)


def _connect(db_path: Optional[Path] = None) -> sqlite3.Connection:
    target = db_path or get_auth_db_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            initials TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            hashed_password TEXT NOT NULL,
            restaurant_name TEXT NOT NULL,
            short_restaurant_name TEXT NOT NULL,
            region TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    return conn


def _compute_initials(full_name: str) -> str:
    parts = [p[0].upper() for p in full_name.strip().split() if p]
    if len(parts) >= 2:
        return f"{parts[0]}{parts[-1]}"
    return parts[0] if parts else "RO"


def _row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": int(row["id"]),
        "full_name": str(row["full_name"]),
        "initials": str(row["initials"]),
        "email": str(row["email"]),
        "hashed_password": str(row["hashed_password"]),
        "restaurant_name": str(row["restaurant_name"]),
        "short_restaurant_name": str(row["short_restaurant_name"]),
        "region": str(row["region"]),
        "created_at": datetime.fromisoformat(str(row["created_at"])),
    }


def init_auth_db(db_path: Optional[Path] = None) -> None:
    """Create the SQLite users table and seed a default Zomato demo owner if empty."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                initials TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                hashed_password TEXT NOT NULL,
                restaurant_name TEXT NOT NULL,
                short_restaurant_name TEXT NOT NULL,
                region TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if count == 0:
            now_iso = datetime.now(timezone.utc).isoformat()
            conn.execute(
                """
                INSERT INTO users (
                    full_name, initials, email, hashed_password,
                    restaurant_name, short_restaurant_name, region, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "Restaurant Owner",
                    "RO",
                    "owner@reviewintel.in",
                    hash_password("reviewintel-2026"),
                    "Mane Thindi",
                    "Mane Thindi",
                    "Banashankari, Bangalore",
                    now_iso,
                ),
            )
        conn.commit()


def get_user_by_email(email: str, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    init_auth_db(db_path)
    norm = email.lower().strip()
    with _connect(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (norm,)).fetchone()
        return _row_to_dict(row) if row else None


def get_user_by_id(user_id: int, db_path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    init_auth_db(db_path)
    with _connect(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        return _row_to_dict(row) if row else None


def create_user(
    full_name: str,
    email: str,
    password: str,
    restaurant_name: str,
    region: str = "Bangalore, IN",
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    init_auth_db(db_path)
    norm_email = email.lower().strip()
    clean_name = full_name.strip()
    clean_rest = restaurant_name.strip() or "Mane Thindi"
    clean_region = region.strip() or "Bangalore, IN"
    now_iso = datetime.now(timezone.utc).isoformat()

    with _connect(db_path) as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE email = ?", (norm_email,)
        ).fetchone()
        if existing:
            raise ValueError("Email already registered (an account with this email already exists).")

        cursor = conn.execute(
            """
            INSERT INTO users (
                full_name, initials, email, hashed_password,
                restaurant_name, short_restaurant_name, region, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_name,
                _compute_initials(clean_name),
                norm_email,
                hash_password(password),
                clean_rest,
                clean_rest[:32],
                clean_region,
                now_iso,
            ),
        )
        conn.commit()
        user_id = int(cursor.lastrowid)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _row_to_dict(row)


def update_user(
    user_id: int,
    full_name: Optional[str] = None,
    email: Optional[str] = None,
    restaurant_name: Optional[str] = None,
    region: Optional[str] = None,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    init_auth_db(db_path)
    current = get_user_by_id(user_id, db_path=db_path)
    if not current:
        raise LookupError("Authenticated user no longer exists.")

    new_email = current["email"]
    if email is not None and email.lower().strip() != current["email"]:
        candidate = email.lower().strip()
        existing = get_user_by_email(candidate, db_path=db_path)
        if existing and existing["id"] != user_id:
            raise ValueError("That email address is already in use.")
        new_email = candidate

    new_full_name = full_name.strip() if full_name else current["full_name"]
    new_initials = _compute_initials(new_full_name)
    new_rest = restaurant_name.strip() if restaurant_name else current["restaurant_name"]
    new_short_rest = new_rest[:32]
    new_region = (
        region.strip() or current["region"]
        if region is not None
        else current["region"]
    )

    with _connect(db_path) as conn:
        conn.execute(
            """
            UPDATE users
               SET full_name = ?,
                   initials = ?,
                   email = ?,
                   restaurant_name = ?,
                   short_restaurant_name = ?,
                   region = ?
             WHERE id = ?
            """,
            (
                new_full_name,
                new_initials,
                new_email,
                new_rest,
                new_short_rest,
                new_region,
                int(user_id),
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        return _row_to_dict(row)
