import argparse
import traceback
from datetime import datetime
from pathlib import Path

import pandas as pd
import sqlite3

DB_PATH = Path(__file__).with_name("academic_olap.db")
LOG_PATH = Path(__file__).with_name("etl_log.txt")

REQUIRED_COLUMNS = [
    "student_id",
    "student_name",
    "gender",
    "enrollment_year",
    "class",
    "batch",
    "subject_code",
    "subject_name",
    "credits",
    "subject_type",
    "department_name",
    "campus",
    "faculty_name",
    "exam_year",
    "academic_year",
    "semester",
    "exam_type",
    "exam_date",
    "marks_obtained",
    "max_marks",
    "attendance_pct",
]

NUMERIC_COLUMNS = [
    "enrollment_year",
    "credits",
    "exam_year",
    "marks_obtained",
    "max_marks",
    "attendance_pct",
]

DEDUP_COLUMNS = ["student_id", "subject_code", "semester", "exam_type"]


def write_log(
    run_timestamp: str,
    file_processed: str,
    rows_read: int,
    rows_failed_validation: int,
    rows_inserted: int,
    error_message: str,
) -> None:
    with LOG_PATH.open("a", encoding="utf-8") as log_file:
        log_file.write(f"run_timestamp: {run_timestamp}\n")
        log_file.write(f"file_processed: {file_processed}\n")
        log_file.write(f"rows_read: {rows_read}\n")
        log_file.write(f"rows_failed_validation: {rows_failed_validation}\n")
        log_file.write(f"rows_inserted: {rows_inserted}\n")
        log_file.write(f"errors: {error_message if error_message else 'None'}\n")
        log_file.write("-" * 80 + "\n")


def calculate_grade(percentage: float) -> str:
    if percentage >= 90:
        return "A+"
    if percentage >= 80:
        return "A"
    if percentage >= 70:
        return "B"
    if percentage >= 60:
        return "C"
    if percentage >= 50:
        return "D"
    return "F"


def extract_data(csv_path: Path) -> pd.DataFrame:
    if not csv_path.exists():
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    extracted = pd.read_csv(csv_path)
    missing_columns = sorted(set(REQUIRED_COLUMNS) - set(extracted.columns))
    if missing_columns:
        raise ValueError(f"Missing required columns: {', '.join(missing_columns)}")

    return extracted[REQUIRED_COLUMNS].copy()


def transform_data(raw_df: pd.DataFrame) -> tuple[pd.DataFrame, int, int]:
    transformed = raw_df.copy()

    text_columns = [column for column in REQUIRED_COLUMNS if column not in NUMERIC_COLUMNS]
    for column in text_columns:
        transformed[column] = transformed[column].where(
            transformed[column].isna(),
            transformed[column].astype(str).str.strip(),
        )

    for column in NUMERIC_COLUMNS:
        transformed[column] = pd.to_numeric(transformed[column], errors="coerce")

    transformed["exam_date"] = pd.to_datetime(transformed["exam_date"], errors="coerce").dt.strftime("%Y-%m-%d")

    null_required_mask = transformed[REQUIRED_COLUMNS].isna().any(axis=1)
    blank_text_mask = transformed[text_columns].eq("").any(axis=1)
    marks_valid_mask = (transformed["marks_obtained"] >= 0) & (transformed["marks_obtained"] <= transformed["max_marks"])
    max_marks_valid_mask = transformed["max_marks"] > 0
    attendance_valid_mask = transformed["attendance_pct"].between(0, 100, inclusive="both")

    valid_mask = (
        ~null_required_mask
        & ~blank_text_mask
        & marks_valid_mask
        & max_marks_valid_mask
        & attendance_valid_mask
    )

    failed_validation_count = int((~valid_mask).sum())
    valid_rows = transformed.loc[valid_mask].copy()

    before_dedup_count = len(valid_rows)
    valid_rows = valid_rows.drop_duplicates(subset=DEDUP_COLUMNS, keep="last")
    deduplicated_count = before_dedup_count - len(valid_rows)

    percentage = (valid_rows["marks_obtained"] / valid_rows["max_marks"]) * 100
    valid_rows["grade"] = percentage.apply(calculate_grade)
    valid_rows["pass_fail_flag"] = (valid_rows["marks_obtained"] >= (0.4 * valid_rows["max_marks"])).astype(int)

    # Stage surrogate keys generated with pandas.factorize for each dimension.
    valid_rows["dept_key_stage"] = pd.factorize(valid_rows["department_name"])[0] + 1
    valid_rows["student_key_stage"] = pd.factorize(valid_rows["student_id"])[0] + 1
    valid_rows["subject_key_stage"] = pd.factorize(valid_rows["subject_code"])[0] + 1

    time_key_source = valid_rows[
        ["exam_year", "academic_year", "semester", "exam_type", "exam_date"]
    ].astype(str).agg("|".join, axis=1)
    valid_rows["time_key_stage"] = pd.factorize(time_key_source)[0] + 1

    return valid_rows, failed_validation_count, deduplicated_count


def _compose_natural_key(frame: pd.DataFrame, key_columns: list[str]) -> pd.Series:
    return frame[key_columns].astype(str).agg("|".join, axis=1)


def _assign_dimension_keys(
    connection: sqlite3.Connection,
    staged_dim_df: pd.DataFrame,
    table_name: str,
    key_column: str,
    natural_columns: list[str],
) -> pd.DataFrame:
    if staged_dim_df.empty:
        staged_dim_df[key_column] = pd.Series(dtype="int64")
        return staged_dim_df

    query_columns = [key_column] + natural_columns
    existing_dim = pd.read_sql_query(
        f"SELECT {', '.join(query_columns)} FROM {table_name}",
        connection,
    )

    if not existing_dim.empty:
        existing_dim = existing_dim.drop_duplicates(subset=natural_columns, keep="first")

    merged = staged_dim_df.merge(existing_dim, on=natural_columns, how="left")
    max_existing_key = int(existing_dim[key_column].max()) if not existing_dim.empty else 0

    missing_key_mask = merged[key_column].isna()
    if missing_key_mask.any():
        new_key_codes = pd.factorize(
            _compose_natural_key(merged.loc[missing_key_mask], natural_columns)
        )[0] + 1
        merged.loc[missing_key_mask, key_column] = max_existing_key + new_key_codes

    merged[key_column] = merged[key_column].astype(int)
    return merged


def load_data(transformed_df: pd.DataFrame, database_path: Path) -> int:
    if transformed_df.empty:
        return 0

    with sqlite3.connect(database_path) as connection:
        connection.execute("PRAGMA foreign_keys = ON;")
        cursor = connection.cursor()

        try:
            connection.execute("BEGIN")
            total_changes_before = connection.total_changes

            department_dim = (
                transformed_df[
                    [
                        "department_name",
                        "faculty_name",
                        "campus",
                        "dept_key_stage",
                    ]
                ]
                .drop_duplicates(subset=["department_name"])
                .rename(columns={"department_name": "dept_name"})
            )
            department_dim = _assign_dimension_keys(
                connection=connection,
                staged_dim_df=department_dim,
                table_name="DIM_DEPARTMENT",
                key_column="dept_key",
                natural_columns=["dept_name"],
            )

            cursor.executemany(
                """
                INSERT OR IGNORE INTO DIM_DEPARTMENT (dept_key, dept_name, faculty_name, campus)
                VALUES (?, ?, ?, ?)
                """,
                list(
                    department_dim[
                        ["dept_key", "dept_name", "faculty_name", "campus"]
                    ].itertuples(index=False, name=None)
                ),
            )

            department_map = department_dim.set_index("dept_name")["dept_key"]

            subject_dim = (
                transformed_df[
                    [
                        "subject_code",
                        "subject_name",
                        "credits",
                        "subject_type",
                        "department_name",
                        "subject_key_stage",
                    ]
                ]
                .drop_duplicates(subset=["subject_code"])
                .rename(columns={"subject_type": "type"})
            )
            subject_dim["department_key"] = subject_dim["department_name"].map(department_map)
            subject_dim["subject_id"] = (
                "SUB-"
                + subject_dim["subject_code"].str.replace(r"[^A-Za-z0-9]", "", regex=True).str.upper()
            )
            subject_dim = _assign_dimension_keys(
                connection=connection,
                staged_dim_df=subject_dim,
                table_name="DIM_SUBJECT",
                key_column="subject_key",
                natural_columns=["subject_code"],
            )

            cursor.executemany(
                """
                INSERT OR IGNORE INTO DIM_SUBJECT
                (subject_key, subject_id, subject_name, subject_code, credits, type, department_key)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                list(
                    subject_dim[
                        [
                            "subject_key",
                            "subject_id",
                            "subject_name",
                            "subject_code",
                            "credits",
                            "type",
                            "department_key",
                        ]
                    ].itertuples(index=False, name=None)
                ),
            )

            subject_map = subject_dim.set_index("subject_code")["subject_key"]

            student_dim = (
                transformed_df[
                    [
                        "student_id",
                        "student_name",
                        "gender",
                        "enrollment_year",
                        "class",
                        "batch",
                        "department_name",
                        "student_key_stage",
                    ]
                ]
                .drop_duplicates(subset=["student_id"])
                .rename(columns={"student_name": "name"})
            )
            student_dim["department_key"] = student_dim["department_name"].map(department_map)
            student_dim = _assign_dimension_keys(
                connection=connection,
                staged_dim_df=student_dim,
                table_name="DIM_STUDENT",
                key_column="student_key",
                natural_columns=["student_id"],
            )

            cursor.executemany(
                """
                INSERT OR IGNORE INTO DIM_STUDENT
                (student_key, student_id, name, gender, enrollment_year, class, batch, department_key)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                list(
                    student_dim[
                        [
                            "student_key",
                            "student_id",
                            "name",
                            "gender",
                            "enrollment_year",
                            "class",
                            "batch",
                            "department_key",
                        ]
                    ].itertuples(index=False, name=None)
                ),
            )

            student_map = student_dim.set_index("student_id")["student_key"]

            time_dim = transformed_df[
                [
                    "exam_year",
                    "academic_year",
                    "semester",
                    "exam_type",
                    "exam_date",
                    "time_key_stage",
                ]
            ].drop_duplicates(
                subset=["exam_year", "academic_year", "semester", "exam_type", "exam_date"]
            )
            time_dim = time_dim.rename(columns={"exam_year": "year"})
            time_dim = _assign_dimension_keys(
                connection=connection,
                staged_dim_df=time_dim,
                table_name="DIM_TIME",
                key_column="time_key",
                natural_columns=["year", "academic_year", "semester", "exam_type", "exam_date"],
            )

            cursor.executemany(
                """
                INSERT OR IGNORE INTO DIM_TIME
                (time_key, year, academic_year, semester, exam_type, exam_date)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                list(
                    time_dim[
                        ["time_key", "year", "academic_year", "semester", "exam_type", "exam_date"]
                    ].itertuples(index=False, name=None)
                ),
            )

            fact_frame = transformed_df.copy()
            fact_frame["student_key"] = fact_frame["student_id"].map(student_map)
            fact_frame["subject_key"] = fact_frame["subject_code"].map(subject_map)
            fact_frame["department_key"] = fact_frame["department_name"].map(department_map)

            fact_frame = fact_frame.merge(
                time_dim[
                    ["time_key", "year", "academic_year", "semester", "exam_type", "exam_date"]
                ],
                left_on=["exam_year", "academic_year", "semester", "exam_type", "exam_date"],
                right_on=["year", "academic_year", "semester", "exam_type", "exam_date"],
                how="left",
            )

            if fact_frame[["student_key", "subject_key", "department_key", "time_key"]].isna().any().any():
                raise ValueError("Failed to resolve one or more surrogate keys while building FACT_RESULT rows.")

            fact_frame[["student_key", "subject_key", "department_key", "time_key"]] = fact_frame[
                ["student_key", "subject_key", "department_key", "time_key"]
            ].astype(int)

            existing_fact = pd.read_sql_query(
                """
                SELECT result_id, student_key, subject_key, time_key, department_key
                FROM FACT_RESULT
                """,
                connection,
            )
            if not existing_fact.empty:
                existing_fact = existing_fact.drop_duplicates(
                    subset=["student_key", "subject_key", "time_key", "department_key"],
                    keep="last",
                )

            fact_frame = fact_frame.merge(
                existing_fact,
                on=["student_key", "subject_key", "time_key", "department_key"],
                how="left",
            )

            max_existing_result_id = int(existing_fact["result_id"].max()) if not existing_fact.empty else 0
            missing_result_id_mask = fact_frame["result_id"].isna()
            if missing_result_id_mask.any():
                new_result_codes = pd.factorize(
                    _compose_natural_key(
                        fact_frame.loc[missing_result_id_mask],
                        ["student_key", "subject_key", "time_key", "department_key"],
                    )
                )[0] + 1
                fact_frame.loc[missing_result_id_mask, "result_id"] = max_existing_result_id + new_result_codes

            fact_frame["result_id"] = fact_frame["result_id"].astype(int)

            cursor.executemany(
                """
                INSERT OR REPLACE INTO FACT_RESULT
                (
                    result_id,
                    student_key,
                    subject_key,
                    time_key,
                    department_key,
                    marks_obtained,
                    max_marks,
                    grade,
                    pass_fail_flag,
                    attendance_pct
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                list(
                    fact_frame[
                        [
                            "result_id",
                            "student_key",
                            "subject_key",
                            "time_key",
                            "department_key",
                            "marks_obtained",
                            "max_marks",
                            "grade",
                            "pass_fail_flag",
                            "attendance_pct",
                        ]
                    ].itertuples(index=False, name=None)
                ),
            )

            connection.commit()
            total_changes_after = connection.total_changes
            return int(total_changes_after - total_changes_before)

        except Exception:
            connection.rollback()
            raise


def main() -> int:
    parser = argparse.ArgumentParser(description="Run ETL pipeline for Academic Result Trend Analysis.")
    parser.add_argument("csv_file", help="Path to input CSV file")
    args = parser.parse_args()

    csv_file_path = Path(args.csv_file).expanduser().resolve()
    run_timestamp = datetime.now().isoformat(timespec="seconds")

    rows_read = 0
    rows_failed_validation = 0
    rows_inserted = 0
    error_message = ""

    try:
        extracted_df = extract_data(csv_file_path)
        rows_read = len(extracted_df)

        transformed_df, rows_failed_validation, deduplicated_count = transform_data(extracted_df)
        rows_inserted = load_data(transformed_df, DB_PATH)

        print(f"ETL completed successfully for {csv_file_path.name}")
        print(f"Rows read: {rows_read}")
        print(f"Rows failed validation: {rows_failed_validation}")
        print(f"Duplicate rows removed: {deduplicated_count}")
        print(f"Rows inserted/updated: {rows_inserted}")

    except Exception:
        error_message = traceback.format_exc().strip()
        print("ETL failed. Check etl_log.txt for details.")
        print(error_message)

    write_log(
        run_timestamp=run_timestamp,
        file_processed=str(csv_file_path),
        rows_read=rows_read,
        rows_failed_validation=rows_failed_validation,
        rows_inserted=rows_inserted,
        error_message=error_message,
    )

    return 1 if error_message else 0


if __name__ == "__main__":
    raise SystemExit(main())
