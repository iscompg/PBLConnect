import React, { useEffect, useState } from "react";
import api from "../utils/api";

// Lets the coordinator delete a batch one year after it passed. Nothing is ever
// deleted automatically.
export default function CoordinatorBatches({ onChanged, onError }) {
  const [batches, setBatches] = useState([]);
  const [chosen, setChosen] = useState(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    api.get("/coordinator/batches")
      .then((res) => setBatches(res.data))
      .catch((err) => console.error("Could not load the batches:", err));

  useEffect(() => {
    load();
  }, []);

  const choose = (batch) => {
    setChosen(batch);
    setTyped("");
  };

  const remove = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      // The backend refuses if these numbers are out of date
      const res = await api.delete(`/coordinator/batches/${chosen.year}`, {
        data: { students: chosen.archived, reports: chosen.reports },
        timeout: 60000
      });
      onChanged(res.data.message);
    } catch (err) {
      onError(err.response?.data?.error || "Could not delete this batch");
    } finally {
      setChosen(null);
      setBusy(false);
      load();
    }
  };

  const known = batches.filter((b) => b.year !== null);
  const unknown = batches.find((b) => b.year === null);
  const word = chosen && `DELETE ${chosen.year}`;

  return (
    <section className="coord-card">
      <h2>Old batches</h2>
      <p>
        One year after a batch has passed, you can delete its records to save space. Nothing is deleted unless you do it here.
        The passing year comes from the registration number: one that starts with 23 passes in 2027.
      </p>
      {known.length === 0 ? (
        <p className="coord-empty">No batches yet</p>
      ) : (
        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>Batch</th>
                <th>Students</th>
                <th>Archived</th>
                <th>Archived students' reports</th>
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
              {known.map((b) => (
                <tr key={b.year}>
                  <td><strong>Passing {b.year}</strong></td>
                  <td>{b.students}</td>
                  <td>{b.archived}</td>
                  <td>{b.reports}</td>
                  <td className="coord-row-actions">
                    {b.can_delete ? (
                      <button className="danger" onClick={() => choose(b)}>Delete batch</button>
                    ) : new Date(b.deletable_from) > new Date() ? (
                      `Possible from ${new Date(b.deletable_from).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
                    ) : (
                      "No archived students"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unknown && (
        <p className="coord-hint">
          {unknown.students} student(s) are not in a batch, because their registration number does not start with a year. Edit the number to add them.
        </p>
      )}
      {chosen && (
        <form className="coord-confirm" onSubmit={remove}>
          <label>
            This deletes {chosen.archived} student(s) and {chosen.reports} report(s) for good, with their projects, meetings and
            signatures. Type {word} to continue:
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={word} autoFocus />
          </label>
          <button type="submit" className="coord-btn danger" disabled={busy || typed.trim().toUpperCase() !== word}>
            {busy ? "Deleting..." : "Delete for good"}
          </button>
          <button type="button" className="coord-btn secondary" onClick={() => setChosen(null)}>Cancel</button>
        </form>
      )}
    </section>
  );
}
