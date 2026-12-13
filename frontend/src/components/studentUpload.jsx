import React, { useEffect, useState } from "react";
import api from "../utils/api";
import { formatDate } from "../utils/meetings";

// Upload form for the weekly progress reports and the final report.
// `plan` comes from GET /reports/plan; the backend checks the same rules.
export default function StudentUpload({ plan, onUploaded, onError }) {
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0); // a new key empties the file field
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState("");
  const [isSigned, setIsSigned] = useState(false);
  const [busy, setBusy] = useState(false);

  // Start with the next report that can be handed in
  useEffect(() => {
    if (plan) setType(plan.can_progress ? "progress" : plan.can_final ? "final" : "");
  }, [plan]);

  if (!plan) return null;
  if (plan.problem) return <p>{plan.problem}</p>;

  const upload = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append("report", file);
    formData.append("title", title);
    formData.append("description", description);
    formData.append("type", type);
    setBusy(true);
    try {
      await api.post("/reports/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 60000
      });
      setFile(null);
      setFileKey((key) => key + 1);
      setTitle("");
      setDescription("");
      setIsSigned(false);
      onUploaded();
    } catch (err) {
      onError(err.response?.data?.error || "Failed to upload report");
    } finally {
      setBusy(false);
    }
  };

  const weekNote = (week) => {
    if (plan.weeks_done.includes(week)) return " (submitted)";
    if (week === plan.next_week && !plan.can_progress) return ` (from ${formatDate(plan.next_day)})`;
    return "";
  };

  return (
    <form onSubmit={upload} className="upload-form-vertical">
      <p className="report-progress">
        <strong>{plan.weeks_done.length} of {plan.total}</strong> weekly progress reports submitted,
        final report {plan.final_done ? "submitted" : "not submitted yet"}
      </p>
      <select aria-label="Which report" value={type} onChange={(e) => setType(e.target.value)} required>
        <option value="">Choose a report</option>
        {Array.from({ length: plan.total }, (_, i) => i + 1).map((week) => {
          const isNext = week === plan.next_week && plan.can_progress;
          return (
            <option key={week} value={isNext ? "progress" : `week-${week}`} disabled={!isNext}>
              Weekly progress report {week}{weekNote(week)}
            </option>
          );
        })}
        <option value="final" disabled={!plan.can_final}>
          Final report{plan.final_done ? " (submitted)" : !plan.can_final && ` (after all ${plan.total} progress reports)`}
        </option>
      </select>
      {plan.next_week !== null && (
        <p className="report-rule">
          Progress reports must be a week apart.
          {plan.report_day && ` On ${formatDate(plan.report_day)} your mentor lets you submit all remaining ones together.`}
        </p>
      )}
      <input key={fileKey} type="file" onChange={(e) => setFile(e.target.files[0] || null)} accept=".pdf,.doc,.docx" required />
      <input
        type="text"
        placeholder="Report Title (optional)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength="255"
      />
      <textarea
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows="3"
      />
      <label className="report-rule">
        <input type="checkbox" checked={isSigned} onChange={(e) => setIsSigned(e.target.checked)} required />{" "}
        This file is the scanned report, already signed on paper by everyone in our group and by our mentor.
        {type === "final" && " The HOD then signs it here."}
      </label>
      <button type="submit" className="upload-btn" disabled={busy || !file || !type || !isSigned}>
        {busy ? "Uploading..." : "Upload Report"}
      </button>
    </form>
  );
}
