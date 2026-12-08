import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import toast from "react-hot-toast";
// Read store directly — no useSelector hook (that crashed before),
// but the store itself always has the live token even if localStorage was cleared.
import { store } from "../store/store";

const _env = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_BASE = _env
  ? (_env.endsWith("/api") ? _env : `${_env}/api`)
  : "/api";

// ---------- Token extraction: Redux first, localStorage fallback ----------
const extractToken = (obj) => {
  if (!obj || typeof obj !== "object") return null;
  const candidates = [
    obj.token,
    obj.accessToken,
    obj.jwt,
    obj.authToken,
    obj.data?.token,
    obj.data?.accessToken,
    obj.user?.token,
    obj.auth?.token,
  ];
  for (const t of candidates) {
    if (typeof t === "string" && t.length > 10) return t;
  }
  return null;
};

const getToken = () => {
  // 1. Try Redux store (in-memory, survives 401 cascades)
  try {
    const state = store?.getState?.();
    const reduxUser =
      state?.auth?.user ||
      state?.user?.current ||
      state?.user?.user ||
      state?.auth?.currentUser;
    const rt = extractToken(reduxUser);
    if (rt) {
      console.log("[ResumeAnalyzer] Token from Redux ✓", rt.length, "chars");
      return rt;
    }
  } catch (e) {
    console.warn("[ResumeAnalyzer] Redux read failed:", e?.message);
  }

  // 2. Try localStorage under all known keys
  try {
    for (const key of ["user", "auth", "token", "currentUser"]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      // Some apps store bare JWT string instead of JSON
      if (raw.startsWith("eyJ") && raw.length > 20) {
        console.log("[ResumeAnalyzer] Token from localStorage[raw] ✓", raw.length, "chars");
        return raw;
      }
      try {
        const parsed = JSON.parse(raw);
        const lt = extractToken(parsed);
        if (lt) {
          console.log(`[ResumeAnalyzer] Token from localStorage["${key}"] ✓`, lt.length, "chars");
          return lt;
        }
      } catch {
        /* not JSON, skip */
      }
    }
  } catch (e) {
    console.warn("[ResumeAnalyzer] localStorage read failed:", e?.message);
  }

  console.warn("[ResumeAnalyzer] No token found in Redux or localStorage");
  return null;
};

// ---------- Error Boundary ----------
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error("ResumeAnalyzer crash:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: "80px 20px", fontFamily: "sans-serif" }}>
          <h2 style={{ color: "#dc2626" }}>Resume Analyzer failed to load</h2>
          <p>{this.state.error?.message || "Unknown error"}</p>
          <pre
            style={{
              fontSize: 12,
              background: "#f3f4f6",
              padding: 12,
              overflow: "auto",
            }}
          >
            {String(this.state.error?.stack || "").slice(0, 600)}
          </pre>
          <button
            onClick={() => window.location.reload()}
            style={{
              padding: "8px 16px",
              background: "#4f46e5",
              color: "white",
              border: 0,
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------- Inner component ----------
function ResumeAnalyzerInner() {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    const update = () => setHasToken(!!getToken());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("storage", update);
    };
  }, []);

  const isAcceptable = (f) => {
    if (!f) return false;
    const name = (f.name || "").toLowerCase();
    const type = (f.type || "").toLowerCase();
    return (
      name.endsWith(".pdf") ||
      name.endsWith(".txt") ||
      type === "application/pdf" ||
      type === "application/octet-stream" ||
      type === "text/plain"
    );
  };

  const handleFilePick = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!isAcceptable(f)) {
      toast.error("Please select a PDF or TXT file");
      return;
    }
    setFile(f);
    setAnalysis(null);
  };

  const fetchResumes = async () => {
    const token = getToken();
    if (!token) return;
    setLoadingResumes(true);
    try {
      const res = await axios.get(`${API_BASE}/resume`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 60000,
      });
      setResumes(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.warn("Fetch resumes failed:", e.message);
    } finally {
      setLoadingResumes(false);
    }
  };

  useEffect(() => {
    fetchResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAnalyze = async () => {
    if (!file) {
      toast.error("Please select a file first");
      return;
    }

    // Try Redux + localStorage fallback — both re-read fresh at click time
    const token = getToken();
    if (!token) {
      setHasToken(false);
      toast.error(
        (t) => (
          <span>
            Not logged in.{" "}
            <button
              onClick={() => {
                localStorage.removeItem("user");
                window.location.href = "/login";
              }}
              style={{
                textDecoration: "underline",
                fontWeight: "bold",
                color: "#4f46e5",
              }}
            >
              Click here to log in
            </button>
          </span>
        ),
        { duration: 15000 }
      );
      return;
    }

    setHasToken(true);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("resume", file, file.name || "resume.pdf");

      const res = await axios.post(`${API_BASE}/resume/upload`, formData, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 90000,
      });

      setAnalysis(res?.data?.resume?.analysis || null);
      toast.success("Resume analyzed successfully!");
      fetchResumes();
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      const status = err.response?.status;
      const body = err.response?.data;
      const msg =
        status === 401
          ? "Session expired. Please log in again."
          : !err.response
          ? `Network error (${err.code || err.message}). Retry in 60s.`
          : `${status} — ${body?.message || body?.error || "Server error"}`;
      toast.error(`Upload failed: ${msg}`, { duration: 15000 });
      if (status === 401) {
        setHasToken(false);
        // Clear stale session so interceptor doesn't keep failing
        try {
          localStorage.removeItem("user");
        } catch {}
      }
    } finally {
      setUploading(false);
    }
  };

  const deleteResume = async (id) => {
    const token = getToken();
    if (!token) return;
    try {
      await axios.delete(`${API_BASE}/resume/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 60000,
      });
      toast.success("Resume deleted");
      fetchResumes();
    } catch {
      toast.error("Failed to delete");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 pt-20 pb-12 px-4">
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl md:text-4xl font-bold text-gray-900">
            AI Resume{" "}
            <span className="bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">
              Analyzer
            </span>
          </h1>
          <p className="text-gray-500 mt-2">
            Get AI-powered insights to optimize your resume for ATS
          </p>
          {!hasToken && (
            <div className="mt-4 inline-block bg-amber-50 border border-amber-300 text-amber-800 px-4 py-2 rounded-lg text-sm">
              ⚠️ Session missing —{" "}
              <button
                onClick={() => {
                  localStorage.removeItem("user");
                  window.location.href = "/login";
                }}
                className="underline font-semibold"
              >
                log in again
              </button>
            </div>
          )}
        </div>

        {/* Upload Card */}
        <div className="bg-white/80 backdrop-blur-sm border border-white/20 shadow-xl rounded-2xl p-6 mb-6">
          <h2 className="text-xl font-semibold mb-4 text-gray-800">Upload Resume</h2>

          <label
            htmlFor="resume-input"
            className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-indigo-300 rounded-xl cursor-pointer hover:bg-indigo-50 transition-colors"
          >
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#6366f1"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <p className="text-sm text-gray-600 mt-2">
              {file ? file.name : "Tap to choose a PDF or TXT file"}
            </p>
            <p className="text-xs text-gray-400 mt-1">Max 5MB</p>
            <input
              id="resume-input"
              ref={inputRef}
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={handleFilePick}
              className="hidden"
            />
          </label>

          {file && (
            <div className="mt-4 flex items-center justify-between p-3 bg-indigo-50 rounded-xl gap-2">
              <span className="text-sm font-medium text-gray-800 truncate max-w-xs">
                {file.name || "resume.pdf"}
              </span>
              <button
                onClick={handleAnalyze}
                disabled={uploading}
                className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-6 py-2 rounded-lg font-medium hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                {uploading ? "Analyzing..." : "Analyze"}
              </button>
            </div>
          )}

          {analysis && (
            <div className="mt-6">
              <div className="flex items-center gap-3 mb-2">
                <span className="font-semibold text-gray-800">
                  ATS Score: {analysis?.atsScore ?? 0}%
                </span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div
                  className="bg-gradient-to-r from-green-500 to-emerald-500 h-2 rounded-full transition-all"
                  style={{ width: `${analysis?.atsScore || 0}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Analysis Results */}
        {analysis && (
          <div className="bg-white/80 backdrop-blur-sm border border-white/20 shadow-xl rounded-2xl p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4 text-gray-800">Analysis Results</h2>
            <div className="space-y-5">
              <div>
                <h3 className="font-semibold text-green-600 mb-2">✓ Strengths</h3>
                <ul className="list-disc list-inside space-y-1 text-gray-600">
                  {(analysis?.strengths || []).length > 0 ? (
                    analysis.strengths.map((s, i) => <li key={i}>{s}</li>)
                  ) : (
                    <li className="text-gray-400">None reported</li>
                  )}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-red-600 mb-2">⚠ Areas to Improve</h3>
                <ul className="list-disc list-inside space-y-1 text-gray-600">
                  {(analysis?.weaknesses || []).length > 0 ? (
                    analysis.weaknesses.map((w, i) => <li key={i}>{w}</li>)
                  ) : (
                    <li className="text-gray-400">None reported</li>
                  )}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-amber-600 mb-2">💡 Suggestions</h3>
                <ul className="list-disc list-inside space-y-1 text-gray-600">
                  {(analysis?.suggestions || []).length > 0 ? (
                    analysis.suggestions.map((s, i) => <li key={i}>{s}</li>)
                  ) : (
                    <li className="text-gray-400">None reported</li>
                  )}
                </ul>
              </div>
              {(analysis?.keywords || []).length > 0 && (
                <div>
                  <h3 className="font-semibold text-indigo-600 mb-2">Keywords Found</h3>
                  <div className="flex flex-wrap gap-2">
                    {analysis.keywords.slice(0, 10).map((k, i) => (
                      <span
                        key={i}
                        className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded-full text-xs"
                      >
                        {k}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Previous Analyses */}
        <div className="bg-white/80 backdrop-blur-sm border border-white/20 shadow-xl rounded-2xl p-6">
          <h2 className="text-xl font-semibold mb-4 text-gray-800">Previous Analyses</h2>
          {loadingResumes ? (
            <p className="text-center py-4 text-gray-500">Loading...</p>
          ) : resumes.length > 0 ? (
            <div className="space-y-3">
              {resumes.map((r) => (
                <div
                  key={r._id}
                  className="flex items-center justify-between p-3 bg-gray-50 rounded-xl"
                >
                  <div>
                    <p className="font-medium text-gray-800">{r.fileName}</p>
                    <p className="text-xs text-gray-500">
                      ATS Score: {r?.analysis?.atsScore ?? "—"}%
                    </p>
                  </div>
                  <button
                    onClick={() => deleteResume(r._id)}
                    className="text-red-500 hover:text-red-700"
                  >
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6M14 11v6" />
                      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-center py-4 text-gray-500">No resumes analyzed yet</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Export ----------
export default function ResumeAnalyzer() {
  return (
    <ErrorBoundary>
      <ResumeAnalyzerInner />
    </ErrorBoundary>
  );
}
