import React, { useState, useCallback, useEffect } from "react";
import axios from "axios";
import { motion } from "framer-motion";
import {
  Upload, FileText, CheckCircle, XCircle, AlertCircle,
  TrendingUp, Trash2, LogIn,
} from "lucide-react";
import { useDropzone } from "react-dropzone";
import toast from "react-hot-toast";

/* ---------- Build API base ---------- */
const API_BASE = (() => {
  const env = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
  if (!env) return "/api";
  return env.endsWith("/api") ? env : `${env}/api`;
})();

/* ---------- Read token from anywhere possible ---------- */
const readStorage = () => {
  const result = {
    user: null,
    token: null,
    source: null,
    raw: {
      localStorageUser: null,
      localStorageKeys: [],
      sessionStorageKeys: [],
    },
  };

  try {
    // localStorage["user"]
    const raw = localStorage.getItem("user");
    result.raw.localStorageUser = raw ? raw.slice(0, 300) : null;

    if (raw) {
      // Case A: raw JWT
      if (raw.startsWith("eyJ") && raw.length > 20) {
        result.token = raw;
        result.source = 'localStorage["user"] (raw JWT)';
      } else {
        // Case B: JSON object
        try {
          const parsed = JSON.parse(raw);
          result.user = parsed;
          const t =
            parsed?.token ||
            parsed?.accessToken ||
            parsed?.jwt ||
            parsed?.data?.token ||
            parsed?.user?.token ||
            parsed?.auth?.token;
          if (typeof t === "string" && t.length > 10) {
            result.token = t;
            result.source = 'localStorage["user"].token';
          }
        } catch {
          /* malformed JSON — leave token null */
        }
      }
    }

    // Fallback keys
    if (!result.token) {
      for (const key of ["token", "auth", "accessToken"]) {
        const v = localStorage.getItem(key);
        if (v && v.length > 10) {
          if (v.startsWith("eyJ")) {
            result.token = v;
            result.source = `localStorage["${key}"] (raw JWT)`;
            break;
          }
          try {
            const p = JSON.parse(v);
            const t = p?.token || p?.accessToken;
            if (typeof t === "string" && t.length > 10) {
              result.token = t;
              result.source = `localStorage["${key}"].token`;
              break;
            }
          } catch {
            /* skip */
          }
        }
      }
    }

    result.raw.localStorageKeys = Object.keys(localStorage);
    result.raw.sessionStorageKeys = Object.keys(sessionStorage);
  } catch (e) {
    result.raw.error = e.message;
  }

  return result;
};

/* ---------- Error Boundary ---------- */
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
        <div style={{ padding: "80px 20px", fontFamily: "sans-serif", maxWidth: 700, margin: "0 auto" }}>
          <h2 style={{ color: "#dc2626", marginBottom: 12 }}>Resume Analyzer failed to load</h2>
          <p>{this.state.error?.message || "Unknown error"}</p>
          <button onClick={() => window.location.reload()} style={{ marginTop: 16, padding: "8px 16px", background: "#4f46e5", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer" }}>
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ---------- ATS Gauge ---------- */
function AtsGauge({ score = 0 }) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  const r = 42;
  const circ = 2 * Math.PI * r;
  const dash = (s / 100) * circ;
  const color = s >= 80 ? "#10b981" : s >= 60 ? "#f59e0b" : "#ef4444";
  return (
    <div className="relative w-32 h-32 shrink-0">
      <svg viewBox="0 0 100 100" className="w-full h-full" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="50" cy="50" r={r} stroke="#e5e7eb" strokeWidth="8" fill="none" />
        <circle cx="50" cy="50" r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`} style={{ transition: "stroke-dasharray 1s ease-out" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold" style={{ color }}>{s}</span>
        <span className="text-xs text-gray-500 font-medium">ATS Score</span>
      </div>
    </div>
  );
}

function ResultSection({ Icon, title, items, palette }) {
  const palettes = {
    green: { bg: "bg-green-50", border: "border-green-200", text: "text-green-600" },
    red: { bg: "bg-red-50", border: "border-red-200", text: "text-red-600" },
    amber: { bg: "bg-amber-50", border: "border-amber-200", text: "text-amber-600" },
  };
  const p = palettes[palette] || palettes.green;
  return (
    <div className={`rounded-xl border ${p.border} ${p.bg} p-4`}>
      <div className={`flex items-center gap-2 mb-2 ${p.text} font-semibold text-sm`}>
        <Icon className="w-4 h-4" />
        <span>{title}</span>
        <span className="ml-auto text-xs bg-white px-2 py-0.5 rounded-full font-medium">{items?.length || 0}</span>
      </div>
      <ul className="space-y-1.5 text-sm text-gray-700">
        {(items || []).length > 0 ? (
          items.map((s, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className={`${p.text} mt-0.5`}>•</span>
              <span>{s}</span>
            </li>
          ))
        ) : (
          <li className="text-gray-400 italic">None reported</li>
        )}
      </ul>
    </div>
  );
}

function ResumeAnalyzerInner() {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [storage, setStorage] = useState(readStorage());
  const [showDebug, setShowDebug] = useState(true);

  useEffect(() => {
    const refresh = () => setStorage(readStorage());
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const token = storage.token;

  const onDrop = useCallback((acceptedFiles) => {
    const f = acceptedFiles?.[0];
    if (f) {
      setFile(f);
      setAnalysis(null);
    } else {
      toast.error("Please upload a PDF or TXT file");
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"], "text/plain": [".txt"] },
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024,
  });

  const handleUpload = async () => {
    if (!file) {
      toast.error("Please select a file first");
      return;
    }
    const fresh = readStorage();
    if (!fresh.token) {
      toast.error("No token found. See the debug panel at the top.", { duration: 10000 });
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append("resume", file);

    try {
      const response = await axios.post(`${API_BASE}/resume/upload`, formData, {
        headers: { Authorization: `Bearer ${fresh.token}` },
        timeout: 90000,
      });
      setAnalysis(response.data.resume.analysis);
      toast.success("Resume analyzed successfully!");
      fetchResumes(fresh.token);
    } catch (error) {
      const status = error.response?.status;
      const body = error.response?.data;
      let detail;
      if (!error.response) {
        detail = error.code === "ECONNABORTED" ? "Timeout — retry in 60s" : `Network error: ${error.code || error.message}`;
      } else if (status === 401) {
        detail = "Session rejected by server — log out and log back in";
      } else {
        const bodyMsg = typeof body === "string" ? body.replace(/<[^>]*>/g, " ").trim().slice(0, 120) : body?.message || body?.error || "Server error";
        detail = `${status} — ${bodyMsg}`;
      }
      toast.error(`Upload failed: ${detail}`, { duration: 20000 });
    } finally {
      setUploading(false);
    }
  };

  const fetchResumes = async (explicitToken = null) => {
    const t = explicitToken || readStorage().token;
    if (!t) return;
    setLoadingResumes(true);
    try {
      const response = await axios.get(`${API_BASE}/resume`, {
        headers: { Authorization: `Bearer ${t}` },
        timeout: 60000,
      });
      setResumes(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Fetch resumes error:", error.message);
    } finally {
      setLoadingResumes(false);
    }
  };

  const deleteResume = async (id) => {
    const t = readStorage().token;
    if (!t) return;
    try {
      await axios.delete(`${API_BASE}/resume/${id}`, {
        headers: { Authorization: `Bearer ${t}` },
        timeout: 60000,
      });
      toast.success("Resume deleted");
      fetchResumes();
    } catch {
      toast.error("Failed to delete");
    }
  };

  useEffect(() => {
    if (token) fetchResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const forceReLogin = () => {
    localStorage.removeItem("user");
    sessionStorage.clear();
    window.location.href = "/login";
  };

  const ats = Number(analysis?.atsScore) || 0;

  return (
    <div className="pt-20 pb-12 px-4 min-h-screen">
      <div className="max-w-6xl mx-auto">
        {/* ============ DEBUG / SESSION PANEL ============ */}
        <div className={`mb-6 rounded-xl p-4 border-2 ${token ? "bg-green-50 border-green-300" : "bg-red-50 border-red-300"}`}>
          {token ? (
            <div>
              <div className="flex items-center gap-2 text-green-800 font-semibold">
                <CheckCircle className="w-5 h-5" />
                <span>Logged in — token found ({token.length} chars)</span>
                <span className="text-xs bg-green-200 px-2 py-0.5 rounded-full">source: {storage.source}</span>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 text-red-800 font-semibold mb-2">
                <XCircle className="w-5 h-5" />
                <span>No token found in browser storage</span>
              </div>
              <p className="text-sm text-red-700 mb-2">
                This means login is not saving a token to <code>localStorage.user</code>. Look at the debug info below — it shows exactly what's in your browser.
              </p>
              <button onClick={forceReLogin} className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-lg font-medium">
                <LogIn className="w-4 h-4" />
                Clear session & log in again
              </button>
            </div>
          )}

          {/* ---- DEBUG INFO (always visible) ---- */}
          <button
            onClick={() => setShowDebug(!showDebug)}
            className="mt-3 text-xs underline text-gray-600 hover:text-gray-900"
          >
            {showDebug ? "Hide" : "Show"} localStorage debug info
          </button>

          {showDebug && (
            <div className="mt-3 bg-white border border-gray-300 rounded-lg p-3 text-xs font-mono">
              <div className="mb-2">
                <strong>localStorage keys:</strong>{" "}
                <span className="text-indigo-600">
                  {storage.raw.localStorageKeys.length === 0
                    ? "(empty)"
                    : storage.raw.localStorageKeys.join(", ")}
                </span>
              </div>
              <div className="mb-2">
                <strong>sessionStorage keys:</strong>{" "}
                <span className="text-indigo-600">
                  {storage.raw.sessionStorageKeys.length === 0
                    ? "(empty)"
                    : storage.raw.sessionStorageKeys.join(", ")}
                </span>
              </div>
              <div className="mb-2">
                <strong>localStorage["user"] raw value:</strong>
                <div className="mt-1 bg-gray-100 rounded p-2 break-all whitespace-pre-wrap max-h-40 overflow-auto">
                  {storage.raw.localStorageUser || "(null — key does not exist)"}
                </div>
              </div>
              <div>
                <strong>Extracted token:</strong>{" "}
                {token ? (
                  <span className="text-green-600">{token.slice(0, 40)}... ({token.length} chars)</span>
                ) : (
                  <span className="text-red-600">NONE</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Header */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-lg mb-4">
            <TrendingUp className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold">
            AI Resume <span className="bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">Analyzer</span>
          </h1>
          <p className="text-gray-500 mt-2 max-w-md mx-auto">
            Get instant AI-powered feedback to optimize your resume for applicant tracking systems
          </p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <Upload className="w-5 h-5 text-indigo-600" />
              <h2 className="text-lg font-semibold">Upload Resume</h2>
            </div>
            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                !token ? "opacity-50 border-gray-200" :
                isDragActive ? "border-indigo-500 bg-indigo-50" : "border-gray-300 hover:border-indigo-400 hover:bg-indigo-50/50"
              }`}
              style={!token ? { pointerEvents: "none" } : {}}
            >
              <input {...getInputProps()} disabled={!token} />
              <Upload className={`w-12 h-12 mx-auto mb-3 ${isDragActive ? "text-indigo-500" : "text-gray-400"}`} />
              {isDragActive ? (
                <p className="font-medium text-indigo-600">Drop it here!</p>
              ) : !token ? (
                <p className="text-gray-500 font-medium">Log in to upload a resume</p>
              ) : (
                <>
                  <p className="text-gray-700 font-medium">Drag &amp; drop your resume</p>
                  <p className="text-sm text-gray-400 mt-1">or click to browse · PDF or TXT · Max 5MB</p>
                </>
              )}
            </div>

            {file && token && (
              <>
                <div className="mt-4 p-3 bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{file.name}</p>
                      <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB</p>
                    </div>
                  </div>
                  <button onClick={(e) => { e.stopPropagation(); setFile(null); }} className="text-gray-400 hover:text-red-500 p-1 shrink-0">
                    <XCircle className="w-5 h-5" />
                  </button>
                </div>
                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="mt-4 w-full bg-gradient-to-r from-indigo-600 to-purple-600 text-white py-2.5 rounded-xl font-medium hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {uploading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Analyzing with AI...
                    </>
                  ) : (
                    <>Analyze Resume</>
                  )}
                </button>
              </>
            )}

            {analysis && (
              <div className="mt-6">
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="text-gray-600">Overall ATS Score</span>
                  <span className="font-bold text-indigo-600">{ats}%</span>
                </div>
                <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full transition-all duration-700" style={{ width: `${ats}%` }} />
                </div>
              </div>
            )}
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <CheckCircle className="w-5 h-5 text-purple-600" />
              <h2 className="text-lg font-semibold">Analysis Results</h2>
            </div>
            {analysis ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4 p-4 bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl">
                  <AtsGauge score={ats} />
                  <div>
                    <p className="text-sm font-medium text-gray-800">Overall rating: {analysis.overallRating || 0} / 5</p>
                    <p className="text-xs text-gray-500 mt-1">Based on ATS best practices</p>
                  </div>
                </div>
                <ResultSection Icon={CheckCircle} title="Strengths" items={analysis.strengths} palette="green" />
                <ResultSection Icon={XCircle} title="Areas to Improve" items={analysis.weaknesses} palette="red" />
                <ResultSection Icon={AlertCircle} title="AI Suggestions" items={analysis.suggestions} palette="amber" />
                {analysis.keywords?.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2 text-indigo-600 font-semibold text-sm">
                      <FileText className="w-4 h-4" /> Detected Keywords
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.keywords.slice(0, 12).map((k, i) => (
                        <span key={i} className="px-2.5 py-1 bg-gradient-to-r from-indigo-100 to-purple-100 text-indigo-700 rounded-full text-xs font-medium">{k}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="w-16 h-16 rounded-full bg-indigo-50 flex items-center justify-center mb-3">
                  <FileText className="w-8 h-8 text-indigo-400" />
                </div>
                <p className="text-gray-500 font-medium">No analysis yet</p>
                <p className="text-sm text-gray-400 mt-1 max-w-xs">Upload a resume to see AI-powered insights</p>
              </div>
            )}
          </motion.div>
        </div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-8 glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-gray-500" />
              <h2 className="text-lg font-semibold">Previous Analyses</h2>
            </div>
            {resumes.length > 0 && (
              <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-1 rounded-full font-medium">{resumes.length} total</span>
            )}
          </div>
          {loadingResumes ? (
            <p className="text-center py-6 text-gray-500">Loading...</p>
          ) : resumes.length > 0 ? (
            <div className="space-y-3">
              {resumes.map((res) => (
                <div key={res._id} className="group flex items-center justify-between p-3 bg-gray-50 hover:bg-indigo-50 border border-gray-200 hover:border-indigo-200 rounded-xl transition-all">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-indigo-500" />
                    </div>
                    <div>
                      <p className="font-medium text-gray-800 text-sm">{res.fileName}</p>
                      <span className="text-xs text-gray-500">
                        ATS: <span className="font-semibold text-indigo-600">{res.analysis?.atsScore ?? "—"}%</span>
                      </span>
                    </div>
                  </div>
                  <button onClick={() => deleteResume(res._id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-all">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8">
              <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-2">
                <FileText className="w-6 h-6 text-gray-400" />
              </div>
              <p className="text-gray-500 text-sm">No resumes analyzed yet</p>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}

export default function ResumeAnalyzer() {
  return (
    <ErrorBoundary>
      <ResumeAnalyzerInner />
    </ErrorBoundary>
  );
}
