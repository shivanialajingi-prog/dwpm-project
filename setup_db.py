import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).with_name("academic_olap.db")


def grade_from_marks(marks_obtained: float, max_marks: float) -> str:
    pct = (marks_obtained / max_marks) * 100
    if pct >= 90:
        return "O"
    if pct >= 80:
        return "A+"
    if pct >= 70:
        return "A"
    if pct >= 60:
        return "B+"
    if pct >= 50:
        return "B"
    if pct >= 40:
        return "C"
    return "F"


def get_schema_sql() -> str:
    return """
    PRAGMA foreign_keys = ON;

    CREATE TABLE DIM_DEPARTMENT (
        dept_key INTEGER PRIMARY KEY,
        dept_name TEXT NOT NULL UNIQUE,
        faculty_name TEXT NOT NULL,
        campus TEXT NOT NULL
    );

    CREATE TABLE DIM_STUDENT (
        student_key INTEGER PRIMARY KEY,
        student_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
        enrollment_year INTEGER NOT NULL,
        class TEXT NOT NULL,
        batch TEXT NOT NULL,
        department_key INTEGER NOT NULL,
        FOREIGN KEY (department_key) REFERENCES DIM_DEPARTMENT (dept_key)
    );

    CREATE TABLE DIM_SUBJECT (
        subject_key INTEGER PRIMARY KEY,
        subject_id TEXT NOT NULL UNIQUE,
        subject_name TEXT NOT NULL,
        subject_code TEXT NOT NULL UNIQUE,
        credits INTEGER NOT NULL CHECK (credits > 0),
        type TEXT NOT NULL CHECK (type IN ('core', 'elective')),
        department_key INTEGER NOT NULL,
        FOREIGN KEY (department_key) REFERENCES DIM_DEPARTMENT (dept_key)
    );

    CREATE TABLE DIM_TIME (
        time_key INTEGER PRIMARY KEY,
        year INTEGER NOT NULL,
        academic_year TEXT NOT NULL,
        semester TEXT NOT NULL,
        exam_type TEXT NOT NULL CHECK (exam_type IN ('MID-TERM', 'END-TERM')),
        exam_date TEXT NOT NULL
    );

    CREATE TABLE FACT_RESULT (
        result_id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_key INTEGER NOT NULL,
        subject_key INTEGER NOT NULL,
        time_key INTEGER NOT NULL,
        department_key INTEGER NOT NULL,
        marks_obtained REAL NOT NULL CHECK (marks_obtained >= 0),
        max_marks REAL NOT NULL CHECK (max_marks > 0),
        grade TEXT NOT NULL,
        pass_fail_flag INTEGER NOT NULL CHECK (pass_fail_flag IN (0, 1)),
        attendance_pct REAL NOT NULL CHECK (attendance_pct >= 0 AND attendance_pct <= 100),
        FOREIGN KEY (student_key) REFERENCES DIM_STUDENT (student_key),
        FOREIGN KEY (subject_key) REFERENCES DIM_SUBJECT (subject_key),
        FOREIGN KEY (time_key) REFERENCES DIM_TIME (time_key),
        FOREIGN KEY (department_key) REFERENCES DIM_DEPARTMENT (dept_key)
    );

    CREATE INDEX idx_fact_student_key ON FACT_RESULT (student_key);
    CREATE INDEX idx_fact_subject_key ON FACT_RESULT (subject_key);
    CREATE INDEX idx_fact_time_key ON FACT_RESULT (time_key);
    CREATE INDEX idx_fact_department_key ON FACT_RESULT (department_key);

    CREATE INDEX idx_student_department_key ON DIM_STUDENT (department_key);
    CREATE INDEX idx_subject_department_key ON DIM_SUBJECT (department_key);

    CREATE INDEX idx_time_semester ON DIM_TIME (semester);
    CREATE INDEX idx_time_academic_year ON DIM_TIME (academic_year);
    CREATE INDEX idx_dept_name ON DIM_DEPARTMENT (dept_name);
    CREATE INDEX idx_subject_code ON DIM_SUBJECT (subject_code);
    """


def build_department_rows():
    return [
        (1, "CSE", "School of Computing", "Main Campus"),
        (2, "ECE", "School of Electronics", "North Campus"),
        (3, "MECH", "School of Mechanical Sciences", "South Campus"),
    ]


def build_subject_rows():
    return [
        (1, "SUB-CSE-01", "Data Structures", "CSE201", 4, "core", 1),
        (2, "SUB-CSE-02", "Database Management Systems", "CSE202", 4, "core", 1),
        (3, "SUB-CSE-03", "Operating Systems", "CSE203", 4, "core", 1),
        (4, "SUB-CSE-04", "Machine Learning Fundamentals", "CSE204", 3, "elective", 1),
        (5, "SUB-CSE-05", "Computer Networks", "CSE205", 4, "core", 1),
        (6, "SUB-ECE-01", "Circuit Analysis", "ECE211", 4, "core", 2),
        (7, "SUB-ECE-02", "Digital Signal Processing", "ECE212", 4, "core", 2),
        (8, "SUB-ECE-03", "Microcontrollers", "ECE213", 3, "core", 2),
        (9, "SUB-ECE-04", "VLSI Design", "ECE214", 3, "elective", 2),
        (10, "SUB-ECE-05", "Communication Systems", "ECE215", 4, "core", 2),
        (11, "SUB-MECH-01", "Engineering Mechanics", "MEC221", 4, "core", 3),
        (12, "SUB-MECH-02", "Thermodynamics", "MEC222", 4, "core", 3),
        (13, "SUB-MECH-03", "Fluid Mechanics", "MEC223", 4, "core", 3),
        (14, "SUB-MECH-04", "CAD CAM", "MEC224", 3, "elective", 3),
        (15, "SUB-MECH-05", "Manufacturing Processes", "MEC225", 4, "core", 3),
    ]


def build_time_rows():
    return [
        (1, 2022, "2022-23", "Semester 1", "MID-TERM", "2022-10-20"),
        (2, 2022, "2022-23", "Semester 1", "END-TERM", "2022-12-15"),
        (3, 2023, "2022-23", "Semester 2", "MID-TERM", "2023-03-20"),
        (4, 2023, "2022-23", "Semester 2", "END-TERM", "2023-05-25"),
        (5, 2023, "2023-24", "Semester 3", "MID-TERM", "2023-10-18"),
        (6, 2023, "2023-24", "Semester 3", "END-TERM", "2023-12-14"),
        (7, 2024, "2023-24", "Semester 4", "MID-TERM", "2024-03-18"),
        (8, 2024, "2023-24", "Semester 4", "END-TERM", "2024-05-22"),
        (9, 2024, "2024-25", "Semester 5", "MID-TERM", "2024-10-16"),
        (10, 2024, "2024-25", "Semester 5", "END-TERM", "2024-12-12"),
        (11, 2025, "2024-25", "Semester 6", "MID-TERM", "2025-03-17"),
        (12, 2025, "2024-25", "Semester 6", "END-TERM", "2025-05-21"),
    ]


def build_student_rows():
    dept_meta = {
        1: ("CSE", "B.Tech CSE"),
        2: ("ECE", "B.Tech ECE"),
        3: ("MECH", "B.Tech MECH"),
    }
    enrollment_pattern = [2022, 2022, 2022, 2023, 2023, 2023, 2024, 2024, 2024, 2024]
    male_names = [
        "Aarav", "Rohan", "Karthik", "Vikram", "Arjun", "Rahul", "Siddharth", "Nikhil",
        "Aditya", "Pranav", "Harsh", "Manav", "Ishan", "Varun", "Yash",
    ]
    female_names = [
        "Ananya", "Diya", "Meera", "Kavya", "Ishita", "Sneha", "Nisha", "Aditi",
        "Riya", "Pooja", "Sana", "Priya", "Tanvi", "Neha", "Manya",
    ]
    last_names = [
        "Sharma", "Verma", "Reddy", "Nair", "Patel", "Gupta", "Iyer", "Kapoor",
        "Singh", "Das", "Joshi", "Menon", "Bose", "Malhotra", "Kulkarni",
    ]

    students = []
    student_key = 1
    for dept_key in (1, 2, 3):
        dept_code, class_name = dept_meta[dept_key]
        for idx in range(10):
            enrollment_year = enrollment_pattern[idx]
            gender = "Male" if student_key % 2 else "Female"
            if gender == "Male":
                first_name = male_names[(student_key - 1) % len(male_names)]
            else:
                first_name = female_names[(student_key - 1) % len(female_names)]
            last_name = last_names[(student_key + dept_key) % len(last_names)]
            full_name = f"{first_name} {last_name}"
            student_id = f"{dept_code}{str(enrollment_year)[2:]}{idx + 1:02d}"
            batch = f"{enrollment_year}-{enrollment_year + 4}"
            students.append(
                (
                    student_key,
                    student_id,
                    full_name,
                    gender,
                    enrollment_year,
                    class_name,
                    batch,
                    dept_key,
                )
            )
            student_key += 1
    return students


def build_fact_rows(students):
    enrollment_to_academic_year = {
        2022: "2022-23",
        2023: "2023-24",
        2024: "2024-25",
    }
    time_lookup = {
        ("2022-23", "MID-TERM"): 1,
        ("2022-23", "END-TERM"): 2,
        ("2023-24", "MID-TERM"): 5,
        ("2023-24", "END-TERM"): 6,
        ("2024-25", "MID-TERM"): 9,
        ("2024-25", "END-TERM"): 10,
    }
    subject_bounds = {
        1: (1, 5),
        2: (6, 10),
        3: (11, 15),
    }

    fact_rows = []
    for student in students:
        student_key = student[0]
        enrollment_year = student[4]
        department_key = student[7]
        academic_year = enrollment_to_academic_year[enrollment_year]
        start_subject, _ = subject_bounds[department_key]
        local_offset = (student_key - 1) % 10

        exam_plan = [
            ("MID-TERM", start_subject + (local_offset % 5), 0),
            ("END-TERM", start_subject + ((local_offset + 1) % 5), 1),
        ]

        for exam_type, subject_key, exam_index in exam_plan:
            time_key = time_lookup[(academic_year, exam_type)]
            max_marks = 100.0

            marks_base = 35 + ((student_key * 9 + subject_key * 4 + exam_index * 7) % 66)
            marks_obtained = min(100.0, float(marks_base) + (0.5 if (student_key + exam_index) % 4 == 0 else 0.0))
            attendance_pct = float(58 + ((student_key * 5 + subject_key * 3 + exam_index * 4) % 43))

            grade = grade_from_marks(marks_obtained, max_marks)
            pass_fail_flag = 1 if marks_obtained >= 40 else 0

            fact_rows.append(
                (
                    student_key,
                    subject_key,
                    time_key,
                    department_key,
                    round(marks_obtained, 2),
                    max_marks,
                    grade,
                    pass_fail_flag,
                    round(attendance_pct, 2),
                )
            )

    return fact_rows


def setup_database():
    if DB_PATH.exists():
        DB_PATH.unlink()

    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA foreign_keys = ON;")
        cursor = conn.cursor()
        cursor.executescript(get_schema_sql())

        department_rows = build_department_rows()
        subject_rows = build_subject_rows()
        time_rows = build_time_rows()
        student_rows = build_student_rows()
        fact_rows = build_fact_rows(student_rows)

        cursor.executemany(
            """
            INSERT INTO DIM_DEPARTMENT (dept_key, dept_name, faculty_name, campus)
            VALUES (?, ?, ?, ?)
            """,
            department_rows,
        )

        cursor.executemany(
            """
            INSERT INTO DIM_SUBJECT
            (subject_key, subject_id, subject_name, subject_code, credits, type, department_key)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            subject_rows,
        )

        cursor.executemany(
            """
            INSERT INTO DIM_TIME (time_key, year, academic_year, semester, exam_type, exam_date)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            time_rows,
        )

        cursor.executemany(
            """
            INSERT INTO DIM_STUDENT
            (student_key, student_id, name, gender, enrollment_year, class, batch, department_key)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            student_rows,
        )

        cursor.executemany(
            """
            INSERT INTO FACT_RESULT
            (student_key, subject_key, time_key, department_key, marks_obtained, max_marks, grade, pass_fail_flag, attendance_pct)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            fact_rows,
        )

        conn.commit()

        table_names = ["DIM_DEPARTMENT", "DIM_STUDENT", "DIM_SUBJECT", "DIM_TIME", "FACT_RESULT"]
        row_counts = {}
        for table_name in table_names:
            cursor.execute(f"SELECT COUNT(*) FROM {table_name}")
            row_counts[table_name] = cursor.fetchone()[0]

    print(f"Database setup complete: {DB_PATH.name}")
    print("Tables created:")
    for table_name in ["DIM_DEPARTMENT", "DIM_STUDENT", "DIM_SUBJECT", "DIM_TIME", "FACT_RESULT"]:
        print(f"- {table_name}")

    print("Rows inserted per table:")
    for table_name in ["DIM_DEPARTMENT", "DIM_STUDENT", "DIM_SUBJECT", "DIM_TIME", "FACT_RESULT"]:
        print(f"- {table_name}: {row_counts[table_name]}")


if __name__ == "__main__":
    setup_database()
