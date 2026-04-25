import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";
import { Bar, Line } from "react-chartjs-2";

ChartJS.register(BarElement, CategoryScale, Legend, LineElement, LinearScale, PointElement, Tooltip);

const api = axios.create({
  baseURL: "http://localhost:8000",
});

const STORAGE_KEY = "academic_olap_saved_reports";
const REPORT_TYPES = [
  "Department Summary",
  "Subject Analysis",
  "Semester Trend",
  "Student Performance",
];
const semesterOptions = [
  { label: "Sem 1", value: "Semester 1" },
  { label: "Sem 2", value: "Semester 2" },
  { label: "Sem 3", value: "Semester 3" },
  { label: "Sem 4", value: "Semester 4" },
  { label: "Sem 5", value: "Semester 5" },
  { label: "Sem 6", value: "Semester 6" },
];

const chartPalette = ["#1A3C6E", "#2E75B6", "#4D93D1", "#0F5B94", "#6AA7DD", "#88BCE6"];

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

function aggregateMean(rows, groupByCol, valueCol) {
  const groups = rows.reduce((acc, row) => {
    const key = row[groupByCol] ?? "Unknown";
    const value = Number(row[valueCol]);
    if (Number.isNaN(value)) {
      return acc;
    }

    if (!acc[key]) {
      acc[key] = { total: 0, count: 0 };
    }
    acc[key].total += value;
    acc[key].count += 1;
    return acc;
  }, {});

  return Object.entries(groups)
    .map(([key, meta]) => [key, meta.count ? meta.total / meta.count : 0])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

function buildPivotFromRows(rows, indexCol, columnsCol, valuesCol) {
  const indexValues = [...new Set(rows.map((row) => row[indexCol]).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b))
  );
  const columnValues = [...new Set(rows.map((row) => row[columnsCol]).filter(Boolean))].sort((a, b) =>
    String(a).localeCompare(String(b))
  );

  const matrix = indexValues.map((indexValue) => {
    return columnValues.map((columnValue) => {
      const scoped = rows.filter(
        (row) => row[indexCol] === indexValue && row[columnsCol] === columnValue
      );
      const numbers = scoped
        .map((row) => Number(row[valuesCol]))
        .filter((value) => !Number.isNaN(value));

      if (!numbers.length) {
        return null;
      }
      return Number((numbers.reduce((sum, item) => sum + item, 0) / numbers.length).toFixed(2));
    });
  });

  return {
    index: indexValues,
    columns: columnValues,
    data: matrix,
  };
}

function computeSummaryFromPreview(preview) {
  const { kind } = preview;
  let rowCount = 0;
  let numericValues = [];

  if (kind === "pivot") {
    rowCount = preview.data.index.length;
    numericValues = preview.data.data
      .flat()
      .map((item) => Number(item))
      .filter((value) => !Number.isNaN(value));
  } else {
    rowCount = preview.data.rows.length;
    numericValues = preview.data.rows
      .flat()
      .map((item) => Number(item))
      .filter((value) => !Number.isNaN(value));
  }

  if (!numericValues.length) {
    return {
      rowCount,
      highest: "-",
      lowest: "-",
      average: "-",
    };
  }

  const highest = Math.max(...numericValues);
  const lowest = Math.min(...numericValues);
  const average = numericValues.reduce((sum, item) => sum + item, 0) / numericValues.length;

  return {
    rowCount,
    highest: highest.toFixed(2),
    lowest: lowest.toFixed(2),
    average: average.toFixed(2),
  };
}

function normalizeForExport(preview) {
  if (!preview) {
    return { columns: [], rows: [] };
  }

  if (preview.kind === "pivot") {
    const columns = [preview.meta.rowDimension, ...preview.data.columns];
    const rows = preview.data.data.map((row, index) => [preview.data.index[index], ...row]);
    return { columns, rows };
  }

  return {
    columns: preview.data.columns,
    rows: preview.data.rows,
  };
}

function escapeCsvValue(value) {
  const raw = value == null ? "" : String(value);
  if (raw.includes(",") || raw.includes("\n") || raw.includes('"')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function ReportsPage() {
  const previewRef = useRef(null);

  const [dimensions, setDimensions] = useState({ academic_year: [], dept_name: [] });
  const [reportType, setReportType] = useState("Department Summary");
  const [academicYear, setAcademicYear] = useState("");
  const [selectedDepartments, setSelectedDepartments] = useState([]);
  const [selectedSemesters, setSelectedSemesters] = useState([]);
  const [loadingDimensions, setLoadingDimensions] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [preview, setPreview] = useState(null);
  const [savedReports, setSavedReports] = useState([]);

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

        const payload = response.data || {};
        setDimensions(payload);

        const firstYear = payload.academic_year?.[0] || "";
        setAcademicYear(firstYear);
      } catch (err) {
        if (active) {
          const message = err.response?.data?.detail || "Failed to load dimensions.";
          setError(message);
          setToast(message);
        }
      } finally {
        if (active) {
          setLoadingDimensions(false);
        }
      }
    }

    fetchDimensions();

    const historyRaw = localStorage.getItem(STORAGE_KEY);
    if (historyRaw) {
      try {
        const parsed = JSON.parse(historyRaw);
        if (Array.isArray(parsed)) {
          setSavedReports(parsed.slice(0, 5));
        }
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }

    const timer = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const filterTags = useMemo(() => {
    const tags = [];
    if (academicYear) {
      tags.push(`Year: ${academicYear}`);
    }
    if (selectedDepartments.length) {
      tags.push(...selectedDepartments.map((dept) => `Dept: ${dept}`));
    }
    if (selectedSemesters.length) {
      tags.push(...selectedSemesters.map((sem) => `Sem: ${sem.replace("Semester ", "Sem ")}`));
    }
    return tags;
  }, [academicYear, selectedDepartments, selectedSemesters]);

  const summaryStats = useMemo(() => {
    if (!preview) {
      return { rowCount: 0, highest: "-", lowest: "-", average: "-" };
    }
    return computeSummaryFromPreview(preview);
  }, [preview]);

  const chartPayload = useMemo(() => {
    if (!preview) {
      return null;
    }

    if (preview.kind === "pivot") {
      const lineData = {
        labels: preview.data.columns,
        datasets: preview.data.index.slice(0, 6).map((name, idx) => ({
          label: String(name),
          data: preview.data.data[idx],
          borderColor: chartPalette[idx % chartPalette.length],
          backgroundColor: `${chartPalette[idx % chartPalette.length]}33`,
          tension: 0.35,
          fill: false,
        })),
      };
      return { chartType: "line", data: lineData };
    }

    const labelColumn = preview.data.columns[0];
    const valueColumn =
      preview.data.columns.find((column, idx) => idx > 0 && !Number.isNaN(Number(preview.data.rows[0]?.[idx]))) ||
      preview.data.columns[1];

    const barData = {
      labels: preview.data.rows.map((row) => String(row[0] ?? "Unknown")),
      datasets: [
        {
          label: valueColumn || "Value",
          data: preview.data.rows.map((row, rowIndex) => {
            const cellIndex = preview.data.columns.indexOf(valueColumn);
            const value = Number(row[cellIndex]);
            return Number.isNaN(value) ? rowIndex + 1 : value;
          }),
          backgroundColor: "#2E75B6",
          borderRadius: 6,
        },
      ],
    };

    const selectedChartType = reportType === "Semester Trend" ? "line" : "bar";
    return {
      chartType: selectedChartType,
      data: barData,
      labelColumn,
      valueColumn,
    };
  }, [preview, reportType]);

  const toggleDepartment = (department) => {
    setSelectedDepartments((current) => {
      if (current.includes(department)) {
        return current.filter((item) => item !== department);
      }
      return [...current, department];
    });
  };

  const toggleSemester = (semester) => {
    setSelectedSemesters((current) => {
      if (current.includes(semester)) {
        return current.filter((item) => item !== semester);
      }
      return [...current, semester];
    });
  };

  const saveReportHistory = (nextPreview) => {
    const reportRecord = {
      title: nextPreview.title,
      date: nextPreview.generatedOn,
      type: nextPreview.type,
      filters: nextPreview.filters,
      data: nextPreview,
    };

    const nextHistory = [reportRecord, ...savedReports].slice(0, 5);
    setSavedReports(nextHistory);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextHistory));
  };

  const buildFilterDict = () => {
    const filterDict = {};

    if (academicYear) {
      filterDict.academic_year = academicYear;
    }
    if (selectedDepartments.length === 1) {
      filterDict.dept_name = selectedDepartments[0];
    } else if (selectedDepartments.length > 1) {
      filterDict.dept_name = selectedDepartments;
    }
    if (selectedSemesters.length === 1) {
      filterDict.semester = selectedSemesters[0];
    } else if (selectedSemesters.length > 1) {
      filterDict.semester = selectedSemesters;
    }

    return filterDict;
  };

  const generateReport = async () => {
    setLoading(true);
    setError("");

    const generatedOn = new Date().toLocaleString();
    const filters = {
      academicYear,
      departments: selectedDepartments,
      semesters: selectedSemesters,
    };

    try {
      const filterDict = buildFilterDict();
      const hasFilters = Object.keys(filterDict).length > 0;
      let diceRows = [];

      if (hasFilters && ["Department Summary", "Subject Analysis"].includes(reportType)) {
        const diceResponse = await api.post("/api/olap/dice", {
          filter_dict: filterDict,
          measures: [
            "dept_name",
            "subject_name",
            "semester",
            "academic_year",
            "student_id",
            "marks_obtained",
            "attendance_pct",
            "pass_fail_flag",
          ],
        });
        diceRows = toObjectRows(diceResponse.data);
      }

      if (reportType === "Department Summary") {
        let tableData;

        if (hasFilters) {
          const aggregated = aggregateMean(diceRows, "dept_name", "marks_obtained");
          tableData = {
            columns: ["dept_name", "marks_obtained_mean"],
            rows: aggregated,
          };
        } else {
          const response = await api.post("/api/olap/rollup", {
            group_by_col: "dept_name",
            measure: "marks_obtained",
            agg: "mean",
          });
          tableData = {
            columns: response.data.columns,
            rows: response.data.data,
          };
        }

        const nextPreview = {
          title: "Department Summary Report",
          generatedOn,
          type: reportType,
          filters,
          kind: "table",
          data: tableData,
          meta: { rowDimension: "dept_name" },
        };
        setPreview(nextPreview);
        saveReportHistory(nextPreview);
      }

      if (reportType === "Subject Analysis") {
        let tableData;

        if (hasFilters) {
          const aggregated = aggregateMean(diceRows, "subject_name", "marks_obtained");
          tableData = {
            columns: ["subject_name", "marks_obtained_mean"],
            rows: aggregated,
          };
        } else {
          const response = await api.post("/api/olap/rollup", {
            group_by_col: "subject_name",
            measure: "marks_obtained",
            agg: "mean",
          });
          tableData = {
            columns: response.data.columns,
            rows: response.data.data,
          };
        }

        const nextPreview = {
          title: "Subject Analysis Report",
          generatedOn,
          type: reportType,
          filters,
          kind: "table",
          data: tableData,
          meta: { rowDimension: "subject_name" },
        };
        setPreview(nextPreview);
        saveReportHistory(nextPreview);
      }

      if (reportType === "Semester Trend") {
        const response = await api.post("/api/olap/pivot", {
          index_col: "dept_name",
          columns_col: "semester",
          values_col: "marks_obtained",
          agg_func: "mean",
        });

        let pivotPayload = response.data;

        if (hasFilters) {
          const diceResponse = await api.post("/api/olap/dice", {
            filter_dict: filterDict,
            measures: ["dept_name", "semester", "marks_obtained", "academic_year"],
          });
          const filteredRows = toObjectRows(diceResponse.data);
          pivotPayload = buildPivotFromRows(filteredRows, "dept_name", "semester", "marks_obtained");
        }

        const nextPreview = {
          title: "Semester Trend Report",
          generatedOn,
          type: reportType,
          filters,
          kind: "pivot",
          data: pivotPayload,
          meta: { rowDimension: "dept_name" },
        };
        setPreview(nextPreview);
        saveReportHistory(nextPreview);
      }

      if (reportType === "Student Performance") {
        const drillFilters = {};
        if (selectedDepartments.length > 0) {
          drillFilters.dept_name = selectedDepartments[0];
        }
        if (academicYear) {
          drillFilters.academic_year = academicYear;
        }

        const response = await api.post("/api/olap/drilldown", {
          group_by_cols: ["student_id"],
          filters: Object.keys(drillFilters).length ? drillFilters : null,
          measure: "marks_obtained",
        });

        const nextPreview = {
          title: "Student Performance Report",
          generatedOn,
          type: reportType,
          filters,
          kind: "table",
          data: {
            columns: response.data.columns,
            rows: response.data.data,
          },
          meta: { rowDimension: "student_id" },
        };
        setPreview(nextPreview);
        saveReportHistory(nextPreview);
      }
    } catch (err) {
      const message = err.response?.data?.detail || "Failed to generate report.";
      setError(message);
      setToast(message);
    } finally {
      setLoading(false);
    }
  };

  const exportPdf = async () => {
    if (!previewRef.current) {
      return;
    }

    try {
      const canvas = await html2canvas(previewRef.current, {
        scale: 2,
        useCORS: true,
      });
      const imgData = canvas.toDataURL("image/png");

      const pdf = new jsPDF("p", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const imgWidth = pageWidth - margin * 2;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let renderHeight = imgHeight;
      if (renderHeight > pageHeight - margin * 2) {
        renderHeight = pageHeight - margin * 2;
      }

      pdf.addImage(imgData, "PNG", margin, margin, imgWidth, renderHeight);
      pdf.save("report_preview.pdf");
    } catch {
      setToast("PDF export failed.");
    }
  };

  const exportCsv = () => {
    const normalized = normalizeForExport(preview);
    if (!normalized.columns.length) {
      return;
    }

    const lines = [
      normalized.columns.map(escapeCsvValue).join(","),
      ...normalized.rows.map((row) => row.map(escapeCsvValue).join(",")),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "report_data.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const copyTable = async () => {
    const normalized = normalizeForExport(preview);
    if (!normalized.columns.length) {
      return;
    }

    const content = [
      normalized.columns.join("\t"),
      ...normalized.rows.map((row) => row.map((item) => (item == null ? "" : String(item))).join("\t")),
    ].join("\n");

    try {
      await navigator.clipboard.writeText(content);
      setToast("Table copied to clipboard.");
    } catch {
      setToast("Copy failed.");
    }
  };

  const reloadSavedReport = (saved) => {
    setPreview(saved.data);
    setReportType(saved.type || "Department Summary");
  };

  const clearHistory = () => {
    setSavedReports([]);
    localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-[#1A3C6E]">Reports</h2>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Report Builder</h3>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.1fr_1fr_1fr]">
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">Report Type</p>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                {REPORT_TYPES.map((type) => (
                  <label key={type} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="radio"
                      name="reportType"
                      value={type}
                      checked={reportType === type}
                      onChange={(event) => setReportType(event.target.value)}
                      className="h-4 w-4 border-slate-300 text-[#2E75B6]"
                    />
                    {type}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Academic Year</label>
              <select
                value={academicYear}
                onChange={(event) => setAcademicYear(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {dimensions.academic_year?.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold text-slate-700">Department Filters</p>
            <div className="max-h-52 space-y-2 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
              {dimensions.dept_name?.map((dept) => (
                <label key={dept} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={selectedDepartments.includes(dept)}
                    onChange={() => toggleDepartment(dept)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2E75B6]"
                  />
                  {dept}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">Semester Filters</p>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                {semesterOptions.map((semester) => (
                  <label key={semester.value} className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedSemesters.includes(semester.value)}
                      onChange={() => toggleSemester(semester.value)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2E75B6]"
                    />
                    {semester.label}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={generateReport}
              disabled={loading || loadingDimensions}
              className="w-full rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Generate Report
            </button>
          </div>
        </div>
      </section>

      <section ref={previewRef} className="rounded-xl bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-[#1A3C6E]">
              {preview ? preview.title : "Report Preview"}
            </h3>
            <p className="text-sm text-slate-500">
              Generated on: {preview ? preview.generatedOn : "-"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {filterTags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[#D5E8F0] px-3 py-1 text-xs font-semibold text-[#1A3C6E]"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>

        {loading || loadingDimensions ? (
          <div className="flex min-h-[320px] items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-[#2E75B6] border-t-transparent" />
          </div>
        ) : null}

        {!loading && !loadingDimensions && !preview ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-slate-600">
            No results — adjust filters
          </div>
        ) : null}

        {!loading && !loadingDimensions && preview ? (
          <>
            <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-lg border border-[#D5E8F0] bg-[#F4FAFD] p-3">
                <p className="text-xl font-bold text-[#1A3C6E]">{summaryStats.rowCount}</p>
                <p className="text-xs font-semibold uppercase text-slate-600">Row Count</p>
              </div>
              <div className="rounded-lg border border-[#D5E8F0] bg-[#F4FAFD] p-3">
                <p className="text-xl font-bold text-[#1A3C6E]">{summaryStats.highest}</p>
                <p className="text-xs font-semibold uppercase text-slate-600">Highest Value</p>
              </div>
              <div className="rounded-lg border border-[#D5E8F0] bg-[#F4FAFD] p-3">
                <p className="text-xl font-bold text-[#1A3C6E]">{summaryStats.lowest}</p>
                <p className="text-xs font-semibold uppercase text-slate-600">Lowest Value</p>
              </div>
              <div className="rounded-lg border border-[#D5E8F0] bg-[#F4FAFD] p-3">
                <p className="text-xl font-bold text-[#1A3C6E]">{summaryStats.average}</p>
                <p className="text-xs font-semibold uppercase text-slate-600">Average</p>
              </div>
            </div>

            {chartPayload ? (
              <div className="mb-6 h-[320px] rounded-lg border border-slate-200 p-3">
                {chartPayload.chartType === "line" ? (
                  <Line
                    data={chartPayload.data}
                    options={{ responsive: true, maintainAspectRatio: false }}
                  />
                ) : (
                  <Bar
                    data={chartPayload.data}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { display: false } },
                    }}
                  />
                )}
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              {preview.kind === "pivot" ? (
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-[#F3F8FC] text-left text-[#1A3C6E]">
                    <tr>
                      <th className="px-4 py-2 font-semibold">{preview.meta.rowDimension}</th>
                      {preview.data.columns.map((column) => (
                        <th key={column} className="px-4 py-2 font-semibold">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {preview.data.data.map((row, rowIndex) => (
                      <tr key={`${rowIndex}-${String(preview.data.index[rowIndex])}`}>
                        <td className="px-4 py-2 font-semibold text-slate-700">
                          {preview.data.index[rowIndex]}
                        </td>
                        {row.map((cell, colIndex) => (
                          <td key={`${rowIndex}-${colIndex}`} className="px-4 py-2 text-slate-700">
                            {cell ?? "-"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-[#F3F8FC] text-left text-[#1A3C6E]">
                    <tr>
                      {preview.data.columns.map((column) => (
                        <th key={column} className="px-4 py-2 font-semibold">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {preview.data.rows.map((row, rowIndex) => (
                      <tr key={`${rowIndex}-${String(row[0])}`}>
                        {row.map((cell, colIndex) => (
                          <td key={`${rowIndex}-${colIndex}`} className="px-4 py-2 text-slate-700">
                            {cell ?? "-"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        ) : null}
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h3 className="mb-4 text-lg font-semibold text-[#1A3C6E]">Export</h3>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={exportPdf}
            disabled={!preview}
            className="rounded-md bg-[#1A3C6E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#153055] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Export PDF
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!preview}
            className="rounded-md bg-[#2E75B6] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#245F91] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={copyTable}
            disabled={!preview}
            className="rounded-md border border-[#2E75B6] px-4 py-2 text-sm font-semibold text-[#2E75B6] transition hover:bg-[#EAF3FA] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Copy Table
          </button>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-[#1A3C6E]">Saved Reports</h3>
          <button
            type="button"
            onClick={clearHistory}
            className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50"
          >
            Clear History
          </button>
        </div>

        {savedReports.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            No reports saved yet.
          </div>
        ) : (
          <div className="space-y-3">
            {savedReports.slice(0, 5).map((saved, index) => (
              <div
                key={`${saved.title}-${saved.date}-${index}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F9FCFE] p-3"
              >
                <div>
                  <p className="font-semibold text-[#1A3C6E]">{saved.title}</p>
                  <p className="text-xs text-slate-500">{saved.type}</p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-[#D5E8F0] px-3 py-1 text-xs font-semibold text-[#1A3C6E]">
                    {saved.date}
                  </span>
                  <button
                    type="button"
                    onClick={() => reloadSavedReport(saved)}
                    className="rounded-md bg-[#2E75B6] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#245F91]"
                  >
                    Reload
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white shadow-lg">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

export default ReportsPage;
