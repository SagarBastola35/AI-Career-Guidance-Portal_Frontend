import React, { useState, useCallback, useEffect, useRef } from "react";
import axios from "axios";
import { motion } from "framer-motion";
import {
  Upload, FileText, CheckCircle, XCircle, AlertCircle,
  TrendingUp, Trash2,
} from "lucide-react";
import { useDropzone } from "react-dropzone";
import toast from "react-hot-toast";

const _env = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_BASE = _env
  ? (_env.endsWith("/api") ? _env : `${_env}/api`)
  : "/api";

const getToken = () => {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const u = JSON.parse(raw);
    return u?.token || u?.accessToken || u?.jwt || null;
  } catch {
    return null;
  }
};

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error("ResumeAnalyzer crashed:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="pt-20 pb-12 px-4 min-h-screen">
          <div className="container mx-auto max-w-2xl">
            <div className="bg-red-50 border border-red-300 rounded-xl p-6 text-red-800">
              <h2 className="text-xl font-bold mb-2">Resume Analyzer failed to load</h2>
              <p className="text-sm mb-2">{this.state.error?.message || "Unknown error"}</p>
              <button
                onClick={() => window.location.reload()}
                className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg"
              >
                Reload page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ResumeAnalyzerInner = () => {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const inputRef = useRef(null);

  // Refresh token state on mount + focus + tab visibility + storage changes
  useEffect(() => {
    const update = () => {
      const t = getToken();
      setHasToken(!!t);
      console.log("Token check →", t ? `present (${t.length} chars)` : "MISSING");
    };
    update();
    window.addEventListener("focus", update);
    window.addEventListener("storage", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("storage", update);
      document.removeEventListener("visibilitychange", update);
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

  const onDrop = useCallback((acceptedFiles, rejectedFiles) => {
    const uploadedFile = acceptedFiles?.[0];
    if (uploadedFile && isAcceptable(uploadedFile)) {
      setFile(uploadedFile);
      setAnalysis(null);
      console.log("File selected:", uploadedFile.name, uploadedFile.size, "bytes");
    } else if (rejectedFiles?.length) {
      toast.error("Only PDF or TXT files are allowed (max 5MB)");
    } else {
      toast.error("Please upload a PDF or TXT file");
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "application/pdf": [".pdf"],
      "application/octet-stream": [".pdf"],
      "text/plain": [".txt"],
    },
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024,
    useFsAccessApi: false,
  });

  // The click handler — this is what runs when Analyze is tapped
  const handleAnalyzeClick = async () => {
    console.log("=== ANALYZE CLICKED ===");
    console.log("file:", file?.name, "| uploading:", uploading, "| hasToken:", hasToken);

    // 1. Re-check token at click time (not from stale state)
    const token = getToken();
    if (!token) {
      console.warn("No token at click time — redirecting to login");
      setHasToken(false);
      toast.error(
        "Not logged in. Please log in again.",
        { duration: 5000 }
      );
      // Don't auto-redirect — give user time to read the toast
      return;
    }
    setHasToken(true);

    // 2. Check file
    if (!file) {
      toast.error("Please select a file first");
      return;
    }

    // 3. Do the upload
    setUploading(true);
    const fullUrl = `${API_BASE}/resume/upload`;
    console.log("POST →", fullUrl);
    console.log("Token length:", token.length);

    try {
      const formData = new FormData();
      formData.append("resume", file, file.name || "resume.pdf");

      const response = await axios.post(fullUrl, formData, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 90000,
      });

      console.log("=== SUCCESS ===", response.status);
      setAnalysis(response.data.resume.analysis);
      toast.success("Resume analyzed successfully!");
      fetchResumes();
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      console.error("=== FAILED ===", error.response?.status, error.response?.data);
      const status = error.response?.status;
      const body = error.response?.data;
      let detail;
      if (!error.response) {
        detail =
          error.code === "ECONNABORTED"
            ? "TIMEOUT (Render cold start — retry in 60s)"
            : `NO RESPONSE — ${error.code || error.message}`;
      } else {
        const bodyMsg =
          typeof body === "string"
            ? body.slice(0, 120)
            : body?.message || body?.error || JSON.stringify(body).slice(0, 120);
        detail = `${status} — ${bodyMsg}`;
      }
      toast.error(`Upload failed: ${detail}`, { duration: 20000 });
      if (status === 401) setHasToken(false);
    } finally {
      setUploading(false);
    }
  };

  const fetchResumes = async () => {
    const token = getToken();
    if (!token) return;
    setLoadingResumes(true);
    try {
      const response = await axios.get(`${API_BASE}/resume`, {
        headers: { Authorization: `Bearer ${token}` },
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

  useEffect(() => {
    fetchResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="pt-20 pb-12 px-4 min-h-screen">
      <div className="container mx-auto max-w-6xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-8"
        >
          <h1 className="text-3xl md:text-4xl font-bold">
            AI Resume <span className="gradient-text">Analyzer</span>
          </h1>
          <p className="text-gray-500 mt-2">
            Get AI-powered insights to optimize your resume for ATS
          </p>
          {!hasToken && (
            <div className="mt-4 inline-block bg-amber-50 border border-amber-300 text-amber-800 px-4 py-2 rounded-lg text-sm">
              ⚠️ Not authenticated —{" "}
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
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="glass-card p-6"
          >
            <h2 className="text-xl font-semibold mb-4">Upload Resume</h2>
            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                isDragActive
                  ? "border-indigo-500 bg-indigo-50"
                  : "border-gray-300 hover:border-indigo-400"
              }`}
            >
              <input {...getInputProps()} />
              <Upload className="w-12 h-12 text-gray-400 mx-auto mb-3" />
              {isDragActive ? (
                <p>Drop your resume here...</p>
              ) : (
                <div>
                  <p className="text-gray-600">Drag &amp; drop or tap to choose a file</p>
                  <p className="text-sm text-gray-400 mt-1">PDF or TXT (Max 5MB)</p>
                </div>
              )}
            </div>

            <div className="mt-3 text-center md:hidden">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="text-sm text-indigo-600 underline"
              >
                Having trouble? Tap here to choose a file
              </button>
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && isAcceptable(f)) {
                    setFile(f);
                    setAnalysis(null);
                    console.log("File selected (mobile input):", f.name);
                  } else if (f) {
                    toast.error("Please upload a PDF or TXT file");
                  }
                }}
              />
            </div>

            {file && (
              <div className="mt-4 p-3 bg-indigo-50 rounded-xl flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                  <span className="text-sm font-medium truncate">
                    {file.name || "resume.pdf"}
                  </span>
                </div>
                <button
                  onClick={handleAnalyzeClick}
                  disabled={uploading}
                  type="button"
                  className="btn-primary py-2! px-4! text-sm cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploading ? "Analyzing..." : "Analyze"}
                </button>
              </div>
            )}

            {!file && (
              <p className="mt-4 text-xs text-gray-500 text-center">
                Choose a PDF above to enable the Analyze button
              </p>
            )}

            {analysis && (
              <div className="mt-6">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-5 h-5 text-green-600" />
                  <span className="font-semibold">ATS Score: {analysis.atsScore}%</span>
                  <div className="flex-1 bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-linear-to-r from-green-500 to-emerald-500 rounded-full h-2 transition-all"
                      style={{ width: `${analysis.atsScore || 0}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="glass-card p-6"
          >
            <h2 className="text-xl font-semibold mb-4">Analysis Results</h2>
            {analysis ? (
              <div className="space-y-4">
                <div>
                  <h3 className="font-semibold text-green-600 flex items-center gap-2 mb-2">
                    <CheckCircle className="w-4 h-4" /> Strengths
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {(analysis.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-red-600 flex items-center gap-2 mb-2">
                    <XCircle className="w-4 h-4" /> Areas to Improve
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {(analysis.weaknesses || []).map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-amber-600 flex items-center gap-2 mb-2">
                    <AlertCircle className="w-4 h-4" /> Suggestions
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {(analysis.suggestions || []).map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-indigo-600 mb-2">Keywords Found</h3>
                  <div className="flex flex-wrap gap-2">
                    {(analysis.keywords || []).slice(0, 8).map((k, i) => (
                      <span key={i} className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded-full text-xs">
                        {k}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-gray-500 text-center py-8">
                Upload a resume to see AI analysis
              </p>
            )}
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-8 glass-card p-6"
        >
          <h2 className="text-xl font-semibold mb-4">Previous Analyses</h2>
          {loadingResumes ? (
            <div className="text-center py-4">Loading...</div>
          ) : resumes.length > 0 ? (
            <div className="space-y-3">
              {resumes.map((res) => (
                <div key={res._id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                  <div className="flex items-center gap-3">
                    <FileText className="w-5 h-5 text-gray-500" />
                    <div>
                      <p className="font-medium">{res.fileName}</p>
                      <p className="text-xs text-gray-500">
                        ATS Score: {res.analysis?.atsScore ?? "—"}%
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => deleteResume(res._id)}
                    className="text-red-500 hover:text-red-700"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-center py-4">
              No resumes analyzed yet
            </p>
          )}
        </motion.div>
      </div>
    </div>
  );
};

const ResumeAnalyzer = () => (
  <ErrorBoundary>
    <ResumeAnalyzerInner />
  </ErrorBoundary>
);

export default ResumeAnalyzer;
