from auth import hash_password, init_auth_tables, get_connection, log_audit

DEFAULT_USERNAME = "admin"
DEFAULT_PASSWORD = "admin123"
DEFAULT_EMAIL = "admin@academic-olap.local"
DEFAULT_ROLE = "admin"


def seed_admin() -> None:
    init_auth_tables()

    hashed_password = hash_password(DEFAULT_PASSWORD)
    with get_connection() as connection:
        existing = connection.execute(
            "SELECT user_id FROM users WHERE username = ?",
            (DEFAULT_USERNAME,),
        ).fetchone()

        if existing is None:
            connection.execute(
                """
                INSERT INTO users (username, email, hashed_password, role, department, is_active)
                VALUES (?, ?, ?, ?, ?, 1)
                """,
                (DEFAULT_USERNAME, DEFAULT_EMAIL, hashed_password, DEFAULT_ROLE, "Administration"),
            )
        else:
            connection.execute(
                """
                UPDATE users
                SET email = ?, hashed_password = ?, role = ?, department = ?, is_active = 1
                WHERE username = ?
                """,
                (DEFAULT_EMAIL, hashed_password, DEFAULT_ROLE, "Administration", DEFAULT_USERNAME),
            )
        connection.commit()

    log_audit(DEFAULT_USERNAME, "seed_admin", "default admin user ensured")
    print("Default admin user ready: username=admin password=admin123 role=admin")


if __name__ == "__main__":
    seed_admin()
