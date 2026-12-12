import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { query } from "../db.js";
import { SECRET } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";
import { sendMail } from "../utils/mailer.js";
import { passwordProblem } from "../utils/password.js";
import { ARCHIVED } from "../utils/semester.js";

const router = express.Router();

// ✅ VALIDATION FUNCTIONS
function validateEmail(email) {
  // Check if email format is valid
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Register (activate existing user)
router.post("/register", asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new HttpError(400, "Email and password required");
  }
  if (!validateEmail(email)) throw new HttpError(400, "Invalid email address");
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem);

  const users = await query("SELECT id, is_activated FROM users WHERE email = ?", [email]);
  if (users.length === 0) throw new HttpError(404, "User not found. Contact admin.");

  // Only accounts that are not active yet: otherwise anyone could reset
  // another user's password just by knowing their email.
  const alreadyActive = new HttpError(409, "Account is already activated. Please log in.");
  if (users[0].is_activated) throw alreadyActive;

  const hashed = await bcrypt.hash(password, 10);
  const result = await query(
    "UPDATE users SET password = ?, is_activated = 1 WHERE id = ? AND is_activated = 0",
    [hashed, users[0].id]
  );
  if (result.affectedRows === 0) throw alreadyActive;

  res.json({ message: "Account activated successfully" });
}));

// Login
router.post("/login", asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new HttpError(400, "Email and password required");
  }

  const [user] = await query("SELECT * FROM users WHERE email = ?", [email]);
  if (!user) throw new HttpError(401, "Invalid credentials");
  if (!user.is_activated || !user.password) throw new HttpError(403, "Account not activated");

  const match = await bcrypt.compare(password, user.password);
  if (!match) throw new HttpError(401, "Invalid credentials");

  if (user.role === "student") {
    const [student] = await query("SELECT semester FROM aiml_students WHERE Email = ?", [user.email]);
    if (student?.semester === ARCHIVED) {
      throw new HttpError(403, "You have completed PBL and your records are archived. Contact the coordinator if you need them.");
    }
  }

  const token = jwt.sign(
    { id: user.id, role: user.role, email: user.email },
    SECRET,
    { expiresIn: "1h" }
  );

  res.json({ token, userId: user.id, role: user.role });
}));

// Forgot password: emails a reset link that works once, for 15 minutes.
// Signing with the current password hash makes the link invalid after use.
const resetSecret = (user) => `${SECRET}:reset:${user.password}`;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
const RESEND_AFTER = 60 * 1000;
const lastSent = new Map(); // user id -> time, so nobody's inbox can be flooded

router.post("/forgot-password", asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (typeof email !== "string" || !validateEmail(email)) throw new HttpError(400, "Enter a valid email address");

  const [user] = await query("SELECT id, email, password FROM users WHERE email = ? AND is_activated = 1", [email]);
  if (user?.password && Date.now() - (lastSent.get(user.id) || 0) > RESEND_AFTER) {
    lastSent.set(user.id, Date.now());
    const token = jwt.sign({ id: user.id }, resetSecret(user), { expiresIn: "15m" });
    // Not awaited: the answer must not reveal whether the account exists
    sendMail({
      to: user.email,
      subject: "PBLConnect: reset your password",
      text: `Open this link to choose a new password. It works for 15 minutes:\n\n${FRONTEND_URL}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this email.`,
    }).catch((err) => {
      lastSent.delete(user.id);
      console.error("Could not send the password reset email:", err.message);
    });
  }
  res.json({ message: "If this account is active, a reset link has been sent to its email." });
}));

router.post("/reset-password", asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  if (typeof token !== "string" || typeof password !== "string") throw new HttpError(400, "Token and password required");
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem);

  const badLink = new HttpError(400, "This link is invalid or has expired. Please request a new one.");
  const [user] = await query("SELECT id, password FROM users WHERE id = ? AND is_activated = 1", [Number(jwt.decode(token)?.id) || 0]);
  if (!user?.password) throw badLink;
  try {
    jwt.verify(token, resetSecret(user));
  } catch {
    throw badLink;
  }

  // Comparing the old hash makes sure a link used twice at once only works once
  const result = await query(
    "UPDATE users SET password = ? WHERE id = ? AND password = ?",
    [await bcrypt.hash(password, 10), user.id, user.password]
  );
  if (result.affectedRows === 0) throw badLink;
  res.json({ message: "Password changed successfully. You can log in now." });
}));

export default router;
