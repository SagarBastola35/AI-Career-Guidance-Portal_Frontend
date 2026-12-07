import axios from "axios";

const api = axios.create({
  // Vite env var — set on Vercel to your Render URL + /api
  // Local: undefined → falls back to "/api" (Vite proxy handles it)
  baseURL: import.meta.env.VITE_API_URL || "/api",
  // 60s — accommodates Render free-tier cold starts
  timeout: 60000,
  // NOTE: Do NOT set a default Content-Type here.
  // axios sets application/json for objects and multipart/form-data
  // (with the correct boundary) for FormData automatically.
  // Setting a default Content-Type breaks mobile file uploads.
});

// Attach the Bearer token to every request automatically
api.interceptors.request.use(
  (config) => {
    const user = JSON.parse(localStorage.getItem("user") || "null");
    if (user?.token) {
      config.headers.Authorization = `Bearer ${user.token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// On 401, clear the session and redirect — but NOT for login/register,
// so wrong-password errors still surface to the user
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || "";
    const isAuthEndpoint =
      url.includes("/auth/login") || url.includes("/auth/register");
    if (error.response?.status === 401 && !isAuthEndpoint) {
      localStorage.removeItem("user");
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);

export default api;
