import { createTransport } from 'nodemailer';
import type { Config } from '../config.ts';

/** Safe to show and to store: never contains an address or a credential. */
export class ChannelError extends Error {}
export interface Outgoing {
  subject: string;
  lines: string[];
  link: string;
  /** Missing on codes, which are not reminders. */
  stop?: string;
}
export type Sender = (to: string, message: Outgoing) => Promise<void>;

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export function email(config: Config): Sender | null {
  if (!config.SMTP_URL || !config.MAIL_FROM) return null;
  const transport = createTransport({ url: config.SMTP_URL, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as Parameters<typeof createTransport>[0]);
  return async (to, m) => {
    const text = [...m.lines, `Open DoneLoop: ${m.link}`, ...(m.stop ? [`Stop these reminders: ${m.stop}`] : [])].join('\n\n');
    const html = `<div style="font:16px/1.5 sans-serif;color:#15171C;max-width:560px">${m.lines.map((l) => `<p>${escape(l)}</p>`).join('')}<p><a href="${escape(m.link)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#1F4FD0;color:#fff;text-decoration:none">Open DoneLoop</a></p>${m.stop ? `<p style="font-size:14px;color:#555962"><a href="${escape(m.stop)}" style="color:#555962">Stop these reminders</a></p>` : ''}</div>`;
    try {
      await transport.sendMail({ from: config.MAIL_FROM, to, subject: m.subject, text, html });
    } catch (e) {
      const code = (e as { code?: string }).code;
      throw new ChannelError(code === 'EAUTH' ? 'The mail server refused the sign-in.' : 'The mail server did not accept the message.');
    }
  };
}

const WHY: Record<number, string> = {
  63015: 'This number has not joined the WhatsApp sandbox yet, or its three days have run out.',
  63016: 'WhatsApp only allows this within 24 hours of your last message. An approved template is needed.',
  20003: 'Twilio refused the sign-in.',
};
export function whatsapp(config: Config, fetcher: typeof fetch): Sender | null {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_WHATSAPP_FROM: from, TWILIO_CONTENT_SID: template } = config;
  if (!sid || !token || !from) return null;
  const address = (n: string) => (n.startsWith('whatsapp:') ? n : `whatsapp:${n}`);
  return async (to, m) => {
    const form = new URLSearchParams({ From: address(from), To: address(to) });
    // A template variable may not contain line breaks. Codes go out as plain text, since the learner has just written to us.
    if (template && m.stop) {
      form.set('ContentSid', template);
      form.set('ContentVariables', JSON.stringify({ 1: `${m.lines.join(' ')} ${m.link}` }));
    } else form.set('Body', [...m.lines, m.link, ...(m.stop ? [`Stop: ${m.stop}`] : [])].join('\n\n').slice(0, 1500));
    let res: Response;
    try {
      res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST', body: form, signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      });
    } catch {
      throw new ChannelError('Could not reach Twilio.');
    }
    if (res.ok) return;
    const code = Number(((await res.json().catch(() => null)) as { code?: number } | null)?.code);
    throw new ChannelError(WHY[code] ?? `Twilio refused the message${code ? ` (code ${code})` : ''}.`);
  };
}
