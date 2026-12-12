// Makes accounts like new again after testing: deletes everything they created
// and deactivates them, so they can be registered again.
//
//   npm run reset-account -- someone@example.com            shows what would be deleted
//   npm run reset-account -- someone@example.com --yes      deletes it
//
// Several emails can be given at once.
import path from "path";
import { unlink } from "fs/promises";
import { fileURLToPath } from "url";
import db, { query, withTransaction } from "../db.js";

const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads");
const args = process.argv.slice(2);
const confirmed = args.includes("--yes");
const emails = args.filter((arg) => !arg.startsWith("--"));

const reset = async (email) => {
  const [user] = await query("SELECT id, role FROM users WHERE email = ?", [email]);
  if (!user) return console.log(`${email}: no such account`);
  if (!["student", "mentor"].includes(user.role)) return console.log(`${email}: only students and mentors can be reset`);

  const column = user.role === "mentor" ? "mentor_id" : "student_id";
  const tables = ["projects", "mentor_requests", "meetings", "reports"];
  if (user.role === "mentor") tables.push("availability");

  const counts = [];
  for (const table of tables) {
    const [{ n }] = await query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [user.id]);
    counts.push(`${n} ${table}`);
  }
  console.log(`${email} (${user.role}): ${counts.join(", ")}${confirmed ? "" : "  [nothing deleted yet]"}`);
  if (!confirmed) return;

  const files = await query(`SELECT file_path FROM reports WHERE ${column} = ? AND file_path IS NOT NULL`, [user.id]);
  await withTransaction(async (tx) => {
    // Open the slots this student had booked
    await tx(
      `UPDATE availability a JOIN meetings mt ON mt.mentor_id = a.mentor_id AND mt.meeting_time = a.start_time
         AND DAYNAME(mt.meeting_date) = a.day AND mt.status = 'scheduled'
       SET a.status = 'free' WHERE mt.${column} = ?`,
      [user.id]
    );
    for (const table of tables) await tx(`DELETE FROM ${table} WHERE ${column} = ?`, [user.id]);
    await tx("UPDATE users SET password = NULL, is_activated = 0 WHERE id = ?", [user.id]);
  });
  for (const { file_path } of files) await unlink(path.join(UPLOAD_DIR, path.basename(file_path))).catch(() => {});
  console.log("  done: the account can be activated again on the Register page");
};

try {
  if (emails.length === 0) console.log("Usage: npm run reset-account -- email [more emails] [--yes]");
  for (const email of emails) await reset(email);
  if (emails.length > 0 && !confirmed) console.log("\nAdd --yes to really delete this.");
} catch (err) {
  console.error("Reset failed:", err.message);
  process.exitCode = 1;
} finally {
  db.end();
}
