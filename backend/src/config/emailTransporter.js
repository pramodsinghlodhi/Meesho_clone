import nodemailer from "nodemailer";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envCandidates = [
  path.resolve(__dirname, "../../.env"),
  path.resolve(__dirname, "../../../.env"),
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "Meesho_clone/backend/.env")
];

for (const p of envCandidates) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}
dotenv.config();

const smtpUser = process.env.SMTP_USER?.trim();
const smtpPass = process.env.SMTP_PASS?.trim();
const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
const smtpPort = Number(process.env.SMTP_PORT) || 465;

const hasSmtpConfig = Boolean(smtpUser && smtpPass);

let realTransporter = null;
if (hasSmtpConfig) {
  try {
    const isGmail = smtpHost.includes('gmail.com');
    if (isGmail) {
      realTransporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: smtpUser,
          pass: smtpPass
        },
        pool: false,
        connectionTimeout: 10000,
        greetingTimeout: 5000,
        socketTimeout: 15000
      });
    } else {
      realTransporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass
        },
        pool: false,
        connectionTimeout: 10000,
        greetingTimeout: 5000,
        socketTimeout: 15000
      });
    }
    console.log("📧 Email transporter configured.");
  } catch (err) {
    console.warn("⚠️ Email Transporter Init Warning:", err.message);
  }
} else {
  console.warn("⚠️ SMTP credentials not configured in environment (SMTP_USER/SMTP_PASS). Email delivery will be disabled.");
}

export function buildResendPayload({ from, to, subject, html, text }) {
  const defaultFrom = process.env.EMAIL_FROM || (smtpUser ? `"MShoppy" <${smtpUser}>` : 'MShoppy <onboarding@resend.dev>');
  let toArray = [];
  if (Array.isArray(to)) {
    toArray = to.map((item) => String(item).trim()).filter(Boolean);
  } else if (typeof to === 'string' && to.trim()) {
    toArray = to.split(',').map((item) => item.trim()).filter(Boolean);
  }

  const payload = {
    from: from || defaultFrom,
    to: toArray,
    subject: String(subject || ''),
  };

  if (html !== undefined && html !== null) {
    payload.html = html;
  }
  if (text !== undefined && text !== null) {
    payload.text = text;
  }

  return payload;
}

export const transporter = {
  sendMail: async (options = {}) => {
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    if (resendApiKey) {
      const payload = buildResendPayload(options);
      if (Array.isArray(options.attachments) && options.attachments.length > 0) {
        payload.attachments = options.attachments.map((att) => ({
          filename: att.filename,
          content: Buffer.isBuffer(att.content) ? att.content.toString('base64') : att.content,
        }));
      }

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = data?.message || data?.error || `Resend API error (${response.status})`;
        console.error("❌ Resend Send Mail Error:", message);
        throw new Error(message);
      }

      return { messageId: data.id, provider: 'resend' };
    }

    if (realTransporter) {
      try {
        if (!options.from) {
          options.from = process.env.EMAIL_FROM || `"MShoppy" <${smtpUser}>`;
        }
        return await realTransporter.sendMail(options);
      } catch (err) {
        console.error("❌ SMTP Send Mail Error:", err.message);
        throw err;
      }
    }
    console.error(`❌ [Email Delivery Blocked] Cannot send email to ${options?.to}: SMTP credentials not configured.`);
    return { success: false, error: 'SMTP credentials not configured in server environment.', skipped: true };
  }
};

export default transporter;
