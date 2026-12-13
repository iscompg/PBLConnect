import React, { useState } from "react";
import api from "../utils/api";
import { waitsForHod } from "../utils/reports";
import { formatDate } from "../utils/meetings";
import { countIn, isSemesterDue, semesterLabel } from "../utils/semesters";

export default function CoordinatorSemester({ semesters, projects, reports, onChanged, onError }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  // Show what can happen now, or otherwise what comes next
  const isDue = isSemesterDue(semesters);
  const moves = isDue ? semesters.now : semesters.next;
  const isMoving = (semester) => moves.some((move) => move.from === semester);
  const openProjects = projects.filter((p) => isMoving(p.semester) && (p.status === "active" || p.status === "pending")).length;
  const unsigned = reports.filter((r) => !r.is_archived && isMoving(r.semester) && waitsForHod(r)).length;

  const start = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      // The backend refuses if these counts are out of date
      const { data } = await api.post("/coordinator/semester/advance", { current: semesters.counts });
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
      <p>
        {isDue
          ? "These students have finished their semester and can be moved now:"
          : `Everyone is in the right semester. The next change is on ${formatDate(semesters.next_date)}. This is what will happen:`}
      </p>
      <div className="coord-steps">
        {moves.map(({ from, to }) => (
          <div key={from}>
            <strong>{countIn(semesters, from)}</strong>
            <span>{semesterLabel(from)} → {semesterLabel(to)}</span>
          </div>
        ))}
      </div>
      <ul>
        <li>III and V change on 1 January, IV and VI on 1 July. Students in other semesters are not touched.</li>
        <li>Students who finish semester VI are archived. You can still see their records, but they can no longer log in.</li>
        <li>Their {openProjects} open project(s) are closed, so mentors have room again and students can send a new one.</li>
        <li>Their reports move to <strong>Reports → Archive</strong>, with the student's name and semester.</li>
        <li>In July, add the new semester III students afterwards with <strong>Students → Import file</strong>.</li>
      </ul>
      {unsigned > 0 && (
        <p className="coord-notice error">
          {unsigned} final report(s) are waiting for your signature. You can still sign them later, but it is better to finish them first.
        </p>
      )}
      {isDue && (
        <form className="coord-confirm" onSubmit={start}>
          <label>
            This cannot be undone. Type NEW SEMESTER to continue:
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="NEW SEMESTER" />
          </label>
          <button type="submit" className="coord-btn danger" disabled={busy || typed.trim().toUpperCase() !== "NEW SEMESTER"}>
            Start new semester
          </button>
        </form>
      )}
    </section>
  );
}
