import axios from "axios";

let tokenGetter = () => null;
let unauthorizedHandler = null;

const api = axios.create({
  baseURL: "http://localhost:8000",
});

api.interceptors.request.use((config) => {
  const token = tokenGetter();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && unauthorizedHandler) {
      unauthorizedHandler();
    }
    return Promise.reject(error);
  }
);

export function configureApiClient({ getToken, onUnauthorized }) {
  tokenGetter = typeof getToken === "function" ? getToken : () => null;
  unauthorizedHandler = typeof onUnauthorized === "function" ? onUnauthorized : null;
}

export default api;
