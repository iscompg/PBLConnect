import path from "path";
import { mkdirSync } from "fs";
import { unlink } from "fs/promises";
import { fileURLToPath } from "url";

// Absolute path, so uploads work whichever folder the server is started from
export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads");
mkdirSync(UPLOAD_DIR, { recursive: true });

// The full path of a reports.file_path
export const uploadPath = (filePath) => path.join(UPLOAD_DIR, path.basename(filePath));

export const removeUpload = (filePath) =>
  unlink(uploadPath(filePath)).catch((err) => console.error("Could not delete file:", err.message));
