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

// One-time console log so you can see what URL the app is using
console.log("=== ResumeAnalyzer LOADED ===");
console.log("API_BASE =", API_BASE);
console.log("VITE_API_URL =", import.meta.env.VITE_API_URL);

const authHeaders = () => {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) {
      console.warn("authHeaders: no 'user' in localStorage — are you logged in?");
      return {};
    }
    const user = JSON.parse(raw);
    const token = user?.token || user?.accessToken || user?.jwt;
    if (!token) {
      console.warn("authHeaders: user object has no token field:", user);
      return {};
    }
    return { Authorization: `Bearer ${token}` };
  } catch (e) {
    console.error("authHeaders: parse failed", e);
    return {};
  }
};

const ResumeAnalyzer = () => {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const inputRef = useRef(null);

  const isAcceptable = (f) => {
    if (!f) return false;
    const name = (f.name || "").toLowerCase();
    const type = (f.type || "").toLowerCase();
    return (
      name.endsWith(".pdf") || name.endsWith(".txt") ||
      type === "application/pdf" || type === "application/octet-stream" ||
      type === "text/plain"
    );
  };

  const onDrop = useCallback((acceptedFiles, rejectedFiles) => {
    const uploadedFile = acceptedFiles[0];
    if (uploadedFile && isAcceptable(uploadedFile)) {
      setFile(uploadedFile);
      setAnalysis(null);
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

  const handleUpload = async () => {
    if (!file) {
      toast.error("Please select a file first");
      return;
    }

    setUploading(true);
    const fullUrl = `${API_BASE}/resume/upload`;
    console.log("=== UPLOAD ATTEMPT ===");
    console.log("POST →", fullUrl);
    console.log("Token present:", !!authHeaders().Authorization);

    try {
      const formData = new FormData();
      const safeName = file.name && file.name.length > 0 ? file.name : "resume.pdf";
      formData.append("resume", file, safeName);

      const response = await axios.post(fullUrl, formData, {
        headers: authHeaders(),
        timeout: 90000,
      });

      console.log("=== UPLOAD SUCCESS ===", response.status, response.data);
      setAnalysis(response.data.resume.analysis);
      toast.success("Resume analyzed successfully!");
      fetchResumes();
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      console.error("=== UPLOAD FAILED ===");
      console.error("Message:", error.message);
      console.error("Code:", error.code);
      console.error("Status:", error.response?.status);
      console.error("Response:", error.response?.data);
      console.error("URL attempted:", fullUrl);

      // Build the most informative toast possible — no DevTools needed
      let detail;
      if (!error.response) {
        // No response at all — network, CORS, or timeout
        if (error.code === "ECONNABORTED") {
          detail = "TIMEOUT (Render cold start? Wait 60s and retry)";
        } else {
          detail = `NO RESPONSE — ${error.code || error.message} (CORS blocked or URL wrong: ${fullUrl})`;
        }
      } else {
        const status = error.response.status;
        const body = error.response.data;
        let bodyMsg;
        if (typeof body === "string") {
          bodyMsg = body.slice(0, 120);
        } else if (body?.message) {
          bodyMsg = body.message;
        } else if (body?.error) {
          bodyMsg = body.error;
        } else {
          bodyMsg = JSON.stringify(body).slice(0, 120);
        }
        detail = `${status} — ${bodyMsg}`;
      }

      toast.error(`Upload failed: ${detail}`, { duration: 20000 });
    } finally {
      setUploading(false);
    }
  };

  const fetchResumes = async () => {
    setLoadingResumes(true);
    try {
      const response = await axios.get(`${API_BASE}/resume`, {
        headers: authHeaders(),
        timeout: 60000,
      });
      setResumes(response.data);
    } catch (error) {
      console.error("Fetch resumes error:", error.message);
    } finally {
      setLoadingResumes(false);
    }
  };

  const deleteResume = async (id) => {
    try {
      await axios.delete(`${API_BASE}/resume/${id}`, {
        headers: authHeaders(),
        timeout: 60000,
      });
      toast.success("Resume deleted");
      fetchResumes();
    } catch (error) {
      toast.error("Failed to delete");
    }
  };

  useEffect(() => {
    fetchResumes();
  }, []);

  return (
    <div className="pt-20 pb-12 px-4 min-h-screen">
      <div className="container mx-auto max-w-6xl">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-8">
          <h1 className="text-3xl md:text-4xl font-bold">
            AI Resume <span className="gradient-text">Analyzer</span>
          </h1>
          <p className="text-gray-500 mt-2">Get AI-powered insights to optimize your resume for ATS</p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} className="glass-card p-6">
            <h2 className="text-xl font-semibold mb-4">Upload Resume</h2>
            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                isDragActive ? "border-indigo-500 bg-indigo-50" : "border-gray-300 hover:border-indigo-400"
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
              <button type="button" onClick={() => inputRef.current?.click()} className="text-sm text-indigo-600 underline">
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
                  <span className="text-sm font-medium truncate">{file.name || "resume.pdf"}</span>
                </div>
                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="btn-primary py-2! px-4! text-sm cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploading ? "Analyzing..." : "Analyze"}
                </button>
              </div>
            )}

            {analysis && (
              <div className="mt-6">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-5 h-5 text-green-600" />
                  <span className="font-semibold">ATS Score: {analysis.atsScore}%</span>
                  <div className="flex-1 bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-linear-to-r from-green-500 to-emerald-500 rounded-full h-2 transition-all"
                      style={{ width: `${analysis.atsScore}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </motion.div>

          <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="glass-card p-6">
            <h2 className="text-xl font-semibold mb-4">Analysis Results</h2>
            {analysis ? (
              <div className="space-y-4">
                <div>
                  <h3 className="font-semibold text-green-600 flex items-center gap-2 mb-2">
                    <CheckCircle className="w-4 h-4" /> Strengths
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {analysis.strengths?.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-red-600 flex items-center gap-2 mb-2">
                    <XCircle className="w-4 h-4" /> Areas to Improve
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {analysis.weaknesses?.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-amber-600 flex items-center gap-2 mb-2">
                    <AlertCircle className="w-4 h-4" /> Suggestions
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    {analysis.suggestions?.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-indigo-600 mb-2">Keywords Found</h3>
                  <div className="flex flex-wrap gap-2">
                    {analysis.keywords?.slice(0, 8).map((k, i) => (
                      <span key={i} className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded-full text-xs">{k}</span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-gray-500 text-center py-8">Upload a resume to see AI analysis</p>
            )}
          </motion.div>
        </div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-8 glass-card p-6">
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
                      <p className="text-xs text-gray-500">ATS Score: {res.analysis?.atsScore}%</p>
                    </div>
                  </div>
                  <button onClick={() => deleteResume(res._id)} className="text-red-500 hover:text-red-700">
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500 text-center py-4">No resumes analyzed yet</p>
          )}
        </motion.div>
      </div>
    </div>
  );
};

export default ResumeAnalyzer;
