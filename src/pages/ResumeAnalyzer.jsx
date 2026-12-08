import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import toast from "react-hot-toast";

const _env = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_BASE = _env
  ? (_env.endsWith("/api") ? _env : `${_env}/api`)
  : "/api";

// ---------- Token extraction: tries every possible source ----------
const getToken = () => {
  const found = { source: null, value: null, debug: {} };
  try {
    // 1. Try all likely localStorage keys
    const keys = ["user", "auth", "token", "currentUser", "authUser"];
    for (const k of keys) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      found.debug[k] = raw.slice(0, 120);
      // Bare JWT?
      if (raw.startsWith("eyJ") && raw.length > 20) {
        found.source = `localStorage["${k}"] (raw)`;
        found.value = raw;
        return found;
      }
      // JSON object?
      try {
        const parsed = JSON.parse(raw);
        const t =
          parsed?.token ||
          parsed?.accessToken ||
          parsed?.jwt ||
          parsed?.data?.token ||
          parsed?.user?.token ||
          parsed?.auth?.token;
        if (typeof t === "string" && t.length > 10) {
          found.source = `localStorage["${k}"].token`;
          found.value = t;
          return found;
        }
      } catch (e) {
        found.debug[`${k}_parseError`] = e.message;
      }
    }
    // 2. Try sessionStorage
    for (const k of keys) {
      const raw = sessionStorage.getItem(k);
      if (!raw) continue;
      found.debug[`session_${k}`] = raw.slice(0, 120);
      try {
        const parsed = JSON.parse(raw);
        const t = parsed?.token || parsed?.accessToken || parsed?.jwt;
        if (typeof t === "string" && t.length > 10) {
          found.source = `sessionStorage["${k}"].token`;
          found.value = t;
          return found;
        }
      } catch {}
    }
  } catch (e) {
    found.debug.error = e.message;
  }
  // Expose all localStorage keys for debugging
  try {
    found.debug.allKeys = Object.keys(localStorage);
  } catch {}
  return found;
};

// ---------- Error Boundary ----------
class ErrorBoundary extends React.Component {
  constructor(p) {
    super(p);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(e) {
    return { hasError: true, error: e };
  }
  componentDidCatch(e, i) {
    console.error("ResumeAnalyzer crash:", e, i);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 40, fontFamily: "sans-serif" }}>
          <h2 style={{ color: "#dc2626" }}>Page crashed</h2>
          <p>{this.state.error?.message}</p>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ResumeAnalyzerInner() {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [tokenInfo, setTokenInfo] = useState({ source: null, value: null, debug: {} });
  const [showDebug, setShowDebug] = useState(true);
  const inputRef = useRef(null);

  // Refresh token info on mount + focus + storage events
  useEffect(() => {
    const update = () => setTokenInfo(getToken());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("storage", update);
    const id = setInterval(update, 2000); // poll every 2s to catch late logins
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("storage", update);
      clearInterval(id);
    };
  }, []);

  const hasToken = !!tokenInfo.value;

  const isAcceptable = (f) => {
    if (!f) return false;
    const n = (f.name || "").toLowerCase();
    const t = (f.type || "").toLowerCase();
    return (
      n.endsWith(".pdf") ||
      n.endsWith(".txt") ||
      t === "application/pdf" ||
      t === "application/octet-stream" ||
      t === "text/plain"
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
    const t = tokenInfo.value;
    if (!t) return;
    setLoadingResumes(true);
    try {
      const res = await axios.get(`${API_BASE}/resume`, {
        headers: { Authorization: `Bearer ${t}` },
        timeout: 60000,
      });
      setResumes(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.warn("Fetch resumes:", e.message);
    } finally {
      setLoadingResumes(false);
    }
  };

  useEffect(() => {
    if (tokenInfo.value) fetchResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenInfo.value]);

  const handleAnalyze = async () => {
    if (!file) {
      toast.error("Please select a file first");
      return;
    }
    // Re-read token at click time
    const fresh = getToken();
    setTokenInfo(fresh);
    if (!fresh.value) {
      toast.error(
        "Token not found. See debug panel above for details.",
        { duration: 10000 }
      );
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("resume", file, file.name || "resume.pdf");
      const res = await axios.post(`${API_BASE}/resume/upload`, formData, {
        headers: { Authorization: `Bearer ${fresh.value}` },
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
          ? "Token rejected by server (401). Log out and log in again."
          : !err.response
          ? `Network error: ${err.code || err.message}`
          : `${status} — ${body?.message || body?.error || "Server error"}`;
      toast.error(`Upload failed: ${msg}`, { duration: 15000 });
    } finally {
      setUploading(false);
    }
  };

  const deleteResume = async (id) => {
    const t = tokenInfo.value;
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

  const clearAll = () => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.href = "/login";
  };

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: "80px auto", fontFamily: "sans-serif" }}>
      {/* ============ DEBUG PANEL — the important part ============ */}
      <div
        style={{
          background: hasToken ? "#ecfdf5" : "#fef3c7",
          border: `2px solid ${hasToken ? "#10b981" : "#f59e0b"}`,
          borderRadius: 12,
          padding: 16,
          marginBottom: 24,
          fontSize: 13,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <strong style={{ fontSize: 15 }}>
            {hasToken ? "✅ Token Found" : "⚠️ No Token Found"}
          </strong>
          <button
            onClick={() => setShowDebug(!showDebug)}
            style={{ fontSize: 12, background: "transparent", border: "1px solid #666", padding: "4px 10px", borderRadius: 6, cursor: "pointer" }}
          >
            {showDebug ? "Hide" : "Show"} details
          </button>
        </div>

        {showDebug && (
          <div>
            <div style={{ marginBottom: 6 }}>
              <strong>API URL:</strong> <code>{API_BASE}</code>
            </div>
            <div style={{ marginBottom: 6 }}>
              <strong>Source:</strong> <code>{tokenInfo.source || "none"}</code>
            </div>
            <div style={{ marginBottom: 6 }}>
              <strong>Token length:</strong>{" "}
              <code>{tokenInfo.value ? `${tokenInfo.value.length} chars` : "0"}</code>
            </div>
            {tokenInfo.value && (
              <div style={{ marginBottom: 6, wordBreak: "break-all" }}>
                <strong>Token preview:</strong>{" "}
                <code>{tokenInfo.value.slice(0, 40)}...</code>
              </div>
            )}
            <details style={{ marginTop: 10 }}>
              <summary style={{ cursor: "pointer", fontWeight: "bold" }}>
                Raw localStorage (click to expand)
              </summary>
              <pre
                style={{
                  background: "#fff",
                  padding: 10,
                  borderRadius: 6,
                  marginTop: 8,
                  fontSize: 11,
                  overflow: "auto",
                  maxHeight: 200,
                }}
              >
                {JSON.stringify(tokenInfo.debug, null, 2)}
              </pre>
            </details>

            <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                onClick={() => window.location.reload()}
                style={{ padding: "6px 14px", background: "#4f46e5", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer", fontSize: 13 }}
              >
                Reload page
              </button>
              <button
                onClick={clearAll}
                style={{ padding: "6px 14px", background: "#dc2626", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer", fontSize: 13 }}
              >
                Clear storage & re-login
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ============ NORMAL UI ============ */}
      <h1 style={{ fontSize: 28, fontWeight: "bold", textAlign: "center", marginBottom: 8 }}>
        AI Resume Analyzer
      </h1>
      <p style={{ textAlign: "center", color: "#666", marginBottom: 24 }}>
        Upload a PDF or TXT file to get AI-powered feedback
      </p>

      <label
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: 120,
          border: "2px dashed #a5b4fc",
          borderRadius: 12,
          cursor: "pointer",
          marginBottom: 16,
          background: "#f5f3ff",
        }}
      >
        <span style={{ fontSize: 14, color: "#555" }}>
          {file ? file.name : "Tap to select a PDF or TXT file"}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt,application/pdf,text/plain"
          onChange={handleFilePick}
          style={{ display: "none" }}
        />
      </label>

      {file && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 16 }}>
          <span style={{ flex: 1, fontSize: 14 }}>{file.name}</span>
          <button
            onClick={handleAnalyze}
            disabled={uploading}
            style={{
              padding: "8px 20px",
              background: "#4f46e5",
              color: "#fff",
              border: 0,
              borderRadius: 8,
              cursor: uploading ? "not-allowed" : "pointer",
              opacity: uploading ? 0.5 : 1,
            }}
          >
            {uploading ? "Analyzing..." : "Analyze"}
          </button>
        </div>
      )}

      {analysis && (
        <div style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 20, marginTop: 20 }}>
          <h3>ATS Score: {analysis.atsScore ?? 0}%</h3>
          <h4>Strengths</h4>
          <ul>{analysis.strengths?.map((s, i) => <li key={i}>{s}</li>)}</ul>
          <h4>Weaknesses</h4>
          <ul>{analysis.weaknesses?.map((w, i) => <li key={i}>{w}</li>)}</ul>
          <h4>Suggestions</h4>
          <ul>{analysis.suggestions?.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}

      <div style={{ marginTop: 30 }}>
        <h3>Previous Analyses</h3>
        {loadingResumes ? (
          <p>Loading...</p>
        ) : resumes.length > 0 ? (
          resumes.map((r) => (
            <div
              key={r._id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: 10,
                background: "#f9fafb",
                borderRadius: 8,
                marginBottom: 8,
              }}
            >
              <span>{r.fileName}</span>
              <button onClick={() => deleteResume(r._id)} style={{ color: "red", border: 0, background: "transparent", cursor: "pointer" }}>
                Delete
              </button>
            </div>
          ))
        ) : (
          <p style={{ color: "#999" }}>No resumes analyzed yet</p>
        )}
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
