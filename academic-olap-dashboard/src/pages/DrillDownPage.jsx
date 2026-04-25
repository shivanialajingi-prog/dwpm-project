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

const groupByCheckboxOptions = ["dept_name", "subject_name", "semester", "batch"];
const measureOptions = ["marks_obtained", "pass_fail_flag", "attendance_pct"];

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

function DrillDownPage() {
  const [dimensions, setDimensions] = useState({});
  const [selectedGroupBy, setSelectedGroupBy] = useState(["dept_name", "subject_name"]);
  const [filterDimension, setFilterDimension] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [measure, setMeasure] = useState("marks_obtained");
  const [result, setResult] = useState({ columns: [], data: [] });
  const [hasRun, setHasRun] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingDimensions, setLoadingDimensions] = useState(true);
  const [error, setError] = useState("");
  const [sortConfig, setSortConfig] = useState({ column: "", direction: "asc" });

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

  const filterDimensionOptions = useMemo(() => Object.keys(dimensions), [dimensions]);

  const filterValueOptions = useMemo(() => {
    if (!filterDimension) {
      return [];
    }
    return dimensions[filterDimension] || [];
  }, [dimensions, filterDimension]);

  useEffect(() => {
    if (!filterDimension) {
      return;
    }

    const values = dimensions[filterDimension] || [];
    if (values.length > 0 && !values.includes(filterValue)) {
      setFilterValue(values[0]);
    }
  }, [dimensions, filterDimension, filterValue]);

  const rows = useMemo(() => toObjectRows(result), [result]);

  const sortedRows = useMemo(() => {
    if (!sortConfig.column) {
      return rows;
    }

    const sorted = [...rows];
    sorted.sort((a, b) => {
      const valueA = a[sortConfig.column];
      const valueB = b[sortConfig.column];

      const numA = Number(valueA);
      const numB = Number(valueB);
      const bothNumbers = !Number.isNaN(numA) && !Number.isNaN(numB);

      let compare = 0;
      if (bothNumbers) {
        compare = numA - numB;
      } else {
        compare = String(valueA ?? "").localeCompare(String(valueB ?? ""));
      }

      return sortConfig.direction === "asc" ? compare : -compare;
    });

    return sorted;
  }, [rows, sortConfig]);

  const valueColumn = useMemo(() => {
    if (!result.columns?.length) {
      return "";
    }

    return result.columns[result.columns.length - 1];
  }, [result.columns]);

  const chartData = useMemo(
    () => ({
      labels: sortedRows.map((row) =>
        selectedGroupBy.map((column) => String(row[column] ?? "Unknown")).join(" / ")
      ),
      datasets: [
        {
          label: valueColumn || "Value",
          data: sortedRows.map((row) => Number(row[valueColumn] ?? 0)),
          backgroundColor: "#2E75B6",
          borderRadius: 5,
        },
      ],
    }),
    [sortedRows, selectedGroupBy, valueColumn]
  );

  const toggleGroupBy = (column) => {
    setSelectedGroupBy((current) => {
      if (current.includes(column)) {
        return current.filter((item) => item !== column);
      }
      return [...current, column];
    });
  };

  const requestSort = (column) => {
    setSortConfig((current) => {
      if (current.column === column) {
        return {
          column,
          direction: current.direction === "asc" ? "desc" : "asc",
        };
      }
      return { column, direction: "asc" };
    });
  };

  const runDrillDown = async () => {
    if (selectedGroupBy.length === 0) {
      setError("Select at least one Group By column.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const filters = filterDimension && filterValue ? { [filterDimension]: filterValue } : undefined;

      const response = await api.post("/api/olap/drilldown", {
        group_by_cols: selectedGroupBy,
        filters,
        measure,
      });

      setResult(response.data);
      setSortConfig({ column: "", direction: "asc" });
      setHasRun(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to run drill-down query.");
      setResult({ columns: [], data: [] });
      setHasRun(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Drill-Down Analysis</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_1fr]">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Control Panel</h3>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">Group By Columns</p>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                {groupByCheckboxOptions.map((column) => (
                  <label key={column} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedGroupBy.includes(column)}
                      onChange={() => toggleGroupBy(column)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2E75B6]"
                    />
                    {column}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Filter Dimension (Optional)</label>
              <select
                value={filterDimension}
                onChange={(event) => {
                  const nextDimension = event.target.value;
                  setFilterDimension(nextDimension);
                  if (!nextDimension) {
                    setFilterValue("");
                  } else {
                    const values = dimensions[nextDimension] || [];
                    setFilterValue(values[0] || "");
                  }
                }}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">None</option>
                {filterDimensionOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Filter Value</label>
              <select
                value={filterValue}
                onChange={(event) => setFilterValue(event.target.value)}
                disabled={!filterDimension}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {filterValueOptions.map((option) => (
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

            <button
              type="button"
              onClick={runDrillDown}
              disabled={loading || loadingDimensions}
              className="w-full rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Drill Down
            </button>
          </div>
        </section>

        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Results</h3>

          {loading || loadingDimensions ? (
            <div className="flex min-h-[320px] items-center justify-center">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2E75B6] border-t-transparent" />
            </div>
          ) : null}

          {!loading && !loadingDimensions && hasRun && sortedRows.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-600">
              No results — adjust filters
            </div>
          ) : null}

          {!loading && !loadingDimensions && sortedRows.length > 0 ? (
            <>
              <div className="mb-6 h-[300px]">
                <Bar
                  data={chartData}
                  options={{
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
                          <button
                            type="button"
                            className="flex items-center gap-1"
                            onClick={() => requestSort(column)}
                          >
                            <span>{column}</span>
                            <span className="text-xs text-slate-500">
                              {sortConfig.column === column
                                ? sortConfig.direction === "asc"
                                  ? "▲"
                                  : "▼"
                                : "↕"}
                            </span>
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {sortedRows.map((row, rowIndex) => (
                      <tr
                        key={`${rowIndex}-${selectedGroupBy.map((column) => row[column]).join("-")}`}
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

export default DrillDownPage;
