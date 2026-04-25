import { useEffect, useMemo, useState } from "react";
import axios from "axios";

const api = axios.create({
  baseURL: "http://localhost:8000",
});

const dimensionOptions = ["dept_name", "semester", "academic_year", "subject_name", "exam_type"];
const measureOptions = [
  "student_id",
  "subject_name",
  "marks_obtained",
  "attendance_pct",
  "pass_fail_flag",
  "grade",
];

function toObjectRows(responsePayload) {
  const columns = responsePayload?.columns || [];
  const data = responsePayload?.data || [];

  return data.map((row) => {
    const item = {};
    columns.forEach((column, index) => {
      item[column] = row[index];
    });
    return item;
  });
}

function SlicePage() {
  const [dimensions, setDimensions] = useState({});
  const [dimensionCol, setDimensionCol] = useState("dept_name");
  const [value, setValue] = useState("");
  const [selectedMeasures, setSelectedMeasures] = useState([
    "student_id",
    "subject_name",
    "marks_obtained",
    "attendance_pct",
    "pass_fail_flag",
  ]);
  const [result, setResult] = useState({ columns: [], data: [], row_count: 0 });
  const [loadingDimensions, setLoadingDimensions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasRun, setHasRun] = useState(false);

  useEffect(() => {
    let active = true;

    async function fetchDimensions() {
      setLoadingDimensions(true);
      setError("");

      try {
        const response = await api.get("/api/dimensions");
        if (!active) {
          return;
        }

        const map = response.data || {};
        setDimensions(map);

        const initialDimension = dimensionOptions.find((option) => map[option]?.length) || dimensionOptions[0];
        setDimensionCol(initialDimension);
        setValue(map[initialDimension]?.[0] || "");
      } catch (err) {
        if (active) {
          setError(err.response?.data?.detail || "Failed to load dimensions.");
        }
      } finally {
        if (active) {
          setLoadingDimensions(false);
        }
      }
    }

    fetchDimensions();

    return () => {
      active = false;
    };
  }, []);

  const valueOptions = useMemo(() => dimensions[dimensionCol] || [], [dimensions, dimensionCol]);

  useEffect(() => {
    if (!valueOptions.includes(value)) {
      setValue(valueOptions[0] || "");
    }
  }, [valueOptions, value]);

  const rows = useMemo(() => toObjectRows(result), [result]);

  const summaryStats = useMemo(() => {
    const marks = rows
      .map((row) => Number(row.marks_obtained))
      .filter((number) => !Number.isNaN(number));
    const attendance = rows
      .map((row) => Number(row.attendance_pct))
      .filter((number) => !Number.isNaN(number));
    const passFlags = rows
      .map((row) => Number(row.pass_fail_flag))
      .filter((number) => !Number.isNaN(number));

    const avgMarks = marks.length ? marks.reduce((sum, item) => sum + item, 0) / marks.length : 0;
    const avgAttendance = attendance.length
      ? attendance.reduce((sum, item) => sum + item, 0) / attendance.length
      : 0;
    const passPct = passFlags.length
      ? (passFlags.reduce((sum, item) => sum + item, 0) / passFlags.length) * 100
      : 0;

    return {
      rowCount: Number(result.row_count || rows.length || 0),
      avgMarks,
      avgAttendance,
      passPct,
    };
  }, [rows, result.row_count]);

  const toggleMeasure = (measure) => {
    setSelectedMeasures((current) => {
      if (current.includes(measure)) {
        return current.filter((item) => item !== measure);
      }
      return [...current, measure];
    });
  };

  const applySlice = async () => {
    if (!dimensionCol || !value) {
      setError("Select both dimension and value.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await api.post("/api/olap/slice", {
        dimension_col: dimensionCol,
        value,
        measures: selectedMeasures,
      });

      setResult(response.data);
      setHasRun(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to apply slice.");
      setResult({ columns: [], data: [], row_count: 0 });
      setHasRun(true);
    } finally {
      setLoading(false);
    }
  };

  const stats = [
    { label: "Count", value: summaryStats.rowCount },
    { label: "Avg Marks", value: summaryStats.avgMarks.toFixed(2) },
    { label: "Avg Attendance", value: `${summaryStats.avgAttendance.toFixed(2)}%` },
    { label: "Pass %", value: `${summaryStats.passPct.toFixed(2)}%` },
  ];

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Slice Analysis</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_1fr]">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Control Panel</h3>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Dimension Column</label>
              <select
                value={dimensionCol}
                onChange={(event) => setDimensionCol(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {dimensionOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Value</label>
              <select
                value={value}
                onChange={(event) => setValue(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {valueOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">Measures to Display</p>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                {measureOptions.map((option) => (
                  <label key={option} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedMeasures.includes(option)}
                      onChange={() => toggleMeasure(option)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2E75B6]"
                    />
                    {option}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={applySlice}
              disabled={loading || loadingDimensions}
              className="w-full rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Apply Slice
            </button>
          </div>
        </section>

        <section className="space-y-4 rounded-xl bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-[#1A3C6E]">Results</h3>

          {loading || loadingDimensions ? (
            <div className="flex min-h-[320px] items-center justify-center">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2E75B6] border-t-transparent" />
            </div>
          ) : null}

          {!loading && !loadingDimensions && hasRun && rows.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-600">
              No results — adjust filters
            </div>
          ) : null}

          {!loading && !loadingDimensions && rows.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.label} className="rounded-lg border border-[#D5E8F0] bg-[#F4FAFD] p-4">
                    <p className="text-xl font-bold text-[#1A3C6E]">{stat.value}</p>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-[#F3F8FC] text-left text-[#1A3C6E]">
                    <tr>
                      {result.columns.map((column) => (
                        <th key={column} className="px-4 py-2 font-semibold">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {rows.map((row, rowIndex) => (
                      <tr
                        key={`${rowIndex}-${String(row[dimensionCol])}`}
                        className={rowIndex % 2 === 0 ? "bg-white" : "bg-[#F9FCFE]"}
                      >
                        {result.columns.map((column) => (
                          <td key={`${rowIndex}-${column}`} className="px-4 py-2 text-slate-700">
                            {row[column] ?? "-"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default SlicePage;
