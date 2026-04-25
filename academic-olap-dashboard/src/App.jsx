import { Navigate, Route, Routes } from "react-router-dom";

import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import RollUpPage from "./pages/RollUpPage";
import DrillDownPage from "./pages/DrillDownPage";
import SlicePage from "./pages/SlicePage";
import DicePage from "./pages/DicePage";
import PivotPage from "./pages/PivotPage";
import ReportsPage from "./pages/ReportsPage";
import PlaceholderPage from "./pages/PlaceholderPage";
import { useAuth } from "./context/AuthContext";

function App() {
  const { token } = useAuth();

  function AuthAwareRedirect() {
    return <Navigate to={token ? "/dashboard" : "/login"} replace />;
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<AuthAwareRedirect />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/rollup" element={<RollUpPage />} />
          <Route path="/drilldown" element={<DrillDownPage />} />
          <Route path="/slice" element={<SlicePage />} />
          <Route path="/dice" element={<DicePage />} />
          <Route path="/pivot" element={<PivotPage />} />
          <Route element={<ProtectedRoute requiredRole="planner" />}>
            <Route path="/reports" element={<ReportsPage />} />
          </Route>
          <Route element={<ProtectedRoute requiredRole="admin" />}>
            <Route path="/admin" element={<PlaceholderPage title="Admin Panel" />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<AuthAwareRedirect />} />
    </Routes>
  );
}

export default App;
