import React, { useEffect, useState } from "react";
import api from "../utils/api";
import { formatDate } from "../utils/meetings";
import { reportLabel } from "../utils/reports";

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
    if (type === "progress") formData.append("week", plan.next_week);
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

  // The mentor said that their signature is missing in this report
  const isRefused = (reportType, week) => plan.refused.some((r) => r.type === reportType && r.week === week);

  const finalNote = () => {
    if (plan.final_done) return " (submitted)";
    if (isRefused("final", null) && plan.can_final) return " (upload again)";
    if (plan.next_week !== null) return ` (after all ${plan.total} progress reports)`;
    if (!plan.final_from) return " (not opened by your mentor)";
    return plan.can_final ? "" : ` (from ${formatDate(plan.final_from)})`;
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
          const isNext = week === plan.next_week;
          return (
            <option key={week} value={isNext ? "progress" : `week-${week}`} disabled={!isNext}>
              Weekly progress report {week}{plan.weeks_done.includes(week) && " (submitted)"}
              {isRefused("progress", week) && " (upload again)"}
            </option>
          );
        })}
        <option value="final" disabled={!plan.can_final}>
          Final report{finalNote()}
        </option>
      </select>
      {plan.refused.length > 0 && (
        <p className="report-rule report-refused">
          Your mentor did not find their signature in: <strong>{plan.refused.map(reportLabel).join(", ")}</strong>. Please
          get it signed and upload it again. The new file replaces the old one.
        </p>
      )}
      {!plan.final_done && (
        <p className="report-rule">
          You can upload progress reports at any time, one after the other.{" "}
          {plan.final_from
            ? `Your mentor accepts final reports from ${formatDate(plan.final_from)} to ${formatDate(plan.final_until)}.`
            : "The final report can be uploaded once your mentor opens it."}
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
        Our mentor has checked this report with us, and the signatures of everyone in our group and of our mentor are in this file.
        Our mentor will be asked to confirm this.{type === "final" && " Then the HOD signs it here."}
      </label>
      <button type="submit" className="upload-btn" disabled={busy || !file || !type || !isSigned}>
        {busy ? "Uploading..." : "Upload Report"}
      </button>
    </form>
  );
}
