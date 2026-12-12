import React, { useState } from "react";
import api from "../utils/api";
import { isFullySigned } from "../utils/reports";
import { ARCHIVED, PBL_SEMESTERS, semesterLabel } from "../utils/semesters";

export default function CoordinatorSemester({ semesters, projects, reports, onChanged, onError }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const countIn = (semester) => semesters.find((s) => s.semester === semester)?.students || 0;
  const openProjects = projects.filter((p) => p.status === "active" || p.status === "pending").length;
  const unsigned = reports.filter((r) => !r.is_archived && !isFullySigned(r)).length;

  const start = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      // The backend refuses if these counts are out of date
      const { data } = await api.post("/coordinator/semester/advance", { current: semesters });
      setTyped("");
      onChanged(`New semester started: ${data.promoted} students moved up, ${data.archived} archived, ${data.completed} projects completed.`);
    } catch (err) {
      onError(err.response?.data?.error || "Could not start the new semester");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="coord-card">
      <h2>Start a new semester</h2>
      <p>Use this once, when the new semester begins. This is what will happen:</p>
      <div className="coord-steps">
        {PBL_SEMESTERS.map((semester, i) => (
          <div key={semester}>
            <strong>{countIn(semester)}</strong>
            <span>{semesterLabel(semester)} → {semesterLabel(PBL_SEMESTERS[i + 1] || ARCHIVED)}</span>
          </div>
        ))}
      </div>
      <ul>
        <li>Students who finish semester VI are archived. You can still see their records, but they can no longer log in.</li>
        <li>{openProjects} open project(s) are closed, so mentors have room again and students can send a new one.</li>
        <li>This semester's reports move to <strong>Reports → Archive</strong>, with the student's name and semester.</li>
        <li>Afterwards, add the new semester III students with <strong>Students → Import file</strong>.</li>
      </ul>
      {unsigned > 0 && (
        <p className="coord-notice error">
          {unsigned} report(s) are not fully signed yet. You can still sign them later, but it is better to finish them first.
        </p>
      )}
      <form className="coord-confirm" onSubmit={start}>
        <label>
          This cannot be undone. Type NEW SEMESTER to continue:
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="NEW SEMESTER" />
        </label>
        <button type="submit" className="coord-btn danger" disabled={busy || typed.trim().toUpperCase() !== "NEW SEMESTER"}>
          Start new semester
        </button>
      </form>
    </section>
  );
}
