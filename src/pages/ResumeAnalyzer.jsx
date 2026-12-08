import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload, FileText, CheckCircle, XCircle, AlertCircle,
  TrendingUp, Trash2, LogIn, Sparkles, RefreshCw, Wifi,
} from "lucide-react";
import { useDropzone } from "react-dropzone";
import toast from "react-hot-toast";

/* ---------- Storage helpers ---------- */
const readToken = () => {
  try {
    const raw = localStorage.getItem("token");
    if (raw && raw.startsWith("eyJ") && raw.length > 20) return raw;
    const userRaw = localStorage.getItem("user");
    if (userRaw) {
      if (userRaw.startsWith("eyJ")) return userRaw;
      const u = JSON.parse(userRaw);
      const t = u?.token || u?.accessToken || u?.jwt;
      if (typeof t === "string" && t.length > 10) return t;
    }
  } catch { /* ignore */ }
  return null;
};

const readUserName = () => {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    return JSON.parse(raw)?.name || null;
  } catch { return null; }
};

const API_BASE = (() => {
  const env = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
  if (!env) return "/api";
  return env.endsWith("/api") ? env : `${env}/api`;
})();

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
        <div className="min-h-screen flex items-center justify-center px-4">
          <div className="max-w-md w-full bg-white border border-red-200 rounded-2xl p-6 text-center shadow-lg">
            <XCircle className="w-12 h-12 text-red-500 mx-auto mb-3" />
            <h2 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h2>
            <p className="text-sm text-gray-600 mb-4">{this.state.error?.message || "Unknown error"}</p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-lg font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" /> Reload page
            </button>
          </div>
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
      <svg viewBox="0 0 100 100" className="w-full h-full" style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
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

/* ---------- Result section ---------- */
const PALETTES = {
  green: { bg: "bg-green-50", border: "border-green-200", text: "text-green-600" },
  red: { bg: "bg-red-50", border: "border-red-200", text: "text-red-600" },
  amber: { bg: "bg-amber-50", border: "border-amber-200", text: "text-amber-600" },
};

function ResultSection({ Icon, title, items = [], palette }) {
  const p = PALETTES[palette] || PALETTES.green;
  const empty = !items || items.length === 0;
  return (
    <div className={`rounded-xl border ${p.border} ${p.bg} p-4`}>
      <div className={`flex items-center gap-2 mb-2 ${p.text} font-semibold text-sm`}>
        <Icon className="w-4 h-4" />
        <span>{title}</span>
        <span className="ml-auto text-xs bg-white px-2 py-0.5 rounded-full font-medium">{items?.length || 0}</span>
      </div>
      <ul className="space-y-1.5 text-sm text-gray-700">
        {!empty ? items.map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className={`${p.text} mt-0.5`}>•</span>
            <span>{s}</span>
          </li>
        )) : <li className="text-gray-400 italic">None reported</li>}
      </ul>
    </div>
  );
}

function ResumeSkeleton() {
  return (
    <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl animate-pulse">
      <div className="w-10 h-10 rounded-lg bg-gray-200 shrink-0" />
      <div className="flex-1">
        <div className="h-3 w-40 bg-gray-200 rounded mb-2" />
        <div className="h-2 w-24 bg-gray-200 rounded" />
      </div>
    </div>
  );
}

/* ---------- Sleep helper ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Main page ---------- */
function ResumeAnalyzerInner() {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | uploading | processing
  const [uploadPct, setUploadPct] = useState(0);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [token, setToken] = useState(null);
  const [userName, setUserName] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    const refresh = () => {
      setToken(readToken());
      setUserName(readUserName());
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const fetchResumes = useCallback(async (explicitToken = null) => {
    const t = explicitToken || readToken();
    if (!t) return;
    setLoadingResumes(true);
    try {
      const { data } = await axios.get(`${API_BASE}/resume`, {
        headers: { Authorization: `Bearer ${t}` },
        timeout: 30000,
      });
      setResumes(Array.isArray(data) ? data : []);
    } catch (e) {
      if (import.meta.env.DEV) console.warn("fetchResumes:", e.message);
    } finally {
      setLoadingResumes(false);
    }
  }, []);

  useEffect(() => {
    if (token) fetchResumes();
  }, [token, fetchResumes]);

  /* -------- Upload with retry on network error -------- */
  const uploadWithRetry = useCallback(async (formData, token, attempt = 1) => {
    const maxAttempts = 2;
    try {
      // Reset progress for each attempt
      setUploadPct(0);
      setPhase("uploading");

      const controller = new AbortController();
      abortRef.current = controller;

      const { data } = await axios.post(
        `${API_BASE}/resume/upload`,
        formData,
        {
          headers: { Authorization: `Bearer ${token}` },
          // 180s total — covers Render cold start (~60s) + PDF parse + AI (~60s)
          timeout: 180000,
          signal: controller.signal,
          onUploadProgress: (e) => {
            if (e.total) {
              const pct = Math.round((e.loaded / e.total) * 100);
              setUploadPct(pct);
              // When upload hits 100%, switch to "processing" state
              if (pct >= 100) setPhase("processing");
            }
          },
        }
      );

      return data;
    } catch (error) {
      const isNetworkError =
        !error.response &&
        error.code !== "ERR_CANCELED" &&
        error.code !== "ECONNABORTED"; // timeout — don't retry, it's just slow

      const isTimeout = error.code === "ECONNABORTED";

      // Retry once on transient network failure (mobile NAT drop, WiFi→cellular handoff, etc.)
      if (isNetworkError && attempt < maxAttempts) {
        console.warn(`[Upload] Network error (attempt ${attempt}), retrying in 2s...`);
        toast.loading(`Connection dropped — retrying (${attempt}/${maxAttempts})...`, {
          id: "retry",
        });
        await sleep(2000);
        toast.dismiss("retry");
        return uploadWithRetry(formData, token, attempt + 1);
      }

      if (isTimeout) {
        throw Object.assign(new Error("TIMEOUT"), { isTimeout: true });
      }
      throw error;
    } finally {
      if (attempt === maxAttempts || !isNetworkError) {
        abortRef.current = null;
      }
    }
  }, []);

  const handleUpload = useCallback(async () => {
    if (!file) return toast.error("Please select a file first");

    const freshToken = readToken();
    if (!freshToken) {
      return toast.error("No session found. Please log in again.", { duration: 8000 });
    }

    // Validate file on client to avoid sending something backend rejects
    if (file.size > 5 * 1024 * 1024) {
      return toast.error(
        `File is ${(file.size / 1024 / 1024).toFixed(1)}MB — max 5MB. Please compress or use a smaller PDF.`
      );
    }

    setUploading(true);
    setPhase("uploading");
    setUploadPct(0);

    const formData = new FormData();
    formData.append("resume", file, file.name || "resume.pdf");

    try {
      const data = await uploadWithRetry(formData, freshToken);
      setAnalysis(data?.resume?.analysis || null);
      toast.success("Resume analyzed successfully!");
      setFile(null);
      setPhase("idle");
      setUploadPct(0);
      fetchResumes(freshToken);
    } catch (error) {
      setPhase("idle");
      setUploadPct(0);

      let message;
      if (error.isTimeout) {
        message = "Request timed out (180s). The server may be busy — please retry.";
      } else if (!error.response) {
        const code = error.code || "ERR_NETWORK";
        if (code === "ERR_NETWORK") {
          message = "Connection dropped twice. Check signal and retry.";
        } else if (code === "ERR_CANCELED") {
          message = "Upload cancelled.";
        } else {
          message = `Network error (${code}). Retry in a moment.`;
        }
      } else {
        const status = error.response.status;
        const body = error.response.data;
        const bodyMsg =
          typeof body === "string"
            ? body.replace(/<[^>]*>/g, " ").trim().slice(0, 120)
            : body?.message || body?.error || "Server error";
        message = `${status} — ${bodyMsg}`;
      }
      toast.error(`Upload failed: ${message}`, { duration: 20000 });
    } finally {
      setUploading(false);
    }
  }, [file, uploadWithRetry, fetchResumes]);

  const cancelUpload = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setUploading(false);
    setPhase("idle");
    setUploadPct(0);
    toast.dismiss("retry");
    toast("Upload cancelled", { icon: "🚫" });
  }, []);

  const deleteResume = useCallback(
    async (id) => {
      const t = readToken();
      if (!t) return;
      try {
        await axios.delete(`${API_BASE}/resume/${id}`, {
          headers: { Authorization: `Bearer ${t}` },
          timeout: 30000,
        });
        toast.success("Resume deleted");
        fetchResumes();
      } catch {
        toast.error("Failed to delete");
      }
    },
    [fetchResumes]
  );

  const forceReLogin = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    sessionStorage.clear();
    window.location.href = "/login";
  }, []);

  const onDrop = useCallback((acceptedFiles) => {
    const f = acceptedFiles?.[0];
    if (f) {
      setFile(f);
      setAnalysis(null);
    }
  }, []);

  const onDropRejected = useCallback((rejections) => {
    const err = rejections?.[0]?.errors?.[0];
    if (err?.code === "file-too-large") {
      const sizeMb = rejections[0].file.size / 1024 / 1024;
      toast.error(`File is ${sizeMb.toFixed(1)}MB — max 5MB.`);
    } else if (err?.code === "file-invalid-type") {
      toast.error("Only PDF or TXT files allowed.");
    } else {
      toast.error("That file can't be uploaded.");
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: { "application/pdf": [".pdf"], "text/plain": [".txt"] },
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024,
    disabled: !token || uploading,
  });

  const ats = useMemo(() => Number(analysis?.atsScore) || 0, [analysis]);

  /* Label for the current phase */
  const phaseLabel = useMemo(() => {
    if (phase === "uploading") return `Uploading… ${uploadPct}%`;
    if (phase === "processing") return "AI is analyzing — this can take 30–60s on mobile. Please wait…";
    return null;
  }, [phase, uploadPct]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50/40 via-white to-purple-50/40 pt-20 pb-12 px-4">
      <div className="max-w-6xl mx-auto">
        {!token && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4"
          >
            <div className="flex items-start gap-3">
              <XCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold text-red-800 text-sm">Session expired</p>
                <p className="text-red-700 text-sm mt-0.5">You need to be logged in to analyze a resume.</p>
              </div>
              <button
                onClick={forceReLogin}
                className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shrink-0"
              >
                <LogIn className="w-4 h-4" /> Log in
              </button>
            </div>
          </motion.div>
        )}

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-lg shadow-indigo-200 mb-4">
            <Sparkles className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-gray-900">
            AI Resume{" "}
            <span className="bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">
              Analyzer
            </span>
          </h1>
          <p className="text-gray-500 mt-2 max-w-md mx-auto">
            {userName
              ? `Welcome back, ${userName} — get instant AI feedback on your resume`
              : "Get instant AI-powered feedback to optimize your resume for applicant tracking systems"}
          </p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Upload card */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="glass-card rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <Upload className="w-5 h-5 text-indigo-600" />
              <h2 className="text-lg font-semibold">Upload Resume</h2>
            </div>

            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-all ${
                !token ? "opacity-50 border-gray-200 cursor-not-allowed" :
                uploading ? "border-gray-200 cursor-wait" :
                isDragActive ? "border-indigo-500 bg-indigo-50 cursor-copy" :
                "border-gray-300 hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer"
              }`}
            >
              <input {...getInputProps()} />
              <Upload className={`w-12 h-12 mx-auto mb-3 transition-colors ${isDragActive ? "text-indigo-500" : token ? "text-gray-400" : "text-gray-300"}`} />
              {!token ? (
                <p className="text-gray-500 font-medium">Log in to upload a resume</p>
              ) : isDragActive ? (
                <p className="font-medium text-indigo-600">Drop it here!</p>
              ) : (
                <>
                  <p className="text-gray-700 font-medium">Drag &amp; drop your resume</p>
                  <p className="text-sm text-gray-400 mt-1">or click to browse · PDF or TXT · Max 5MB</p>
                </>
              )}
            </div>

            <AnimatePresence>
              {file && token && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <div className="mt-4 p-3 bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate text-gray-900">{file.name}</p>
                        <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB</p>
                      </div>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); setFile(null); }}
                      disabled={uploading}
                      aria-label="Remove file"
                      className="text-gray-400 hover:text-red-500 p-1 shrink-0 transition-colors disabled:opacity-40"
                    >
                      <XCircle className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Upload + Progress */}
                  {!uploading ? (
                    <button
                      onClick={handleUpload}
                      className="mt-4 w-full bg-gradient-to-r from-indigo-600 to-purple-600 text-white py-2.5 rounded-xl font-medium hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" /> Analyze Resume
                    </button>
                  ) : (
                    <div className="mt-4 space-y-2">
                      {/* Progress bar */}
                      <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                        <motion.div
                          className={`h-full rounded-full ${phase === "processing" ? "bg-gradient-to-r from-amber-400 to-orange-500 animate-pulse" : "bg-gradient-to-r from-indigo-500 to-purple-600"}`}
                          animate={{ width: phase === "processing" ? "100%" : `${uploadPct}%` }}
                          transition={{ duration: 0.3 }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-gray-600 flex items-center gap-1.5">
                          {phase === "uploading" ? (
                            <>
                              <div className="w-3 h-3 border-2 border-indigo-300 border-t-indigo-600 rounded-full animate-spin" />
                              Uploading… {uploadPct}%
                            </>
                          ) : (
                            <>
                              <Wifi className="w-3.5 h-3.5 text-amber-500" />
                              AI is analyzing — please wait
                            </>
                          )}
                        </span>
                        <button onClick={cancelUpload} className="text-red-500 hover:text-red-700 font-medium">
                          Cancel
                        </button>
                      </div>
                      {phase === "processing" && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                          ⏳ Mobile networks may take 30–60s. Don't close the app.
                        </p>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {analysis && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-6">
                <div className="flex items-center justify-between text-sm mb-2">
                  <span className="text-gray-600">Overall ATS Score</span>
                  <span className="font-bold text-indigo-600">{ats}%</span>
                </div>
                <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${ats}%` }}
                    transition={{ duration: 0.8, ease: "easeOut" }}
                    className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full"
                  />
                </div>
              </motion.div>
            )}
          </motion.div>

          {/* Results card */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card rounded-2xl p-6">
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

        {/* Previous analyses */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="mt-8 glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-gray-500" />
              <h2 className="text-lg font-semibold">Previous Analyses</h2>
            </div>
            {resumes.length > 0 && (
              <span className="text-xs bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-full font-medium">{resumes.length} total</span>
            )}
          </div>
          {loadingResumes ? (
            <div className="space-y-3"><ResumeSkeleton /><ResumeSkeleton /><ResumeSkeleton /></div>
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
                  <button onClick={() => deleteResume(res._id)} aria-label="Delete" className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors">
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
