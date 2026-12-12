import mysql from "mysql2";
import dotenv from "dotenv";
dotenv.config();

// A pool replaces dropped connections by itself and gives every transaction
// its own connection, so concurrent requests cannot end up in the same one.
const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASS || "",
  database: process.env.DB_NAME || "mentor_scheduling",
  port: process.env.DB_PORT || 3306,
  connectionLimit: 10,
  // Return DATE columns as 'YYYY-MM-DD' so they don't shift a day in UTC JSON
  dateStrings: ["DATE"],
  // Treat objects sent in a request body as text, never as SQL fragments
  stringifyObjects: true,
});

db.query("SELECT 1", (err) => {
  if (err) {
    console.error("❌ MySQL connection failed:", err.message);
    console.error("Please check your database configuration in .env file");
  } else {
    console.log("✅ Connected to MySQL database");
  }
});

// Promise version of db.query; resolves to the rows (or the result object)
export const query = async (sql, params) => {
  const [result] = await db.promise().query(sql, params);
  return result;
};

// Runs work(query) in a transaction: commits if it resolves, rolls back if it throws
export const withTransaction = async (work) => {
  const conn = await db.promise().getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(async (sql, params) => (await conn.query(sql, params))[0]);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

export default db;
