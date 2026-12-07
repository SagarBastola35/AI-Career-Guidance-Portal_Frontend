import React, { useState, useRef } from "react";
import { motion } from "framer-motion";
import { FiUpload, FiCheckCircle, FiAlertCircle, FiFile } from "react-icons/fi";
import toast from "react-hot-toast";
import api from "../services/api";

const ResumeAnalyzer = () => {
  const [file, setFile] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const name = selected.name.toLowerCase();
    const isPdf = name.endsWith(".pdf") || selected.type === "application/pdf";
    const isTxt = name.endsWith(".txt") || selected.type === "text/plain";

    if (!isPdf && !isTxt) {
      toast.error("Please select a PDF or TXT file");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setFile(selected);
    setAnalysis(null);
  };

  const handleUpload = async () => {
    if (!file) {
      toast.error("Please choose a file first");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      // Field name MUST match upload.single("resume") on the backend
      formData.append("resume", file);

      // Do NOT set Content-Type manually — axios/browser sets the
      // multipart boundary automatically. Setting it manually breaks mobile uploads.
      const res = await api.post("/resume/upload", formData);

      setAnalysis(res.data.resume.analysis);
      toast.success("Resume analyzed successfully!");

      // Reset the input so the user can upload another file
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      console.error("Upload error:", err);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        "Upload failed. Please try again.";
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-2xl p-8"
      >
        <div className="text-center mb-6">
          <FiUpload className="w-16 h-16 text-indigo-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold mb-2">Resume Analyzer</h1>
          <p className="text-gray-600">
            Upload your resume (PDF or TXT) for AI-powered skill analysis
          </p>
        </div>

        {/* File input — broad accept so Android browsers don't filter valid PDFs */}
        <div className="space-y-4">
          <label
            htmlFor="resume-input"
            className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-indigo-300 rounded-xl cursor-pointer hover:bg-indigo-50 transition-colors"
          >
            <FiFile className="w-8 h-8 text-indigo-500 mb-2" />
            <span className="text-sm text-gray-600">
              {file ? file.name : "Tap to choose a PDF or TXT file"}
            </span>
            <input
              id="resume-input"
              ref={inputRef}
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <button
            onClick={handleUpload}
            disabled={!file || uploading}
            className="btn-primary w-full py-3 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {uploading ? "Analyzing..." : "Analyze My Resume"}
          </button>
        </div>

        {/* Results */}
        {analysis && (
          <div className="mt-8 border-t pt-6 space-y-5">
            <h2 className="text-xl font-semibold">Analysis Results</h2>

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-indigo-50 rounded-lg p-4 text-center">
                <p className="text-sm text-gray-600">ATS Score</p>
                <p className="text-3xl font-bold text-indigo-600">
                  {analysis.atsScore ?? 0}
                </p>
              </div>
              <div className="bg-purple-50 rounded-lg p-4 text-center">
                <p className="text-sm text-gray-600">Overall Rating</p>
                <p className="text-3xl font-bold text-purple-600">
                  {analysis.overallRating ?? 0}
                  <span className="text-lg text-gray-500"> / 5</span>
                </p>
              </div>
            </div>

            <div>
              <h3 className="font-medium flex items-center gap-2 text-green-600 mb-1">
                <FiCheckCircle /> Strengths
              </h3>
              <ul className="list-disc pl-6 text-gray-700 space-y-1">
                {analysis.strengths?.length ? (
                  analysis.strengths.map((s, i) => <li key={i}>{s}</li>)
                ) : (
                  <li className="text-gray-400">None reported</li>
                )}
              </ul>
            </div>

            <div>
              <h3 className="font-medium flex items-center gap-2 text-orange-600 mb-1">
                <FiAlertCircle /> Areas to Improve
              </h3>
              <ul className="list-disc pl-6 text-gray-700 space-y-1">
                {analysis.weaknesses?.length ? (
                  analysis.weaknesses.map((w, i) => <li key={i}>{w}</li>)
                ) : (
                  <li className="text-gray-400">None reported</li>
                )}
              </ul>
            </div>

            <div>
              <h3 className="font-medium mb-1">Suggestions</h3>
              <ul className="list-disc pl-6 text-gray-700 space-y-1">
                {analysis.suggestions?.length ? (
                  analysis.suggestions.map((s, i) => <li key={i}>{s}</li>)
                ) : (
                  <li className="text-gray-400">None reported</li>
                )}
              </ul>
            </div>

            {analysis.keywords?.length > 0 && (
              <div>
                <h3 className="font-medium mb-2">Keywords Found</h3>
                <div className="flex flex-wrap gap-2">
                  {analysis.keywords.map((k, i) => (
                    <span
                      key={i}
                      className="bg-indigo-100 text-indigo-700 px-3 py-1 rounded-full text-sm"
                    >
                      {k}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};

export default ResumeAnalyzer;
