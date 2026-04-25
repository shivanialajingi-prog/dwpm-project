import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";

function LoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("Analyst");

  const token = localStorage.getItem("token");
  if (token) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = (event) => {
    event.preventDefault();

    if (!username.trim() || !password.trim()) {
      return;
    }

    localStorage.setItem("token", `demo-token-${Date.now()}`);
    localStorage.setItem("role", role);
    navigate("/dashboard", { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#D5E8F0] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#BCD4E3] bg-white p-7 shadow-lg">
        <h1 className="mb-1 text-2xl font-bold text-[#1A3C6E]">Academic OLAP Analyzer</h1>
        <p className="mb-6 text-sm text-slate-600">Sign in to access dashboard analytics.</p>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="username" className="mb-1 block text-sm font-semibold text-[#1A3C6E]">
              Username
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-md border border-[#BCD4E3] px-3 py-2 outline-none ring-[#2E75B6] focus:ring"
              placeholder="Enter username"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-semibold text-[#1A3C6E]">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-[#BCD4E3] px-3 py-2 outline-none ring-[#2E75B6] focus:ring"
              placeholder="Enter password"
            />
          </div>

          <div>
            <label htmlFor="role" className="mb-1 block text-sm font-semibold text-[#1A3C6E]">
              Role
            </label>
            <select
              id="role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-md border border-[#BCD4E3] px-3 py-2 outline-none ring-[#2E75B6] focus:ring"
            >
              <option value="Analyst">Analyst</option>
              <option value="Admin">Admin</option>
            </select>
          </div>

          <button
            type="submit"
            className="w-full rounded-md bg-[#1A3C6E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#153055]"
          >
            Login
          </button>
        </form>
      </div>
    </div>
  );
}

export default LoginPage;
