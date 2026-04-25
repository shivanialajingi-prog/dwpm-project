import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import api, { configureApiClient } from "../api/axios";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [token, setToken] = useState("");
  const [user, setUser] = useState(null);

  const logout = useCallback(async () => {
    if (token) {
      try {
        await api.post("/auth/logout");
      } catch {
        // Stateless JWT logout should never block local cleanup.
      }
    }

    setToken("");
    setUser(null);
    navigate("/login", { replace: true });
  }, [navigate, token]);

  const login = useCallback(async (username, password) => {
    const response = await api.post("/auth/login", { username, password });
    const nextToken = response.data.access_token;
    const nextUser = {
      username: response.data.username,
      role: response.data.role,
    };

    setToken(nextToken);
    setUser(nextUser);
    return response.data;
  }, []);

  useEffect(() => {
    configureApiClient({
      getToken: () => token,
      onUnauthorized: () => {
        setToken("");
        setUser(null);
        navigate("/login", { replace: true });
      },
    });
  }, [navigate, token]);

  const value = useMemo(
    () => ({ token, user, login, logout }),
    [login, logout, token, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
