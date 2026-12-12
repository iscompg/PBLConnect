import React, { useState } from "react";
import api from "../utils/api";
import { PBL_SEMESTERS } from "../utils/semesters";

// Adds many students or mentors from an Excel or CSV file. The file is checked
// first, and nothing is saved until the coordinator confirms.
export default function CoordinatorImport({ kind, fields, onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [semester, setSemester] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // "1 mentor", "2 mentors"
  const countText = (count) => `${count} ${count === 1 ? kind.slice(0, -1) : kind}`;

  const send = async (isPreview) => {
    setBusy(true);
    setError("");
    const body = new FormData();
    body.append("preview", String(isPreview));
    body.append("semester", semester);
    body.append("file", file);
    try {
      const { data } = await api.post(`/coordinator/${kind}/import`, body, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 60000
      });
      if (isPreview) setPreview(data);
      else onImported(`${countText(data.added)} added`);
    } catch (err) {
      setPreview(null);
      setError(err.response?.data?.error || "Could not read this file");
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([fields.map((f) => f.key).join(",") + "\n"], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${kind}-template.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="coord-import">
      <h3>Import {kind} from a file</h3>
      <p className="coord-hint">
        Use an Excel (.xlsx) or CSV file with column titles.
        {kind === "students" ? " Name, Email and Semester are required." : " Name and Email are required."}{" "}
        <button type="button" className="coord-link" onClick={downloadTemplate}>Download a template</button>
      </p>
      <form
        className="coord-import-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(true);
        }}
      >
        <input
          type="file"
          aria-label="File to import"
          accept=".xlsx,.csv"
          onChange={(e) => {
            setFile(e.target.files[0] || null);
            setPreview(null);
            setError("");
          }}
          required
        />
        {kind === "students" && (
          <label>
            Semester, if the file doesn't say
            <select
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value);
                setPreview(null);
              }}
            >
              <option value="">None</option>
              {PBL_SEMESTERS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="coord-btn" disabled={!file || busy}>{busy ? "Working..." : "Check file"}</button>
        <button type="button" className="coord-btn secondary" onClick={onClose}>Close</button>
      </form>

      {error && <p className="coord-notice error">{error}</p>}

      {preview && (
        <div className="coord-preview">
          <p>
            <strong>{preview.added}</strong> new, <strong>{preview.skipped}</strong> already in the system (left as they are),{" "}
            <strong>{preview.problems.length}</strong> with a problem (not added)
          </p>
          {preview.problems.length > 0 && (
            <ul>
              {preview.problems.slice(0, 50).map((p) => <li key={p.row}>Row {p.row}: {p.problem}</li>)}
              {preview.problems.length > 50 && <li>and {preview.problems.length - 50} more</li>}
            </ul>
          )}
          {preview.added > 0 && (
            <button className="coord-btn" disabled={busy} onClick={() => send(false)}>Add {countText(preview.added)}</button>
          )}
        </div>
      )}
    </div>
  );
}
