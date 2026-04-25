import { useEffect, useMemo, useState } from "react";
import axios from "axios";

const api = axios.create({
  baseURL: "http://localhost:8000",
});

const measureOptions = [
  "student_id",
  "subject_name",
  "marks_obtained",
  "attendance_pct",
  "pass_fail_flag",
  "grade",
  "semester",
  "dept_name",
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

function createFilterRow(id, dimension, value) {
  return { id, dimension, value };
}

function DicePage() {
  const [dimensions, setDimensions] = useState({});
  const [filters, setFilters] = useState([
    createFilterRow(1, "", ""),
    createFilterRow(2, "", ""),
  ]);
  const [selectedMeasures, setSelectedMeasures] = useState([
    "student_id",
    "subject_name",
    "marks_obtained",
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
        const keys = Object.keys(map);

        setDimensions(map);

        const first = keys[0] || "";
        const second = keys[1] || first || "";
        setFilters([
          createFilterRow(1, first, map[first]?.[0] || ""),
          createFilterRow(2, second, map[second]?.[0] || ""),
        ]);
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

  const rows = useMemo(() => toObjectRows(result), [result]);
  const dimensionKeys = useMemo(() => Object.keys(dimensions), [dimensions]);

  const toggleMeasure = (measure) => {
    setSelectedMeasures((current) => {
      if (current.includes(measure)) {
        return current.filter((item) => item !== measure);
      }
      return [...current, measure];
    });
  };

  const updateFilter = (id, updates) => {
    setFilters((current) =>
      current.map((filter) => {
        if (filter.id !== id) {
          return filter;
        }

        const nextFilter = { ...filter, ...updates };
        if (updates.dimension !== undefined) {
          const values = dimensions[nextFilter.dimension] || [];
          nextFilter.value = values[0] || "";
        }

        return nextFilter;
      })
    );
  };

  const addFilter = () => {
    setFilters((current) => {
      if (current.length >= 6) {
        return current;
      }

      const defaultDimension = dimensionKeys[0] || "";
      const defaultValue = dimensions[defaultDimension]?.[0] || "";
      const nextId = Math.max(...current.map((item) => item.id), 0) + 1;
      return [...current, createFilterRow(nextId, defaultDimension, defaultValue)];
    });
  };

  const removeFilter = (id) => {
    setFilters((current) => current.filter((filter) => filter.id !== id));
  };

  const buildFilterDict = () => {
    const entries = filters
      .filter((filter) => filter.dimension && filter.value)
      .map((filter) => [filter.dimension, filter.value]);

    return Object.fromEntries(entries);
  };

  const applyDice = async () => {
    const filterDict = buildFilterDict();
    if (Object.keys(filterDict).length === 0) {
      setError("Add at least one valid filter.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await api.post("/api/olap/dice", {
        filter_dict: filterDict,
        measures: selectedMeasures,
      });

      setResult(response.data);
      setHasRun(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to apply dice.");
      setResult({ columns: [], data: [], row_count: 0 });
      setHasRun(true);
    } finally {
      setLoading(false);
    }
  };

  const escapeCsvValue = (value) => {
    const raw = value == null ? "" : String(value);
    if (raw.includes(",") || raw.includes("\n") || raw.includes('"')) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };

  const exportCsv = () => {
    if (!result.columns.length || !result.data.length) {
      return;
    }

    const lines = [
      result.columns.map(escapeCsvValue).join(","),
      ...result.data.map((row) => row.map(escapeCsvValue).join(",")),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dice_results.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Dice Analysis</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_1fr]">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Control Panel</h3>

          <div className="space-y-3">
            {filters.map((filter) => {
              const valueOptions = dimensions[filter.dimension] || [];
              return (
                <div key={filter.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase text-slate-600">Filter {filter.id}</p>
                    <button
                      type="button"
                      onClick={() => removeFilter(filter.id)}
                      className="rounded px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-200"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-2">
                    <select
                      value={filter.dimension}
                      onChange={(event) => updateFilter(filter.id, { dimension: event.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      {dimensionKeys.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filter.value}
                      onChange={(event) => updateFilter(filter.id, { value: event.target.value })}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      {valueOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={addFilter}
              disabled={filters.length >= 6}
              className="w-full rounded-md border border-[#2E75B6] px-4 py-2 text-sm font-semibold text-[#2E75B6] transition hover:bg-[#EAF3FA] disabled:cursor-not-allowed disabled:opacity-60"
            >
              + Add Filter
            </button>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">Measures</p>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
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
              onClick={applyDice}
              disabled={loading || loadingDimensions}
              className="w-full rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Apply Dice
            </button>
          </div>
        </section>

        <section className="rounded-xl bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-[#1A3C6E]">Results</h3>
            <button
              type="button"
              onClick={exportCsv}
              disabled={rows.length === 0}
              className="rounded-md bg-[#1A3C6E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#153055] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Export CSV
            </button>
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
                    <tr key={`${rowIndex}-${result.columns.map((column) => row[column]).join("-")}`}>
                      {result.columns.map((column) => {
                        const isPassFail = column === "pass_fail_flag";
                        const value = row[column];
                        const passClass =
                          isPassFail && Number(value) === 1
                            ? "bg-green-100 text-green-800"
                            : isPassFail && Number(value) === 0
                            ? "bg-red-100 text-red-800"
                            : "text-slate-700";

                        return (
                          <td key={`${rowIndex}-${column}`} className={`px-4 py-2 ${passClass}`}>
                            {value ?? "-"}
                          </td>
                        );
                      })}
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

export default DicePage;
