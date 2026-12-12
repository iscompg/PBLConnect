import nodemailer from "nodemailer";

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;

const transport =
  SMTP_HOST && SMTP_USER && SMTP_PASS
    ? nodemailer.createTransport({
        host: SMTP_HOST,
        port: Number(SMTP_PORT) || 587,
        secure: Number(SMTP_PORT) === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
      })
    : null;

// Without SMTP settings the email is printed in the backend terminal, so the
// feature can be tried on a developer's computer.
export const sendMail = async ({ to, subject, text }) => {
  // The made-up test accounts have no mailbox either (see scripts/test-accounts.js)
  if (!transport || to.endsWith("@example.com")) {
    console.log(`\n📧 Not sent as an email. Message for ${to}:\n${text}\n`);
    return;
  }
  await transport.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text });
};
