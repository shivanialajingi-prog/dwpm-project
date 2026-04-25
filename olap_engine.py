import sqlite3
from pathlib import Path
from typing import Any

import pandas as pd


class OLAPEngine:
    """OLAP engine for loading and querying the academic result star schema."""

    def __init__(self, db_path: str = "academic_olap.db") -> None:
        """Initialize the engine, connect to SQLite, and load the cube into memory."""
        self.db_path = Path(db_path)
        self.conn = sqlite3.connect(self.db_path)
        self.conn.row_factory = sqlite3.Row
        self.cube = pd.DataFrame()
        self.load_cube()

    def load_cube(self) -> None:
        """Load the fully joined fact and dimension data into self.cube and print its shape."""
        query = """
        SELECT
            f.result_id,
            f.student_key,
            f.subject_key,
            f.time_key,
            f.department_key,
            f.marks_obtained,
            f.max_marks,
            f.grade,
            f.pass_fail_flag,
            f.attendance_pct,
            s.student_id,
            s.name AS student_name,
            s.gender,
            s.enrollment_year,
            s.class AS class_name,
            s.batch,
            subj.subject_id,
            subj.subject_name,
            subj.subject_code,
            subj.credits,
            subj.type AS subject_type,
            t.year AS exam_year,
            t.academic_year,
            t.semester,
            t.exam_type,
            t.exam_date,
            d.dept_name,
            d.faculty_name,
            d.campus
        FROM FACT_RESULT AS f
        JOIN DIM_STUDENT AS s
            ON f.student_key = s.student_key
        JOIN DIM_SUBJECT AS subj
            ON f.subject_key = subj.subject_key
        JOIN DIM_TIME AS t
            ON f.time_key = t.time_key
        JOIN DIM_DEPARTMENT AS d
            ON f.department_key = d.dept_key
        ORDER BY f.result_id;
        """

        self.cube = pd.read_sql_query(query, self.conn)
        print(f"Cube loaded with shape: {self.cube.shape}")

    def roll_up(
        self,
        group_by_col: str,
        measure: str = "marks_obtained",
        agg: str = "mean",
    ) -> pd.DataFrame:
        """Aggregate a measure by one higher-level dimension column."""
        self._ensure_columns([group_by_col, measure])

        allowed_aggs = {"mean", "sum", "count", "max", "min"}
        if agg not in allowed_aggs:
            raise ValueError(f"Unsupported aggregation '{agg}'. Use one of: {sorted(allowed_aggs)}")

        if self.cube.empty:
            return pd.DataFrame(columns=[group_by_col, f"{measure}_{agg}"])

        result = (
            self.cube.groupby(group_by_col, dropna=False)[measure]
            .agg(agg)
            .reset_index(name=f"{measure}_{agg}")
            .sort_values(by=group_by_col)
            .reset_index(drop=True)
        )
        return result

    def drill_down(
        self,
        group_by_cols: list[str],
        filters: dict[str, Any] | None = None,
        measure: str = "marks_obtained",
    ) -> pd.DataFrame:
        """Filter optionally, then aggregate a measure at a more detailed grain."""
        self._ensure_columns(group_by_cols + [measure])

        filtered = self._apply_filters(self.cube, filters)
        if filtered.empty:
            return pd.DataFrame(columns=[*group_by_cols, f"{measure}_mean"])

        result = (
            filtered.groupby(group_by_cols, dropna=False)[measure]
            .mean()
            .reset_index(name=f"{measure}_mean")
            .sort_values(by=group_by_cols)
            .reset_index(drop=True)
        )
        return result

    def slice_cube(
        self,
        dimension_col: str,
        value: Any,
        measures: list[str] | None = None,
    ) -> pd.DataFrame:
        """Return a single-dimension slice with optional measure column projection."""
        self._ensure_columns([dimension_col])

        sliced = self.cube[self.cube[dimension_col] == value].copy()
        if sliced.empty:
            columns = [dimension_col] + (measures or [])
            return pd.DataFrame(columns=list(dict.fromkeys(columns)))

        if measures:
            self._ensure_columns(measures)
            selected_columns = [dimension_col] + measures
            sliced = sliced[selected_columns]

        return sliced.reset_index(drop=True)

    def dice_cube(
        self,
        filter_dict: dict[str, Any],
        measures: list[str] | None = None,
    ) -> pd.DataFrame:
        """Apply multi-dimension filters (AND logic) with optional measure projection."""
        diced = self._apply_filters(self.cube, filter_dict)
        if diced.empty:
            base_cols = list(filter_dict.keys())
            columns = base_cols + (measures or [])
            return pd.DataFrame(columns=list(dict.fromkeys(columns)))

        if measures:
            self._ensure_columns(measures)
            selected_columns = list(dict.fromkeys(list(filter_dict.keys()) + measures))
            diced = diced[selected_columns]

        return diced.reset_index(drop=True)

    def pivot_data(
        self,
        index_col: str,
        columns_col: str,
        values_col: str,
        agg_func: str = "mean",
    ) -> pd.DataFrame:
        """Build and return a rounded pivot table from the in-memory cube."""
        self._ensure_columns([index_col, columns_col, values_col])

        if self.cube.empty:
            return pd.DataFrame()

        pivot = pd.pivot_table(
            self.cube,
            index=index_col,
            columns=columns_col,
            values=values_col,
            aggfunc=agg_func,
        )
        pivot = pivot.round(2)
        return pivot

    def refresh_cube(self) -> None:
        """Reload the cube from the database, useful after ETL updates."""
        self.load_cube()

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        if self.conn:
            self.conn.close()

    def _ensure_columns(self, columns: list[str]) -> None:
        """Validate that all requested columns exist in the loaded cube."""
        missing = [column for column in columns if column not in self.cube.columns]
        if missing:
            raise ValueError(f"Unknown column(s): {missing}")

    def _apply_filters(self, frame: pd.DataFrame, filters: dict[str, Any] | None) -> pd.DataFrame:
        """Apply equality or IN-style filters and return the filtered DataFrame."""
        if not filters:
            return frame.copy()

        for column in filters.keys():
            self._ensure_columns([column])

        mask = pd.Series(True, index=frame.index)
        for column, value in filters.items():
            if isinstance(value, (list, tuple, set, pd.Series, pd.Index)):
                mask &= frame[column].isin(list(value))
            else:
                mask &= frame[column] == value

        return frame.loc[mask].copy()


if __name__ == "__main__":
    engine = OLAPEngine("academic_olap.db")

    print("\nROLL UP: Average marks by department")
    rollup_df = engine.roll_up("dept_name")
    print(rollup_df.head(5))

    print("\nDRILL DOWN: Department and subject for Semester 3")
    drill_df = engine.drill_down(
        ["dept_name", "subject_name"],
        filters={"semester": "Semester 3"},
    )
    print(drill_df.head(5))

    print("\nSLICE: Semester 3 with selected measures")
    slice_df = engine.slice_cube(
        "semester",
        "Semester 3",
        measures=["student_id", "subject_name", "marks_obtained", "grade"],
    )
    print(slice_df.head(5))

    print("\nDICE: CSE in Semester 3 for 2023-24")
    dice_df = engine.dice_cube(
        {
            "dept_name": "CSE",
            "semester": "Semester 3",
            "academic_year": "2023-24",
        },
        measures=["student_id", "subject_name", "marks_obtained", "attendance_pct", "grade"],
    )
    print(dice_df.head(5))

    print("\nPIVOT: Subject vs Semester on average marks")
    pivot_df = engine.pivot_data("subject_name", "semester", "marks_obtained")
    print(pivot_df.head(5))

    print("\nREFRESH CUBE")
    engine.refresh_cube()

    engine.close()
