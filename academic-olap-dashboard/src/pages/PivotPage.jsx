import { useEffect, useMemo, useState } from "react";
import axios from "axios";

const api = axios.create({
  baseURL: "http://localhost:8000",
});

const valueOptions = ["marks_obtained", "pass_fail_flag", "attendance_pct"];
const aggregationOptions = ["mean", "sum", "count", "max", "min"];

function getCellColorClass(value) {
  const numeric = Number(value);
  if (Number.isNaN(numeric)) {
    return "bg-white text-slate-700";
  }

  if (numeric < 50) {
    return "bg-red-100 text-red-800";
  }
  if (numeric <= 70) {
    return "bg-yellow-100 text-yellow-800";
  }
  return "bg-green-100 text-green-800";
}

function PivotPage() {
  const [dimensions, setDimensions] = useState({});
  const [rowDimension, setRowDimension] = useState("dept_name");
  const [columnDimension, setColumnDimension] = useState("semester");
  const [valuesCol, setValuesCol] = useState("marks_obtained");
  const [aggregation, setAggregation] = useState("mean");
  const [result, setResult] = useState({ index: [], columns: [], data: [] });
  const [loadingDimensions, setLoadingDimensions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [hasRun, setHasRun] = useState(false);
  const [error, setError] = useState("");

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
        const keys = Object.keys(map);

        setDimensions(map);
        if (keys.length > 0) {
          const rowDefault = keys.includes("dept_name") ? "dept_name" : keys[0];
          const colDefault = keys.includes("semester") ? "semester" : keys[1] || keys[0];
          setRowDimension(rowDefault);
          setColumnDimension(colDefault);
        }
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

  const dimensionOptions = useMemo(() => Object.keys(dimensions), [dimensions]);

  const runPivot = async (rowKey = rowDimension, columnKey = columnDimension) => {
    if (!rowKey || !columnKey) {
      setError("Select row and column dimensions.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await api.post("/api/olap/pivot", {
        index_col: rowKey,
        columns_col: columnKey,
        values_col: valuesCol,
        agg_func: aggregation,
      });

      setResult(response.data);
      setHasRun(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to generate pivot table.");
      setResult({ index: [], columns: [], data: [] });
      setHasRun(true);
    } finally {
      setLoading(false);
    }
  };

  const swapAxes = () => {
    const nextRow = columnDimension;
    const nextColumn = rowDimension;

    setRowDimension(nextRow);
    setColumnDimension(nextColumn);
    runPivot(nextRow, nextColumn);
  };

  const hasData = result.columns.length > 0 && result.data.length > 0;

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Pivot Analysis</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_1fr]">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Control Panel</h3>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Row Dimension</label>
              <select
                value={rowDimension}
                onChange={(event) => setRowDimension(event.target.value)}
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
              <label className="mb-1 block text-sm font-semibold text-slate-700">Column Dimension</label>
              <select
                value={columnDimension}
                onChange={(event) => setColumnDimension(event.target.value)}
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
              <label className="mb-1 block text-sm font-semibold text-slate-700">Values</label>
              <select
                value={valuesCol}
                onChange={(event) => setValuesCol(event.target.value)}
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
              <label className="mb-1 block text-sm font-semibold text-slate-700">Aggregation</label>
              <select
                value={aggregation}
                onChange={(event) => setAggregation(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {aggregationOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => runPivot()}
                disabled={loading || loadingDimensions}
                className="rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Generate Pivot
              </button>
              <button
                type="button"
                onClick={swapAxes}
                disabled={loading || loadingDimensions}
                className="rounded-md border border-[#2E75B6] px-4 py-2 text-sm font-semibold text-[#2E75B6] transition hover:bg-[#EAF3FA] disabled:cursor-not-allowed disabled:opacity-60"
              >
                Swap Axes
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Pivot Results</h3>

          {loading || loadingDimensions ? (
            <div className="flex min-h-[320px] items-center justify-center">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2E75B6] border-t-transparent" />
            </div>
          ) : null}

          {!loading && !loadingDimensions && hasRun && !hasData ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-600">
              No results — adjust filters
            </div>
          ) : null}

          {!loading && !loadingDimensions && hasData ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-[#F3F8FC] text-[#1A3C6E]">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">{rowDimension}</th>
                    {result.columns.map((column) => (
                      <th key={column} className="px-4 py-2 text-left font-semibold">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {result.data.map((row, rowIndex) => (
                    <tr key={`${rowIndex}-${String(result.index[rowIndex])}`}>
                      <td className="bg-[#F9FCFE] px-4 py-2 font-semibold text-slate-700">
                        {result.index[rowIndex] ?? "-"}
                      </td>
                      {row.map((cellValue, columnIndex) => (
                        <td
                          key={`${rowIndex}-${columnIndex}`}
                          className={`px-4 py-2 ${getCellColorClass(cellValue)}`}
                        >
                          {cellValue ?? "-"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default PivotPage;
