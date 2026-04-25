from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated

import sqlite3
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from pydantic import BaseModel, EmailStr, Field

DB_PATH = Path(__file__).with_name("academic_olap.db")
SECRET_KEY = "your-secret-key-change-in-production"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30

ROLE_HIERARCHY = {
    "viewer": 0,
    "faculty": 1,
    "planner": 2,
    "admin": 3,
}

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")
auth_router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    username: str


class CreateUserRequest(BaseModel):
    username: str = Field(min_length=1)
    email: EmailStr
    password: str = Field(min_length=6)
    role: str = Field(default="viewer")
    department: str | None = None


class UpdateRoleRequest(BaseModel):
    role: str


class MeResponse(BaseModel):
    username: str
    email: str
    role: str
    department: str | None = None


class UserResponse(BaseModel):
    user_id: int
    username: str
    role: str


class LogoutResponse(BaseModel):
    message: str


class UpdateRoleResponse(BaseModel):
    username: str
    new_role: str


class ErrorResponse(BaseModel):
    detail: str


def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_auth_tables() -> None:
    """Create auth tables if they do not already exist."""
    with get_connection() as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
              user_id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT UNIQUE NOT NULL,
              email TEXT UNIQUE NOT NULL,
              hashed_password TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'viewer',
              department TEXT,
              is_active INTEGER DEFAULT 1,
              last_login TEXT,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_log (
              log_id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT,
              action TEXT,
              details TEXT,
              timestamp TEXT DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.commit()


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def log_audit(username: str | None, action: str, details: str | None = None) -> None:
    with get_connection() as connection:
        connection.execute(
            "INSERT INTO audit_log (username, action, details, timestamp) VALUES (?, ?, ?, ?)",
            (username, action, details, datetime.now(timezone.utc).isoformat()),
        )
        connection.commit()


def fetch_user_by_username(username: str) -> dict | None:
    with get_connection() as connection:
        row = connection.execute(
            """
            SELECT user_id, username, email, hashed_password, role, department, is_active, last_login, created_at
            FROM users
            WHERE username = ?
            """,
            (username,),
        ).fetchone()
        if row is None:
            return None
        return dict(row)


def fetch_user_by_email(email: str) -> dict | None:
    with get_connection() as connection:
        row = connection.execute(
            """
            SELECT user_id, username, email, hashed_password, role, department, is_active, last_login, created_at
            FROM users
            WHERE email = ?
            """,
            (email,),
        ).fetchone()
        if row is None:
            return None
        return dict(row)


def role_rank(role: str) -> int:
    return ROLE_HIERARCHY.get(role, -1)


def get_current_user(token: Annotated[str, Depends(oauth2_scheme)]) -> dict:
    """Decode the JWT and return the current user record from SQLite."""
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str | None = payload.get("sub")
        if not username:
            raise credentials_exc
    except JWTError as exc:
        raise credentials_exc from exc

    user = fetch_user_by_username(username)
    if user is None or int(user.get("is_active", 0)) != 1:
        raise credentials_exc

    return user


def require_role(required_role: str):
    """Return a dependency that enforces the minimum role hierarchy."""

    async def role_dependency(current_user: Annotated[dict, Depends(get_current_user)]) -> dict:
        if role_rank(current_user["role"]) < role_rank(required_role):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied",
            )
        return current_user

    return role_dependency


@auth_router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest) -> LoginResponse:
    user = fetch_user_by_username(payload.username)
    if user is None or not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    if int(user.get("is_active", 0)) != 1:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User account is inactive")

    token = create_access_token({"sub": user["username"], "role": user["role"]})

    with get_connection() as connection:
        connection.execute(
            "UPDATE users SET last_login = ? WHERE username = ?",
            (datetime.now(timezone.utc).isoformat(), user["username"]),
        )
        connection.commit()

    log_audit(user["username"], "login", f"role={user['role']}")

    return LoginResponse(access_token=token, role=user["role"], username=user["username"])


@auth_router.get("/me", response_model=MeResponse)
def me(current_user: Annotated[dict, Depends(get_current_user)]) -> MeResponse:
    return MeResponse(
        username=current_user["username"],
        email=current_user["email"],
        role=current_user["role"],
        department=current_user.get("department"),
    )


@auth_router.post("/logout", response_model=LogoutResponse)
def logout(current_user: Annotated[dict, Depends(get_current_user)]) -> LogoutResponse:
    log_audit(current_user["username"], "logout", "user initiated logout")
    return LogoutResponse(message="logged out")


@auth_router.post("/users", response_model=UserResponse)
def create_user(
    payload: CreateUserRequest,
    _: Annotated[dict, Depends(require_role("admin"))],
) -> UserResponse:
    if payload.role not in ROLE_HIERARCHY:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role")

    existing_username = fetch_user_by_username(payload.username)
    if existing_username is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username already exists")
    existing_email = fetch_user_by_email(payload.email)
    if existing_email is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email already exists")

    hashed = hash_password(payload.password)
    with get_connection() as connection:
        cursor = connection.execute(
            """
            INSERT INTO users (username, email, hashed_password, role, department, is_active)
            VALUES (?, ?, ?, ?, ?, 1)
            """,
            (payload.username, payload.email, hashed, payload.role, payload.department),
        )
        connection.commit()
        user_id = cursor.lastrowid

    log_audit(payload.username, "create_user", f"role={payload.role}")
    return UserResponse(user_id=user_id, username=payload.username, role=payload.role)


@auth_router.put("/users/{username}/role", response_model=UpdateRoleResponse)
def update_user_role(
    username: str,
    payload: UpdateRoleRequest,
    _: Annotated[dict, Depends(require_role("admin"))],
) -> UpdateRoleResponse:
    if payload.role not in ROLE_HIERARCHY:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role")

    with get_connection() as connection:
        cursor = connection.execute(
            "UPDATE users SET role = ? WHERE username = ?",
            (payload.role, username),
        )
        connection.commit()

    if cursor.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    log_audit(username, "update_role", f"new_role={payload.role}")
    return UpdateRoleResponse(username=username, new_role=payload.role)
