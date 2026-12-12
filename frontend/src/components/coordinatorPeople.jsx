import React, { useState } from "react";
import api from "../utils/api";
import CoordinatorImport from "./coordinatorImport";
import usePages from "./coordinatorPages";
import { ARCHIVED, PBL_SEMESTERS, semesterLabel } from "../utils/semesters";

// What differs between the Students and Mentors tabs
const CONFIG = {
  students: {
    one: "student",
    name: "studentname",
    fields: [
      { key: "studentname", label: "Name", required: true },
      { key: "Email", label: "Email", type: "email", required: true },
      { key: "registerationno", label: "Registration number" },
      { key: "semester", label: "Semester", required: true, options: PBL_SEMESTERS },
      { key: "section", label: "Section" },
      { key: "batch", label: "Batch" },
      { key: "programcode", label: "Program code" },
      { key: "mobileno", label: "Mobile number" },
      { key: "gender", label: "Gender" }
    ]
  },
  mentors: {
    one: "mentor",
    name: "facultyname",
    fields: [
      { key: "facultyname", label: "Name", required: true },
      { key: "Email", label: "Email", type: "email", required: true },
      { key: "mujid", label: "MUJ ID" },
      { key: "designation", label: "Designation" },
      { key: "specialization", label: "Specializations", addOnly: true }, // later, only the mentor changes these
      { key: "mobileno", label: "Mobile number" }
    ]
  }
};

export default function CoordinatorPeople({ kind, people, semester, onSemesterChange, onChanged, onError }) {
  const { one, name, fields } = CONFIG[kind];
  const isStudents = kind === "students";

  const [search, setSearch] = useState("");
  const [form, setForm] = useState(null); // the person being added or edited
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = people.filter((p) => {
    // "All" means everyone in PBL now; archived students have their own filter
    if (isStudents && (semester ? p.semester !== semester : p.semester === ARCHIVED)) return false;
    const text = fields.map((f) => p[f.key] ?? "").concat(p.mentor_name ?? "").join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const { shown, pager, firstPage } = usePages(filtered, `${filtered.length} ${filtered.length === 1 ? one : kind}`);

  const openForm = (person) => {
    setImporting(false);
    setFormError("");
    const empty = Object.fromEntries(fields.map((f) => [f.key, ""]));
    const values = Object.fromEntries(fields.map((f) => [f.key, String(person?.[f.key] ?? "")]));
    setForm(person
      ? { ...values, sno: person.sno }
      : { ...empty, ...(isStudents && { semester: PBL_SEMESTERS.includes(semester) ? semester : "" }) });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const { sno, ...details } = form;
      const res = sno
        ? await api.put(`/coordinator/${kind}/${sno}`, details)
        : await api.post(`/coordinator/${kind}`, details);
      setForm(null);
      onChanged(res.data.message);
    } catch (err) {
      setFormError(err.response?.data?.error || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (person) => {
    try {
      const { data } = await api.get(`/coordinator/${kind}/${person.sno}/usage`);
      if (!isStudents && data.open_projects > 0) {
        onError(`${person[name]} still has ${data.open_projects} open project(s). Give them another mentor in the Projects tab first.`);
        return;
      }
      if (isStudents && data.reports > 0) {
        onError(`${person[name]} has ${data.reports} report(s), which must be kept. Choose Edit and set the semester to Archived instead.`);
        return;
      }
      const lost = [
        data.projects && `${data.projects} project(s)`,
        data.meetings && `${data.meetings} meeting(s)`
      ].filter(Boolean).join(", ");
      const question =
        `Delete ${person[name]}?` + (lost ? ` This also deletes ${lost}.` : "") + " This cannot be undone.";
      if (!window.confirm(question)) return;
      const res = await api.delete(`/coordinator/${kind}/${person.sno}`);
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || `Could not delete this ${one}`);
    }
  };

  const changeSemester = (value) => {
    onSemesterChange(value);
    firstPage();
  };

  return (
    <section className="coord-card">
      <div className="coord-toolbar">
        <input
          type="search"
          aria-label={`Search ${kind}`}
          placeholder={isStudents ? "Search name, email, registration number..." : "Search name, email, specialization..."}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            firstPage();
          }}
        />
        <button className="coord-btn" onClick={() => openForm(null)}>Add {one}</button>
        <button
          className="coord-btn secondary"
          onClick={() => {
            setForm(null);
            setImporting(true);
          }}
        >
          Import file
        </button>
      </div>

      {isStudents && (
        <div className="coord-filters">
          {["", ...PBL_SEMESTERS, ARCHIVED].map((value) => (
            <button key={value} className={semester === value ? "active" : ""} onClick={() => changeSemester(value)}>
              {value ? semesterLabel(value) : "All current"}
            </button>
          ))}
        </div>
      )}

      {importing && (
        <CoordinatorImport
          kind={kind}
          fields={fields}
          onClose={() => setImporting(false)}
          onImported={(text) => {
            setImporting(false);
            onChanged(text);
          }}
        />
      )}

      {form && (
        <div className="coord-overlay" onKeyDown={(e) => e.key === "Escape" && setForm(null)}>
          <form className="coord-dialog" onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="coord-form-title">
            <h2 id="coord-form-title">{form.sno ? `Edit ${one}` : `Add ${one}`}</h2>
            <div className="coord-fields">
              {fields.filter((f) => !(form.sno && f.addOnly)).map((f, i) => (
                <label key={f.key}>
                  {f.label}{f.required && " *"}
                  {f.options ? (
                    <select value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} required>
                      <option value="">Select</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      {form.sno && <option value={ARCHIVED}>Archived</option>}
                    </select>
                  ) : (
                    <input
                      type={f.type || "text"}
                      value={form[f.key]}
                      onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                      required={f.required}
                      autoFocus={i === 0}
                    />
                  )}
                </label>
              ))}
            </div>
            {!form.sno && <p className="coord-hint">They choose their own password on the Register page, using this email.</p>}
            {formError && <p className="coord-notice error">{formError}</p>}
            <div className="coord-actions">
              <button type="button" className="coord-btn secondary" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" className="coord-btn" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
            </div>
          </form>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="coord-empty">{search ? `No ${kind} match your search` : `No ${kind} here yet`}</p>
      ) : (
        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>Name</th>
                {isStudents ? (
                  <>
                    <th>Registration no.</th>
                    <th>Semester</th>
                    <th>Section</th>
                    <th>Mentor</th>
                  </>
                ) : (
                  <>
                    <th>Designation</th>
                    <th>Specializations</th>
                    <th>Projects</th>
                  </>
                )}
                <th>Account</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.sno}>
                  <td><strong>{p[name]}</strong><small>{p.Email}</small></td>
                  {isStudents ? (
                    <>
                      <td>{p.registerationno || "-"}</td>
                      <td>{p.semester === ARCHIVED ? "Archived" : p.semester || "-"}</td>
                      <td>{p.section || "-"}</td>
                      <td>{p.mentor_name || "-"}</td>
                    </>
                  ) : (
                    <>
                      <td>{p.designation || "-"}</td>
                      <td>{p.specialization || "-"}</td>
                      <td>{p.active_projects} / 7</td>
                    </>
                  )}
                  <td>
                    <span className={`coord-badge ${p.registered ? "good" : ""}`}>
                      {p.registered ? "Registered" : "Not registered"}
                    </span>
                  </td>
                  <td className="coord-row-actions">
                    <button onClick={() => openForm(p)}>Edit</button>
                    <button className="danger" onClick={() => remove(p)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pager}
    </section>
  );
}
