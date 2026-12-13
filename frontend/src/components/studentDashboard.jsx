import React, { useEffect, useState } from "react";
import api from "../utils/api";
import { useNavigate } from "react-router-dom";
import openReport from "../utils/openReport";
import { reportLabel } from "../utils/reports";
import Signatures from "./signatures";
import SlotPicker from "./slotPicker";
import StudentGroup from "./studentGroup";
import StudentUpload from "./studentUpload";
import { formatDate, formatTime, upcomingMeetings, weekName } from "../utils/meetings";
import "./studentDashboard.css";

export default function StudentDashboard() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");
  const userId = localStorage.getItem("userId");
  const [activeTab, setActiveTab] = useState("overview");
  const [student, setStudent] = useState(null);
  const [mentors, setMentors] = useState([]);
  const [availabilitySlots, setAvailabilitySlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // The student's own records
  const [projects, setProjects] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [reports, setReports] = useState([]);
  const upcoming = upcomingMeetings(meetings);

  // A student has one mentor: the one who accepted their project
  const acceptedProject = projects.find(p => p.status === "active" && p.mentor_sno);
  // This semester's project: sent to a mentor or already accepted
  const currentProject = acceptedProject || projects.find(p => p.status === "pending" && p.mentor_sno);
  // Once a classmate has joined, the project can't be withdrawn
  const hasGroup = (currentProject?.members || []).some(m => m.status === "accepted");
  const pastProjects = projects.filter(p => p !== currentProject && p.mentor_sno);
  const [projectUpdate, setProjectUpdate] = useState("");
  const myMentor = acceptedProject && mentors.find(m => m.sno === acceptedProject.mentor_sno);

  // Project form state
  const [projectForm, setProjectForm] = useState({
    mentor_id: "",
    title: "",
    description: "",
    objectives: "",
    timeline: "",
    resources: ""
  });

  // Which reports can be handed in next, and invitations to other groups
  const [reportPlan, setReportPlan] = useState(null);
  const [invitations, setInvitations] = useState([]);

  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    fetchData();
  }, [token, navigate]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [s, m, p] = await Promise.all([
        api.get("/students/me", {
          headers: { Authorization: `Bearer ${token}` }
        }),
        api.get("/students/mentors", {
          headers: { Authorization: `Bearer ${token}` }
        }),
        api.get(`/projects/student/${userId}`),
        loadMeetings(),
        loadReports(),
        loadInvitations()
      ]);
      setProjects(p.data);

      // Students only meet their own mentor
      const accepted = p.data.find(project => project.status === "active" && project.mentor_sno);
      if (accepted) {
        fetchAvailabilitySlots(accepted.mentor_sno);
      }
      setStudent(s.data);
      setMentors(m.data);
      setError("");
    } catch (err) {
      console.error("Error fetching data:", err);
      setError(err.response?.data?.error || "Failed to load data");
      if (err.response?.status === 401 || err.response?.status === 403) {
        localStorage.clear();
        navigate("/login");
      }
    } finally {
      setLoading(false);
    }
  };

  const loadProjects = async () => {
    const res = await api.get(`/projects/student/${userId}`);
    setProjects(res.data);
  };

  const sendProjectUpdate = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/projects/${currentProject.id}/updates`, { text: projectUpdate });
      setProjectUpdate("");
      setSuccess("Your update was sent to the mentor!");
      loadProjects();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to send the update");
      setTimeout(() => setError(""), 3000);
    }
  };

  const withdrawProject = async () => {
    if (!window.confirm("Withdraw this project? You can then send a new one.")) return;
    try {
      await api.delete(`/projects/${currentProject.id}`);
      setSuccess("Project withdrawn");
      loadProjects();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to withdraw the project");
      loadProjects();
      setTimeout(() => setError(""), 3000);
    }
  };

  const loadMeetings = async () => {
    const res = await api.get(`/meetings/student/${userId}`);
    setMeetings(res.data);
  };

  const loadReports = async () => {
    const [list, plan] = await Promise.all([api.get(`/reports/student/${userId}`), api.get("/reports/plan")]);
    setReports(list.data);
    setReportPlan(plan.data);
  };

  const loadInvitations = async () => {
    const res = await api.get("/groups/invitations");
    setInvitations(res.data);
  };

  const showSuccess = (message) => {
    setSuccess(message);
    setTimeout(() => setSuccess(""), 3000);
  };

  const showError = (message) => {
    setError(message);
    setTimeout(() => setError(""), 4000);
  };

  const answerInvitation = async (invitation, accept) => {
    try {
      if (accept) await api.post(`/groups/invitations/${invitation.project_id}/accept`);
      else await api.delete(`/groups/${invitation.project_id}/members/${userId}`);
      showSuccess(accept ? "You joined the group" : "Invitation declined");
      fetchData(); // a new group also means a new mentor
    } catch (err) {
      showError(err.response?.data?.error || "Could not answer the invitation");
      loadInvitations();
    }
  };

  const removeReport = async (report) => {
    if (!window.confirm(`Remove "${report.title}"? You can then upload it again.`)) return;
    try {
      await api.delete(`/reports/${report.id}`);
      showSuccess("Report removed");
    } catch (err) {
      showError(err.response?.data?.error || "Could not remove this report");
    }
    loadReports();
  };

  const cancelMeeting = async (meetingId) => {
    if (!window.confirm("Cancel this meeting for your whole group?")) return;
    try {
      await api.put(`/meetings/${meetingId}`, { status: "cancelled" });
      setSuccess("Meeting cancelled");
      loadMeetings();
      if (acceptedProject) fetchAvailabilitySlots(acceptedProject.mentor_sno);
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to cancel meeting");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleOpenReport = async (report) => {
    try {
      await openReport(report);
    } catch (err) {
      setError("Could not open this report");
      setTimeout(() => setError(""), 3000);
    }
  };

  const fetchAvailabilitySlots = async (mentorId) => {
    try {
      const res = await api.get(`/availability/mentor/${mentorId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setAvailabilitySlots(res.data.filter(slot => slot.status === 'free'));
    } catch (err) {
      console.error("Error fetching availability:", err);
      setError("Failed to load availability slots");
    }
  };

  const bookSlot = async (slotId) => {
    try {
      await api.put(`/availability/${slotId}`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuccess("Slot booked successfully!");
      fetchAvailabilitySlots(acceptedProject.mentor_sno);
      loadMeetings();
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to book slot");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleProjectSubmit = async (e) => {
    e.preventDefault();
    if (!projectForm.mentor_id || !projectForm.title) {
      setError("Please select a mentor and provide project title");
      return;
    }

    try {
      await api.post("/projects", projectForm, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      // Also create mentor request
      await api.post("/mentor-requests", {
        mentor_id: projectForm.mentor_id,
        project_title: projectForm.title,
        student_name: student?.studentname,
        student_email: student?.Email
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });

      setSuccess("Project submitted and request sent to mentor!");
      loadProjects();
      setProjectForm({
        mentor_id: "",
        title: "",
        description: "",
        objectives: "",
        timeline: "",
        resources: ""
      });
      setTimeout(() => setSuccess(""), 3000);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to submit project");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleMentorCardClick = (mentorId) => {
    setActiveTab("project");
    setProjectForm({ ...projectForm, mentor_id: mentorId.toString() });
  };

  const canRequest = (mentor) => !currentProject && mentor.active_projects < mentor.max_projects;

  const logout = () => {
    localStorage.clear();
    navigate("/login");
  };

  if (loading) return <div className="student-dashboard"><p>Loading...</p></div>;
  if (error && !student) return <div className="student-dashboard"><p className="error-banner">{error}</p></div>;
  if (!student) return <div className="student-dashboard"><p>No student data found</p></div>;

  return (
    <div className="student-dashboard">
      <div className="dashboard-header">
        <h1>Student Dashboard</h1>
        <button onClick={logout} className="logout-btn">Logout</button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {success && <div className="success-banner">{success}</div>}

      <div className="tab-container">
        <button
          className={`tab ${activeTab === "overview" ? "active" : ""}`}
          onClick={() => setActiveTab("overview")}
        >
          Overview
        </button>
        <button
          className={`tab ${activeTab === "mentors" ? "active" : ""}`}
          onClick={() => setActiveTab("mentors")}
        >
          Mentors
        </button>
        <button
          className={`tab ${activeTab === "project" ? "active" : ""}`}
          onClick={() => setActiveTab("project")}
        >
          Project
        </button>
      </div>

      {invitations.map((invitation) => (
        <div key={invitation.project_id} className="info-card invitation">
          <p>
            <strong>{invitation.student_name}</strong> invites you to the project <strong>{invitation.title}</strong> (mentor: {invitation.mentor_name}).
          </p>
          <button className="review-btn" onClick={() => answerInvitation(invitation, true)}>Accept</button>{" "}
          <button className="review-btn" onClick={() => answerInvitation(invitation, false)}>Decline</button>
        </div>
      ))}

      <div className="tab-content">
        {activeTab === "overview" && (
          <div className="overview-tab">
            <h2 className="welcome-title">Welcome, {student.studentname || student.Email}!</h2>
            
            <div className="info-card my-mentor">
              <h3>My Mentor</h3>
              {myMentor ? (
                <>
                  <p><strong>{myMentor.facultyname}</strong></p>
                  <p><strong>Email:</strong> {myMentor.Email}</p>
                  <p><strong>Specializations:</strong> {myMentor.specialization || "N/A"}</p>
                  <p><strong>Project:</strong> {acceptedProject.title}</p>
                </>
              ) : (
                <p>
                  {projects.some(p => p.status === "pending")
                    ? "Your request is waiting for a mentor to accept it."
                    : "You don't have a mentor yet. Send a request from the Project tab."}
                </p>
              )}
            </div>

            <div className="info-card">
              <h3>My Meetings</h3>
              {upcoming.length === 0 ? (
                <p>No meetings booked yet.</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Mentor</th>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Location</th>
                      <th>Booked by</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {upcoming.map(m => (
                      <tr key={m.id}>
                        <td>{m.mentor_name}</td>
                        <td>{formatDate(m.meeting_date)}</td>
                        <td>{formatTime(m.meeting_time)}</td>
                        <td>{m.location || "-"}</td>
                        <td>{m.student_id === Number(userId) ? "You" : m.student_name}</td>
                        <td><button onClick={() => cancelMeeting(m.id)} className="review-btn">Cancel</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="grid-2">
              <div className="info-card">
                <h3>Book a Meeting Slot</h3>
                {acceptedProject ? (
                  <p>With your mentor, <strong>{acceptedProject.mentor_name}</strong>. Your group gets one meeting per week, and everyone sees it under My Meetings. A mentor takes at most 7 meetings per week with each semester.</p>
                ) : (
                  <p>You can book a meeting once a mentor has accepted your project.</p>
                )}

                {acceptedProject && <SlotPicker slots={availabilitySlots} onBook={bookSlot} />}
              </div>

              <div className="info-card">
                <h3>Upload Report</h3>
                <StudentUpload
                  plan={reportPlan}
                  onUploaded={() => {
                    showSuccess("Report uploaded successfully!");
                    loadReports();
                  }}
                  onError={(message) => {
                    showError(message);
                    loadReports(); // a classmate may have uploaded something
                  }}
                />
              </div>
            </div>

            <div className="info-card">
              <h3>My Reports</h3>
              {reports.length === 0 ? (
                <p>No reports uploaded yet.</p>
              ) : (
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Semester</th>
                      <th>Report</th>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th>Feedback</th>
                      <th>Signatures</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map(r => (
                      <tr key={r.id}>
                        <td>{r.title}</td>
                        <td>{r.semester || "-"}</td>
                        <td>{reportLabel(r)}</td>
                        <td>{new Date(r.submitted_at).toLocaleDateString()}</td>
                        <td>{r.status}</td>
                        <td className="long-text">{r.feedback || "-"}</td>
                        <td><Signatures report={r} /></td>
                        <td className="report-actions">
                          <button onClick={() => handleOpenReport(r)} className="review-btn">View</button>
                          {r.student_id === Number(userId) && r.status === "submitted" && !r.mentor_signed_at && !r.hod_signed_at && !r.is_archived && (
                            <button onClick={() => removeReport(r)} className="review-btn">Remove</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {activeTab === "mentors" && (
          <div className="mentors-tab">
            <h2 className="section-title">Available Mentors</h2>
            <p className="empty-note">Free slots and projects are counted for your own semester ({student?.semester}).</p>
            {mentors.length === 0 ? (
              <p className="empty">No mentors available at the moment.</p>
            ) : (
              <div className="mentors-grid">
                {mentors.map(m => (
                  <div
                    key={m.sno}
                    className="mentor-card"
                    onClick={() => canRequest(m) && handleMentorCardClick(m.sno)}
                  >
                    <h4>{m.facultyname}</h4>
                    <p><strong>Specializations:</strong> {m.specialization || "N/A"}</p>
                    <p><strong>Email:</strong> {m.Email}</p>
                    <p><strong>Free slots {weekName()}:</strong> {m.free_slots}</p>
                    <p><strong>Projects:</strong> {m.active_projects} / {m.max_projects}</p>
                    <button className="request-btn" disabled={!canRequest(m)}>
                      {currentProject?.mentor_sno === m.sno
                        ? (myMentor ? "Your Mentor" : "Request Sent")
                        : m.active_projects >= m.max_projects ? "Mentor Is Full" : "Request This Mentor"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "project" && (
          <div className="project-tab">
            {currentProject && (
              <div className="info-card">
                <h3>{currentProject.title}</h3>
                <p><strong>Mentor:</strong> {currentProject.mentor_name}</p>
                <p>
                  <strong>Status:</strong>{" "}
                  <span className={`status-${currentProject.status}`}>
                    {currentProject.status === "active" ? "accepted" : "waiting for the mentor"}
                  </span>
                </p>
                {currentProject.description && <p className="long-text"><strong>Description:</strong> {currentProject.description}</p>}
                {currentProject.objectives && <p className="long-text"><strong>Objectives:</strong> {currentProject.objectives}</p>}
                {currentProject.timeline && <p><strong>Timeline:</strong> {currentProject.timeline}</p>}
                {currentProject.resources && <p className="long-text"><strong>Resources:</strong> {currentProject.resources}</p>}

                <form onSubmit={sendProjectUpdate} className="upload-form-vertical">
                  <h3>Add to Your Project</h3>
                  <textarea
                    value={projectUpdate}
                    onChange={(e) => setProjectUpdate(e.target.value)}
                    placeholder="Write what you want to add or change. Your mentor will see it with today's date."
                    rows="4"
                    maxLength="2000"
                    required
                  />
                  <button type="submit" className="upload-btn" disabled={!projectUpdate.trim()}>Send to Mentor</button>
                </form>

                {currentProject.status === "pending" && currentProject.student_id === Number(userId) && !hasGroup && (
                  <p>
                    Want to ask another mentor instead?{" "}
                    <button onClick={withdrawProject} className="review-btn">Withdraw Project</button>
                  </p>
                )}
              </div>
            )}

            {currentProject && (
              <StudentGroup
                project={currentProject}
                userId={Number(userId)}
                onChanged={(message) => {
                  showSuccess(message);
                  loadProjects();
                  loadReports();
                }}
                onError={showError}
              />
            )}

            {pastProjects.length > 0 && (
              <div className="info-card">
                <h3>Earlier Projects</h3>
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Mentor</th>
                      <th>Sent</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pastProjects.map(p => (
                      <tr key={p.id}>
                        <td>{p.title}</td>
                        <td>{p.mentor_name}</td>
                        <td>{new Date(p.created_at).toLocaleDateString()}</td>
                        <td><span className={`status-${p.status}`}>{p.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!currentProject && (
            <>
            <h2 className="section-title">Submit Project Request</h2>
            <p className="empty-note">You can have one project per semester. After sending it, you can invite up to 2 classmates to your group.</p>
            <form onSubmit={handleProjectSubmit} className="project-form">
              <label>
                Select Mentor *
                <select
                  value={projectForm.mentor_id}
                  onChange={(e) => setProjectForm({ ...projectForm, mentor_id: e.target.value })}
                  required
                >
                  <option value="">Choose a mentor</option>
                  {mentors.map(m => (
                    <option key={m.sno} value={m.sno} disabled={m.active_projects >= m.max_projects}>
                      {m.facultyname}{m.active_projects >= m.max_projects ? " (full)" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Project Title *
                <input
                  type="text"
                  value={projectForm.title}
                  onChange={(e) => setProjectForm({ ...projectForm, title: e.target.value })}
                  placeholder="Enter project title"
                  required
                />
              </label>

              <label>
                Description
                <textarea
                  value={projectForm.description}
                  onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })}
                  placeholder="Describe your project"
                  rows="4"
                />
              </label>

              <label>
                Objectives
                <textarea
                  value={projectForm.objectives}
                  onChange={(e) => setProjectForm({ ...projectForm, objectives: e.target.value })}
                  placeholder="Project objectives"
                  rows="3"
                />
              </label>

              <label>
                Timeline
                <input
                  type="text"
                  value={projectForm.timeline}
                  onChange={(e) => setProjectForm({ ...projectForm, timeline: e.target.value })}
                  placeholder="Project timeline"
                />
              </label>

              <label>
                Resources
                <textarea
                  value={projectForm.resources}
                  onChange={(e) => setProjectForm({ ...projectForm, resources: e.target.value })}
                  placeholder="Required resources"
                  rows="2"
                />
              </label>

              <button type="submit" className="submit-btn">Submit Project Request</button>
            </form>
            </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
