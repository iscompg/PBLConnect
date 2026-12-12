import React, { useState } from "react";
import api from "../utils/api";

const MAX_GROUP = 3; // same as backend/utils/limits.js

// The students working on a project. The one who sent it can invite classmates.
export default function StudentGroup({ project, userId, onChanged, onError }) {
  const [student, setStudent] = useState("");
  const members = project.members || [];
  const isOwner = project.student_id === userId;

  const invite = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post("/groups/invitations", { student });
      setStudent("");
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not invite this student");
    }
  };

  const remove = async (member) => {
    const question = member.student_id === userId ? "Leave this group?" : `Remove ${member.name} from the group?`;
    if (!window.confirm(question)) return;
    try {
      const res = await api.delete(`/groups/${project.id}/members/${member.student_id}`);
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not change the group");
    }
  };

  return (
    <div className="info-card">
      <h3>My Group</h3>
      <ul className="group-list">
        <li>{project.student_name}{isOwner && " (you)"}</li>
        {members.map((m) => (
          <li key={m.student_id}>
            {m.name}{m.student_id === userId && " (you)"}
            {m.status === "invited" && " - invited, has not answered yet"}{" "}
            {(isOwner || m.student_id === userId) && (
              <button type="button" className="review-btn" onClick={() => remove(m)}>
                {m.student_id === userId ? "Leave" : "Remove"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {isOwner && members.length + 1 < MAX_GROUP && (
        <form onSubmit={invite} className="upload-form-vertical">
          <input
            type="text"
            aria-label="Classmate to invite"
            placeholder="Classmate's registration number or email"
            value={student}
            onChange={(e) => setStudent(e.target.value)}
            required
          />
          <button type="submit" className="upload-btn" disabled={!student.trim()}>Invite to Group</button>
        </form>
      )}
      <p className="report-rule">
        Up to {MAX_GROUP} students from the same semester. Everyone in the group signs every report. After the first report, nobody can leave or be removed.
      </p>
    </div>
  );
}
