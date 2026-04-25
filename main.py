from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any, Literal

import pandas as pd
import sqlite3
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from auth import auth_router, init_auth_tables
from etl_pipeline import extract_data, load_data, transform_data, write_log
from olap_engine import OLAPEngine

DB_PATH = Path(__file__).with_name("academic_olap.db")


class RollupRequest(BaseModel):
    """Request payload for roll-up aggregation."""

    group_by_col: str
    measure: str = "marks_obtained"
    agg: Literal["mean", "sum", "count", "max", "min"] = "mean"


class DrilldownRequest(BaseModel):
    """Request payload for drill-down aggregation with optional filters."""

    group_by_cols: list[str] = Field(min_length=1)
    filters: dict[str, Any] | None = None
    measure: str = "marks_obtained"


class SliceRequest(BaseModel):
    """Request payload for cube slicing by one dimension value."""

    dimension_col: str
    value: Any
    measures: list[str] | None = None


class DiceRequest(BaseModel):
    """Request payload for cube dicing using multiple filters."""

    filter_dict: dict[str, Any] = Field(min_length=1)
    measures: list[str] | None = None


class PivotRequest(BaseModel):
    """Request payload for pivot table generation."""

    index_col: str
    columns_col: str
    values_col: str
    agg_func: str = "mean"


class TableResponse(BaseModel):
    """Tabular response format for OLAP operations."""

    columns: list[str]
    data: list[list[Any]]


class TableWithCountResponse(BaseModel):
    """Tabular response with row count metadata."""

    columns: list[str]
    data: list[list[Any]]
    row_count: int


class PivotResponse(BaseModel):
    """Pivot response format for matrix-like OLAP output."""

    index: list[Any]
    columns: list[Any]
    data: list[list[Any]]


class DimensionsResponse(BaseModel):
    """Response model containing UI filter dimensions."""

    dept_name: list[str]
    semester: list[str]
    academic_year: list[str]
    subject_name: list[str]
    exam_type: list[str]
    grade: list[str]


class SummaryResponse(BaseModel):
    """Response model for high-level system summary metrics."""

    total_students: int
    total_subjects: int
    total_departments: int
    years_of_data: int
    overall_pass_pct: float
    total_records: int


class ETLUploadResponse(BaseModel):
    """Response model for ETL upload execution."""

    rows_processed: int
    rows_failed: int
    status: str


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize and tear down the global OLAP engine."""
    if not DB_PATH.exists():
        raise RuntimeError(f"Database file not found: {DB_PATH}")

    init_auth_tables()
    app.state.olap_engine = OLAPEngine(str(DB_PATH))
    try:
        yield
    finally:
        app.state.olap_engine.close()


app = FastAPI(
    title="Academic Result Trend Analysis API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)


def get_engine(request: Request) -> OLAPEngine:
    """Fetch initialized OLAPEngine from app state."""
    engine = getattr(request.app.state, "olap_engine", None)
    if engine is None:
        raise HTTPException(status_code=500, detail="OLAP engine is not initialized.")
    return engine


def get_db_connection() -> sqlite3.Connection:
    """Create a SQLite connection for direct query endpoints."""
    if not DB_PATH.exists():
        raise HTTPException(status_code=404, detail="Database file not found.")

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def dataframe_to_columns_data(df: pd.DataFrame) -> tuple[list[str], list[list[Any]]]:
    """Convert DataFrame to JSON-safe columns/data arrays while replacing NaN with null."""
    safe_df = df.copy()
    if not safe_df.empty:
        safe_df = safe_df.astype(object).where(pd.notna(safe_df), None)

    columns = [str(column) for column in safe_df.columns.tolist()]
    data = safe_df.values.tolist()
    return columns, jsonable_encoder(data)


def pivot_to_payload(df: pd.DataFrame) -> PivotResponse:
    """Convert pivot DataFrame to API response shape and JSON-safe values."""
    safe_df = df.copy()
    if not safe_df.empty:
        safe_df = safe_df.astype(object).where(pd.notna(safe_df), None)

    index_values = jsonable_encoder(safe_df.index.tolist())
    column_values = [str(column) for column in safe_df.columns.tolist()]
    data_values = jsonable_encoder(safe_df.values.tolist())
    return PivotResponse(index=index_values, columns=column_values, data=data_values)


@app.post("/api/olap/rollup", response_model=TableResponse)
def rollup_endpoint(payload: RollupRequest, request: Request) -> TableResponse:
    """Run roll-up aggregation on the OLAP cube."""
    engine = get_engine(request)

    try:
        result_df = engine.roll_up(
            group_by_col=payload.group_by_col,
            measure=payload.measure,
            agg=payload.agg,
        )
        columns, data = dataframe_to_columns_data(result_df)
        return TableResponse(columns=columns, data=data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute rollup: {exc}") from exc


@app.post("/api/olap/drilldown", response_model=TableResponse)
def drilldown_endpoint(payload: DrilldownRequest, request: Request) -> TableResponse:
    """Run drill-down aggregation with optional filters."""
    engine = get_engine(request)

    try:
        result_df = engine.drill_down(
            group_by_cols=payload.group_by_cols,
            filters=payload.filters,
            measure=payload.measure,
        )
        columns, data = dataframe_to_columns_data(result_df)
        return TableResponse(columns=columns, data=data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute drilldown: {exc}") from exc


@app.post("/api/olap/slice", response_model=TableWithCountResponse)
def slice_endpoint(payload: SliceRequest, request: Request) -> TableWithCountResponse:
    """Run slice operation on the OLAP cube."""
    engine = get_engine(request)

    try:
        result_df = engine.slice_cube(
            dimension_col=payload.dimension_col,
            value=payload.value,
            measures=payload.measures,
        )
        columns, data = dataframe_to_columns_data(result_df)
        return TableWithCountResponse(columns=columns, data=data, row_count=len(result_df))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute slice: {exc}") from exc


@app.post("/api/olap/dice", response_model=TableWithCountResponse)
def dice_endpoint(payload: DiceRequest, request: Request) -> TableWithCountResponse:
    """Run dice operation on the OLAP cube."""
    engine = get_engine(request)

    try:
        result_df = engine.dice_cube(
            filter_dict=payload.filter_dict,
            measures=payload.measures,
        )
        columns, data = dataframe_to_columns_data(result_df)
        return TableWithCountResponse(columns=columns, data=data, row_count=len(result_df))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute dice: {exc}") from exc


@app.post("/api/olap/pivot", response_model=PivotResponse)
def pivot_endpoint(payload: PivotRequest, request: Request) -> PivotResponse:
    """Run pivot operation on the OLAP cube."""
    engine = get_engine(request)

    try:
        result_df = engine.pivot_data(
            index_col=payload.index_col,
            columns_col=payload.columns_col,
            values_col=payload.values_col,
            agg_func=payload.agg_func,
        )
        return pivot_to_payload(result_df)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to execute pivot: {exc}") from exc


@app.get("/api/dimensions", response_model=DimensionsResponse)
def dimensions_endpoint() -> DimensionsResponse:
    """Return unique values for API filtering dimensions fetched via SQLite."""
    queries = {
        "dept_name": "SELECT DISTINCT dept_name FROM DIM_DEPARTMENT ORDER BY dept_name",
        "semester": "SELECT DISTINCT semester FROM DIM_TIME ORDER BY semester",
        "academic_year": "SELECT DISTINCT academic_year FROM DIM_TIME ORDER BY academic_year",
        "subject_name": "SELECT DISTINCT subject_name FROM DIM_SUBJECT ORDER BY subject_name",
        "exam_type": "SELECT DISTINCT exam_type FROM DIM_TIME ORDER BY exam_type",
        "grade": "SELECT DISTINCT grade FROM FACT_RESULT ORDER BY grade",
    }

    try:
        with get_db_connection() as connection:
            payload: dict[str, list[str]] = {}
            for field_name, query in queries.items():
                rows = connection.execute(query).fetchall()
                payload[field_name] = [row[0] for row in rows if row[0] is not None]

        return DimensionsResponse(**payload)
    except HTTPException:
        raise
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail=f"Failed to fetch dimensions: {exc}") from exc


@app.get("/api/summary", response_model=SummaryResponse)
def summary_endpoint() -> SummaryResponse:
    """Return aggregate summary metrics fetched directly from SQLite."""
    try:
        with get_db_connection() as connection:
            total_students = connection.execute("SELECT COUNT(*) FROM DIM_STUDENT").fetchone()[0]
            total_subjects = connection.execute("SELECT COUNT(*) FROM DIM_SUBJECT").fetchone()[0]
            total_departments = connection.execute("SELECT COUNT(*) FROM DIM_DEPARTMENT").fetchone()[0]
            years_of_data = connection.execute("SELECT COUNT(DISTINCT academic_year) FROM DIM_TIME").fetchone()[0]
            overall_pass_pct = connection.execute(
                "SELECT ROUND(COALESCE(AVG(pass_fail_flag) * 100, 0), 2) FROM FACT_RESULT"
            ).fetchone()[0]
            total_records = connection.execute("SELECT COUNT(*) FROM FACT_RESULT").fetchone()[0]

        return SummaryResponse(
            total_students=int(total_students),
            total_subjects=int(total_subjects),
            total_departments=int(total_departments),
            years_of_data=int(years_of_data),
            overall_pass_pct=float(overall_pass_pct),
            total_records=int(total_records),
        )
    except HTTPException:
        raise
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail=f"Failed to fetch summary: {exc}") from exc


@app.post("/api/etl/upload", response_model=ETLUploadResponse)
async def etl_upload_endpoint(request: Request, file: UploadFile = File(...)) -> ETLUploadResponse:
    """Upload CSV data, run ETL pipeline, and refresh in-memory cube."""
    engine = get_engine(request)

    if not file.filename:
        raise HTTPException(status_code=400, detail="Uploaded file is missing a filename.")
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV uploads are supported.")

    run_timestamp = datetime.now().isoformat(timespec="seconds")
    temp_path: Path | None = None

    rows_read = 0
    rows_failed = 0
    rows_inserted = 0
    error_message = ""

    try:
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        with NamedTemporaryFile(delete=False, suffix=".csv") as temp_file:
            temp_file.write(content)
            temp_path = Path(temp_file.name)

        extracted_df = extract_data(temp_path)
        rows_read = len(extracted_df)
        transformed_df, rows_failed, _ = transform_data(extracted_df)
        rows_inserted = load_data(transformed_df, DB_PATH)

        engine.refresh_cube()

        return ETLUploadResponse(
            rows_processed=rows_read,
            rows_failed=rows_failed,
            status="success",
        )

    except HTTPException as exc:
        error_message = str(exc.detail)
        raise
    except (ValueError, FileNotFoundError) as exc:
        error_message = str(exc)
        raise HTTPException(status_code=400, detail=error_message) from exc
    except sqlite3.Error as exc:
        error_message = str(exc)
        raise HTTPException(status_code=500, detail=f"Database error during ETL upload: {exc}") from exc
    except Exception as exc:
        error_message = str(exc)
        raise HTTPException(status_code=500, detail=f"Unexpected ETL upload error: {exc}") from exc
    finally:
        write_log(
            run_timestamp=run_timestamp,
            file_processed=file.filename,
            rows_read=rows_read,
            rows_failed_validation=rows_failed,
            rows_inserted=rows_inserted,
            error_message=error_message,
        )

        if temp_path is not None and temp_path.exists():
            temp_path.unlink(missing_ok=True)

        await file.close()
