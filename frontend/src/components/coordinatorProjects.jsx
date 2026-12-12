import React, { useState } from "react";
import api from "../utils/api";

const STATUS = { pending: "Waiting", active: "Accepted", completed: "Completed", rejected: "Rejected" };

export default function CoordinatorProjects({ projects, mentors, onChanged, onError }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = projects.filter((p) => {
    const members = (p.members || []).map((m) => m.name);
    const text = [p.title, ...members, p.studentname, p.facultyname].join(" ").toLowerCase();
    return (!status || p.status === status) && words.every((word) => text.includes(word));
  });

  const changeMentor = async (project, sno) => {
    const mentor = mentors.find((m) => String(m.sno) === sno);
    if (!window.confirm(`Move "${project.title}" to ${mentor.facultyname}?`)) return;
    try {
      await api.put(`/projects/${project.id}`, { mentor_id: mentor.sno });
      onChanged(`"${project.title}" now belongs to ${mentor.facultyname}`);
    } catch (err) {
      onError(err.response?.data?.error || "Could not change the mentor");
    }
  };

  return (
    <section className="coord-card">
      <div className="coord-toolbar">
        <input
          type="search"
          aria-label="Search projects"
          placeholder="Search title, student or mentor..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="coord-filters">
        {["", ...Object.keys(STATUS)].map((value) => (
          <button key={value} className={status === value ? "active" : ""} onClick={() => setStatus(value)}>
            {value ? STATUS[value] : "All"}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="coord-empty">No projects here yet</p>
      ) : (
        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Student</th>
                <th>Mentor</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.title}</strong><small>Sent {new Date(p.created_at).toLocaleDateString("en-GB")}</small></td>
                  <td>{p.studentname || "-"}<small>{p.student_email}</small>
                    {(p.members || []).filter((m) => m.status === "accepted").map((m) => <div key={m.student_id}>{m.name}</div>)}
                  </td>
                  <td>
                    {p.status === "active" || p.status === "pending" ? (
                      <select
                        aria-label={`Mentor of ${p.title}`}
                        value={p.mentor_sno ?? ""}
                        onChange={(e) => changeMentor(p, e.target.value)}
                      >
                        {!p.mentor_sno && <option value="">No mentor</option>}
                        {mentors.map((m) => <option key={m.sno} value={m.sno}>{m.facultyname}</option>)}
                      </select>
                    ) : (
                      p.facultyname || "-"
                    )}
                  </td>
                  <td><span className={`coord-badge ${p.status}`}>{STATUS[p.status] || p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
