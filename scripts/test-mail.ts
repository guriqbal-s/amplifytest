/**
 * Check the SMTP (Resend) settings and optionally send a test email.
 *   npm run mail:test                     # verify login only
 *   npm run mail:test -- you@example.com  # also send a test message
 */
import { layout, mailEnabled, sendMail, verifyMail } from '../lib/mail';

async function main() {
  if (!mailEnabled()) {
    console.error('RESEND_API_KEY (or SMTP_PASS) and MAIL_FROM must be set in .env.local');
    process.exit(1);
  }
  console.log(`• SMTP ${process.env.SMTP_HOST || 'smtp.resend.com'}:${process.env.SMTP_PORT || 465} as ${process.env.SMTP_USER || 'resend'}`);
  await verifyMail();
  console.log('• Login OK');
  const to = process.argv[2];
  if (!to) return console.log('  (pass an email address to send a test message)');
  await sendMail({
    to,
    subject: 'AmpAtlas test email',
    text: 'If you can read this, AmpAtlas email via Resend works.',
    html: layout('Email works', '<p style="font-size:14px">If you can read this, AmpAtlas email via Resend works.</p>', 'Sent by scripts/test-mail.ts'),
  });
  console.log(`• Test email sent to ${to} from ${process.env.MAIL_FROM}`);
}

main().catch((e) => {
  console.error('✗', e.message ?? e);
  process.exit(1);
});
