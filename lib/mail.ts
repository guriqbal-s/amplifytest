/**
 * Outgoing email over SMTP. Defaults to Resend (free tier: 3,000 emails/month, 100/day):
 * host smtp.resend.com, username "resend", password = a Resend API key (re_…).
 * The same values go into Supabase → Authentication → Emails → SMTP Settings, so sign-up
 * confirmations and password resets are sent by Resend as well.
 * Any other SMTP provider works by setting SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS.
 * Server-only. Without a key, mail is skipped (logged, never thrown).
 */
import nodemailer, { type Transporter } from 'nodemailer';

let transport: Transporter | null | undefined;

const smtpPass = () => process.env.SMTP_PASS || process.env.RESEND_API_KEY || '';

export const mailEnabled = () => Boolean(smtpPass() && process.env.MAIL_FROM);

function getTransport(): Transporter | null {
  if (transport !== undefined) return transport;
  if (!mailEnabled()) return (transport = null);
  const port = Number(process.env.SMTP_PORT || 465);
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.resend.com',
    port,
    secure: port === 465 || port === 2465, // implicit TLS; 587/2587 use STARTTLS
    auth: { user: process.env.SMTP_USER || 'resend', pass: smtpPass() },
  });
  return transport;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendMail(m: Mail): Promise<boolean> {
  const t = getTransport();
  if (!t) {
    console.warn(`[mail] SMTP not configured; skipped "${m.subject}"`);
    return false;
  }
  await t.sendMail({ from: process.env.MAIL_FROM, replyTo: process.env.MAIL_REPLY_TO || undefined, ...m });
  return true;
}

/** Checks the SMTP login without sending anything (used by scripts/test-mail). */
export async function verifyMail(): Promise<boolean> {
  const t = getTransport();
  return t ? t.verify() : false;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Minimal, client-safe HTML wrapper matching the app's ink/paper style. */
export function layout(title: string, bodyHtml: string, footerHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#FAFAFA;font-family:Inter,Segoe UI,Arial,sans-serif;color:#09090B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #e4e4e7;border-radius:16px">
<tr><td style="padding:24px 28px">
<div style="font:600 12px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em">AMPATLAS</div>
<h1 style="font-size:20px;margin:18px 0 8px">${esc(title)}</h1>
${bodyHtml}
</td></tr></table>
<p style="max-width:520px;font-size:11px;color:#71717a;margin:14px auto 0">${footerHtml}</p>
</td></tr></table></body></html>`;
}

export { esc };
