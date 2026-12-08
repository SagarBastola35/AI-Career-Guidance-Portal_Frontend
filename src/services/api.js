import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  timeout: 60000,
});

// Attach token to every request
api.interceptors.request.use(
  (config) => {
    try {
      const raw = localStorage.getItem("user");
      if (raw) {
        const u = JSON.parse(raw);
        const token = u?.token || u?.accessToken || u?.jwt;
        if (token) config.headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      /* ignore */
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Do NOT auto-wipe localStorage or auto-redirect on 401.
// Each page handles its own 401. This prevents the "session disappears
// after any background fetch fails" cascade.
api.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(error)
);

export default api;
