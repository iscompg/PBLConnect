import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

// No fallback: a default secret would let anyone forge tokens
export const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error("JWT_SECRET is not set. Add it to backend/.env");
if (SECRET.length < 32) {
  console.warn("⚠️  JWT_SECRET is weak. Use a long random value in backend/.env");
}

export const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Access token required" });

  jwt.verify(token, SECRET, (err, user) => {
    if (err) {
      console.error("JWT verification failed:", err.message);
      return res.status(403).json({ error: "Invalid token" });
    }
    req.user = user;
    next();
  });
};

export const authorizeRole = (roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: "Unauthorized" });
  }
  next();
};
