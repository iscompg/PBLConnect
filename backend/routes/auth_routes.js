import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { query } from "../db.js";
import { SECRET } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../utils/helpers.js";

const router = express.Router();

// ✅ VALIDATION FUNCTIONS
function validateEmail(email) {
  // Check if email format is valid
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function validatePassword(password) {
  // Password must be at least 8 characters
  // Must contain: 1 uppercase, 1 lowercase, 1 number
  if (password.length < 8) {
    return { valid: false, message: "Password must be at least 8 characters" };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: "Password must contain at least one uppercase letter" };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: "Password must contain at least one lowercase letter" };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: "Password must contain at least one number" };
  }
  return { valid: true };
}

// Register (activate existing user)
router.post("/register", asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new HttpError(400, "Email and password required");
  }
  if (!validateEmail(email)) throw new HttpError(400, "Invalid email address");
  const check = validatePassword(password);
  if (!check.valid) throw new HttpError(400, check.message);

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

  const token = jwt.sign(
    { id: user.id, role: user.role, email: user.email },
    SECRET,
    { expiresIn: "1h" }
  );

  res.json({ token, userId: user.id, role: user.role });
}));

export default router;
