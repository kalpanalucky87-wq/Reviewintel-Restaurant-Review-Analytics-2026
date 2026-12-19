from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_user
from app.core.security import create_access_token, verify_password
from app.db.auth_store import (
    create_user,
    get_auth_db_path,
    get_user_by_email,
    update_user,
)
from app.schemas.auth import (
    AuthTokenResponse,
    UserLogin,
    UserOut,
    UserRegister,
    UserUpdate,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _serialize_user(user: Dict[str, Any]) -> UserOut:
    return UserOut(
        id=user["id"],
        full_name=user["full_name"],
        initials=user["initials"],
        email=user["email"],
        region=user["region"],
        restaurant_name=user["restaurant_name"],
        short_restaurant_name=user["short_restaurant_name"],
        created_at=user["created_at"],
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister) -> AuthTokenResponse:
    db_path = get_auth_db_path()
    try:
        user = create_user(
            full_name=payload.full_name,
            email=payload.email,
            password=payload.password,
            restaurant_name=payload.restaurant_name,
            region=payload.region or "Bangalore, IN",
            db_path=db_path,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unable to create account: {exc}",
        ) from exc

    token = create_access_token(str(user["id"]), {"email": user["email"]})
    return AuthTokenResponse(access_token=token, user=_serialize_user(user))


@router.post("/login", response_model=AuthTokenResponse)
def login(payload: UserLogin) -> AuthTokenResponse:
    db_path = get_auth_db_path()
    user = get_user_by_email(payload.email, db_path=db_path)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No account found with this email address.",
        )
    if not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect password. Please try again.",
        )

    token = create_access_token(str(user["id"]), {"email": user["email"]})
    return AuthTokenResponse(access_token=token, user=_serialize_user(user))


@router.post("/logout")
def logout() -> Dict[str, bool]:
    """Client discards stored token on logout."""
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def get_me(current_user: Dict[str, Any] = Depends(get_current_user)) -> UserOut:
    return _serialize_user(current_user)


@router.patch("/me", response_model=UserOut)
def update_me(
    payload: UserUpdate,
    current_user: Dict[str, Any] = Depends(get_current_user),
) -> UserOut:
    db_path = get_auth_db_path()
    try:
        updated = update_user(
            user_id=current_user["id"],
            full_name=payload.full_name,
            email=payload.email,
            restaurant_name=payload.restaurant_name,
            region=payload.region,
            db_path=db_path,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unable to create account: {exc}",
        ) from exc
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc
    return _serialize_user(updated)
