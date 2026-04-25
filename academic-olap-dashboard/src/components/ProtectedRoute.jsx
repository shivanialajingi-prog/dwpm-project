import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

const roleRank = {
  viewer: 0,
  faculty: 1,
  planner: 2,
  admin: 3,
};

function ProtectedRoute({ requiredRole, children }) {
  const location = useLocation();
  const { token, user } = useAuth();

  if (!token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (requiredRole && roleRank[user?.role || "viewer"] < roleRank[requiredRole]) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center rounded-xl border border-red-200 bg-white p-6 text-center">
        <div>
          <h2 className="text-2xl font-bold text-red-700">Access Denied</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your role does not have permission to view this section.
          </p>
        </div>
      </div>
    );
  }

  return children ?? <Outlet />;
}

export default ProtectedRoute;
