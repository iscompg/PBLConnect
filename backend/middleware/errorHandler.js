import multer from "multer";

// Final error handler. Always answers in JSON with both keys, because the
// frontend reads `error` in some places and `message` in others.
export default function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  let status = err.status || 500;
  let message = status < 500 ? err.message : "Internal server error";

  if (err instanceof multer.MulterError) {
    status = 400;
    message =
      err.code === "LIMIT_FILE_SIZE"
        ? "File is too large (maximum 10 MB)"
        : "Invalid upload. Send one file in the 'report' field";
  } else if (err.type === "entity.parse.failed") {
    message = "Invalid JSON in request body";
  } else if (err.code === "ER_DATA_TOO_LONG") {
    status = 400;
    message = "One of the fields is too long";
  } else if (err.code === "ER_TRUNCATED_WRONG_VALUE" || err.code === "ER_WRONG_VALUE") {
    status = 400;
    message = "Invalid date or time";
  }

  if (status >= 500) console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(status).json({ error: message, message });
}
