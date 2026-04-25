import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar } from "react-chartjs-2";

ChartJS.register(BarElement, CategoryScale, Legend, LinearScale, Tooltip);

const api = axios.create({
  baseURL: "http://localhost:8000",
});

const measureOptions = ["marks_obtained", "pass_fail_flag", "attendance_pct"];
const aggregationOptions = ["mean", "sum", "count", "max", "min"];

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

function RollUpPage() {
  const [dimensions, setDimensions] = useState({});
  const [groupByCol, setGroupByCol] = useState("dept_name");
  const [measure, setMeasure] = useState("marks_obtained");
  const [aggregation, setAggregation] = useState("mean");
  const [result, setResult] = useState({ columns: [], data: [] });
  const [hasRun, setHasRun] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingDimensions, setLoadingDimensions] = useState(true);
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

        const dimensionMap = response.data || {};
        setDimensions(dimensionMap);

        const availableKeys = Object.keys(dimensionMap);
        if (availableKeys.length > 0 && !availableKeys.includes(groupByCol)) {
          setGroupByCol(availableKeys[0]);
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

  const groupByOptions = useMemo(() => Object.keys(dimensions), [dimensions]);

  const rows = useMemo(() => toObjectRows(result), [result]);

  const valueColumn = useMemo(() => {
    if (!result.columns?.length) {
      return "";
    }

    return result.columns.find((column) => column !== groupByCol) || result.columns[1] || "";
  }, [result.columns, groupByCol]);

  const chartData = useMemo(
    () => ({
      labels: rows.map((row) => String(row[groupByCol] ?? "Unknown")),
      datasets: [
        {
          label: valueColumn || "Value",
          data: rows.map((row) => Number(row[valueColumn] ?? 0)),
          backgroundColor: "#2E75B6",
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    }),
    [rows, groupByCol, valueColumn]
  );

  const runRollUp = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await api.post("/api/olap/rollup", {
        group_by_col: groupByCol,
        measure,
        agg: aggregation,
      });

      setResult(response.data);
      setHasRun(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to run roll-up query.");
      setHasRun(true);
      setResult({ columns: [], data: [] });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Roll-Up Analysis</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_1fr]">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Control Panel</h3>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Group By</label>
              <select
                value={groupByCol}
                onChange={(event) => setGroupByCol(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {groupByOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Measure</label>
              <select
                value={measure}
                onChange={(event) => setMeasure(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {measureOptions.map((option) => (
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

            <button
              type="button"
              onClick={runRollUp}
              disabled={loading || loadingDimensions || !groupByCol}
              className="w-full rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Run Roll-Up
            </button>
          </div>
        </section>

        <section className="rounded-xl bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-[#1A3C6E]">Results</h3>
            <span className="rounded-full bg-[#D5E8F0] px-3 py-1 text-xs font-semibold text-[#1A3C6E]">
              Rows: {rows.length}
            </span>
          </div>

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
              <div className="mb-6 h-[360px]">
                <Bar
                  data={chartData}
                  options={{
                    indexAxis: "y",
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                      legend: { display: false },
                    },
                  }}
                />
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
                        key={`${rowIndex}-${String(row[groupByCol])}`}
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

export default RollUpPage;
