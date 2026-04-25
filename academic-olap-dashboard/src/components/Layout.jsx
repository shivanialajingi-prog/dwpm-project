import { NavLink, Outlet, useNavigate } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

function DashboardIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 19h16" />
      <path d="M7 16V9" />
      <path d="M12 16V5" />
      <path d="M17 16v-3" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M3 3h8v8H3z" />
      <path d="M13 3h8v8h-8z" />
      <path d="M3 13h8v8H3z" />
      <path d="M13 13h8v8h-8z" />
    </svg>
  );
}

function ReportIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M15 3v3h3" />
      <path d="M9 12h6" />
      <path d="M9 16h6" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M12 14a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
      <path d="M3 21a9 9 0 0 1 18 0" />
    </svg>
  );
}

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: <DashboardIcon /> },
  { to: "/rollup", label: "Roll-Up", icon: <ChartIcon /> },
  { to: "/drilldown", label: "Drill-Down", icon: <ChartIcon /> },
  { to: "/slice", label: "Slice", icon: <GridIcon /> },
  { to: "/dice", label: "Dice", icon: <GridIcon /> },
  { to: "/pivot", label: "Pivot", icon: <GridIcon /> },
  { to: "/reports", label: "Reports", icon: <ReportIcon />, roles: ["admin", "planner"] },
  { to: "/admin", label: "Admin", icon: <AdminIcon />, roles: ["admin"] },
];

function Layout() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const role = user?.role || "viewer";

  const roleBadgeStyles = {
    admin: "bg-red-600 text-white",
    planner: "bg-[#2E75B6] text-white",
    faculty: "bg-green-600 text-white",
    viewer: "bg-slate-500 text-white",
  };

  const handleLogout = () => {
    logout();
  };

  return (
    <div className="min-h-screen bg-[#D5E8F0] text-[#1A3C6E]">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[#B4CCDD] bg-white px-4 shadow-sm md:px-6">
        <h1 className="text-lg font-bold tracking-tight md:text-xl">Academic OLAP Analyzer</h1>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold md:text-sm ${
              roleBadgeStyles[role] || roleBadgeStyles.viewer
            }`}
          >
            Role: {role}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-md bg-[#1A3C6E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#153055] md:text-sm"
          >
            Logout
          </button>
        </div>
      </header>

      <div className="flex flex-col md:flex-row">
        <aside className="w-full border-b border-[#B4CCDD] bg-white px-3 py-4 md:min-h-[calc(100vh-4rem)] md:w-64 md:border-b-0 md:border-r">
          <nav className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-1">
            {navItems
              .filter((item) => !item.roles || item.roles.includes(role))
              .map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      isActive
                        ? "bg-[#1A3C6E] text-white"
                        : "bg-[#EEF5FA] text-[#1A3C6E] hover:bg-[#DDEBF5]"
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
          </nav>
        </aside>

        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default Layout;
