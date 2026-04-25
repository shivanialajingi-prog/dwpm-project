import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Chart as ChartJS,
  ArcElement,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Bar, Line, Pie } from "react-chartjs-2";

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip
);

const api = axios.create({
  baseURL: "http://localhost:8000",
});

function toObjectRows(tableResponse) {
  const columns = tableResponse?.columns || [];
  const rows = tableResponse?.data || [];
  return rows.map((row) => {
    const obj = {};
    columns.forEach((column, idx) => {
      obj[column] = row[idx];
    });
    return obj;
  });
}

function DashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState({
    total_students: 0,
    overall_pass_pct: 0,
    total_subjects: 0,
    total_departments: 0,
  });
  const [deptAverage, setDeptAverage] = useState([]);
  const [semesterPassTrend, setSemesterPassTrend] = useState([]);
  const [passFailCounts, setPassFailCounts] = useState({ pass: 0, fail: 0 });

  useEffect(() => {
    let active = true;

    async function fetchDashboardData() {
      setLoading(true);
      setError("");

      try {
        const [summaryRes, deptRes, semesterRes, passFailRes] = await Promise.all([
          api.get("/api/summary"),
          api.post("/api/olap/rollup", {
            group_by_col: "dept_name",
            measure: "marks_obtained",
            agg: "mean",
          }),
          api.post("/api/olap/rollup", {
            group_by_col: "semester",
            measure: "pass_fail_flag",
            agg: "mean",
          }),
          api.post("/api/olap/rollup", {
            group_by_col: "pass_fail_flag",
            measure: "result_id",
            agg: "count",
          }),
        ]);

        if (!active) {
          return;
        }

        setSummary(summaryRes.data);

        const deptRows = toObjectRows(deptRes.data);
        setDeptAverage(
          deptRows.map((row) => ({
            dept_name: row.dept_name,
            marks_obtained_mean: Number(row.marks_obtained_mean || 0),
          }))
        );

        const semesterRows = toObjectRows(semesterRes.data);
        setSemesterPassTrend(
          semesterRows.map((row) => ({
            semester: row.semester,
            pass_pct: Number(row.pass_fail_flag_mean || 0) * 100,
          }))
        );

        const passFailRows = toObjectRows(passFailRes.data);
        let pass = 0;
        let fail = 0;
        passFailRows.forEach((row) => {
          const flag = Number(row.pass_fail_flag);
          const count = Number(row.result_id_count || 0);
          if (flag === 1) {
            pass += count;
          } else {
            fail += count;
          }
        });
        setPassFailCounts({ pass, fail });
      } catch (err) {
        if (active) {
          setError(err.response?.data?.detail || "Failed to load dashboard data.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchDashboardData();

    return () => {
      active = false;
    };
  }, []);

  const barData = useMemo(
    () => ({
      labels: deptAverage.map((item) => item.dept_name),
      datasets: [
        {
          label: "Average Marks",
          data: deptAverage.map((item) => Number(item.marks_obtained_mean.toFixed(2))),
          backgroundColor: "#2E75B6",
          borderRadius: 6,
        },
      ],
    }),
    [deptAverage]
  );

  const lineData = useMemo(
    () => ({
      labels: semesterPassTrend.map((item) => item.semester),
      datasets: [
        {
          label: "Pass Percentage",
          data: semesterPassTrend.map((item) => Number(item.pass_pct.toFixed(2))),
          borderColor: "#1A3C6E",
          backgroundColor: "rgba(46, 117, 182, 0.18)",
          pointBackgroundColor: "#2E75B6",
          pointRadius: 4,
          tension: 0.35,
          fill: true,
        },
      ],
    }),
    [semesterPassTrend]
  );

  const pieData = useMemo(
    () => ({
      labels: ["Pass", "Fail"],
      datasets: [
        {
          data: [passFailCounts.pass, passFailCounts.fail],
          backgroundColor: ["#2E75B6", "#1A3C6E"],
          borderColor: ["#FFFFFF", "#FFFFFF"],
          borderWidth: 2,
        },
      ],
    }),
    [passFailCounts]
  );

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-14 w-14 animate-spin rounded-full border-4 border-[#2E75B6] border-t-transparent" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
        Error: {error}
      </div>
    );
  }

  const kpiCards = [
    {
      label: "Total Students",
      value: summary.total_students,
      border: "border-t-[#1A3C6E]",
    },
    {
      label: "Overall Pass%",
      value: `${Number(summary.overall_pass_pct || 0).toFixed(2)}%`,
      border: "border-t-[#2E75B6]",
    },
    {
      label: "Total Subjects",
      value: summary.total_subjects,
      border: "border-t-[#4D93D1]",
    },
    {
      label: "Departments",
      value: summary.total_departments,
      border: "border-t-[#0F5B94]",
    },
  ];

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className={`rounded-xl border-t-4 ${card.border} bg-white p-5 shadow-sm`}
          >
            <p className="text-3xl font-bold text-[#1A3C6E]">{card.value}</p>
            <p className="mt-2 text-sm font-semibold text-slate-600">{card.label}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-bold text-[#1A3C6E]">Department-wise Average Marks</h2>
          <div className="h-[320px]">
            <Bar
              data={barData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
              }}
            />
          </div>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-bold text-[#1A3C6E]">Semester-wise Pass % Trend</h2>
          <div className="h-[320px]">
            <Line
              data={lineData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                  y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                      callback: (value) => `${value}%`,
                    },
                  },
                },
              }}
            />
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-[#1A3C6E]">Overall Pass vs Fail</h2>
        <div className="mx-auto h-[340px] max-w-[420px]">
          <Pie
            data={pieData}
            options={{
              responsive: true,
              maintainAspectRatio: false,
            }}
          />
        </div>
      </section>
    </div>
  );
}

export default DashboardPage;
