import { query } from "../db.js";

// An error whose message is safe to show to the user
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Sends rejected promises to the error handler instead of crashing the process
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// The frontend identifies mentors by aiml_mentors.sno, while every mentor_id
// column holds users.id. Returns the users.id, or throws 404.
export const mentorUserIdFromSno = async (sno) => {
  const rows = await query(
    `SELECT u.id FROM aiml_mentors m
     JOIN users u ON u.email = m.Email AND u.role = 'mentor'
     WHERE m.sno = ?`,
    [sno]
  );
  if (rows.length === 0) throw new HttpError(404, "Mentor not found");
  return rows[0].id;
};

// For /mentor/:mentorId lists: the mentor themselves, or a coordinator
export const requireOwnMentorId = async (req) => {
  const { id, role } = req.user;
  if (role === "student") throw new HttpError(403, "Unauthorized");
  const mentorUserId = await mentorUserIdFromSno(req.params.mentorId);
  if (role === "mentor" && mentorUserId !== id) throw new HttpError(403, "Unauthorized");
  return mentorUserId;
};

// For /student/:studentId lists (studentId is users.id): students may only ask
// for themselves. Mentors pass, so the query must limit rows to that mentor.
export const requireStudentAccess = (req) => {
  const studentId = Number(req.params.studentId);
  if (req.user.role === "student" && studentId !== req.user.id) {
    throw new HttpError(403, "Unauthorized");
  }
  return studentId;
};

// Builds "a = ?, b = ?" from only the allowed fields that were actually sent,
// so a partial update does not blank the other columns
export const buildUpdate = (body, allowed) => {
  const fields = allowed.filter((f) => body[f] !== undefined);
  return { sets: fields.map((f) => `${f} = ?`), params: fields.map((f) => body[f]) };
};

export const requireOneOf = (value, allowed, name) => {
  if (!allowed.includes(value)) {
    throw new HttpError(400, `Invalid ${name}. Must be one of: ${allowed.join(", ")}`);
  }
};
