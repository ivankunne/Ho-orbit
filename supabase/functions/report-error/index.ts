// Edge Function: report-error
//
// De app meldt hier fouten die een gebruiker tegenkomt (crash, mislukte
// actie, aanmeldprobleem). Opslaan in public.client_errors en admins
// waarschuwen met push + e-mail.
//
// Body: { source: string, message: string, detail?: string, url?: string }
//
// verify_jwt staat uit: juist bij aanmelden/inloggen is er nog geen sessie.
// Daarom zelf begrenzen:
//   - per IP max 20 meldingen per 10 minuten (de rest wordt genegeerd)
//   - dezelfde fout (fingerprint) geeft hooguit één waarschuwing per uur
//   - in totaal hooguit 10 waarschuwingen per uur
//
// Deploy:  supabase functions deploy report-error --no-verify-jwt
// Secrets: RESEND_API_KEY, SITE_URL, VAPID_* (bestaand) en
//          ERROR_NOTIFY_EMAILS — kommagescheiden; alléén deze adressen krijgen
//          de foutmails (niet de admin-accounts). Leeg → ADMIN_NOTIFY_EMAILS.
//          Push gaat wel naar alle admins.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { sendEmail } from '../_shared/resend.ts';
import { clientErrorEmail } from '../_shared/emails.ts';
import { sendPushToUser } from '../_shared/push.ts';
import { EXTRA_ADMIN_EMAILS, NO_MAILBOX } from '../_shared/adminEmails.ts';

const MAX_PER_IP = 20;            // per 10 minuten
const ALERT_EVERY_MIN = 60;       // zelfde fout: hooguit één waarschuwing per uur
const MAX_ALERTS_PER_HOUR = 10;   // alle fouten samen
const KEEP_DAYS = 90;

const parseEmails = (v: string | undefined) => (v ?? '')
  .split(',').map((e) => e.trim().toLowerCase())
  .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !NO_MAILBOX.has(e));
const ERROR_EMAILS = (() => {
  const own = parseEmails(Deno.env.get('ERROR_NOTIFY_EMAILS'));
  return own.length ? own : EXTRA_ADMIN_EMAILS;
})();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const text = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
};

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Dezelfde fout met een ander id/getal erin telt als dezelfde fout.
const normalize = (s: string) =>
  s.toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/\d+/g, '<n>')
    .slice(0, 200);

function deviceOf(ua: string | null): string {
  if (!ua) return 'onbekend';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows' : 'overig';
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'overig';
  return `${browser} op ${os}${/Mobi|Android|iPhone/.test(ua) ? ' (mobiel)' : ''}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) return json({ error: 'Server not configured' }, 500);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  let p: Record<string, unknown>;
  try { p = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

  const source = text(p.source, 40);
  const message = text(p.message, 500);
  if (!source || !message) return json({ error: 'source and message are required' }, 400);
  const detail = text(p.detail, 4000);
  const url = text(p.url, 500);
  const user_agent = text(req.headers.get('user-agent'), 400);

  // Spamlimiet per IP.
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const ip_hash = ip ? await sha256(`report-error:${ip}`) : null;
  if (ip_hash) {
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count } = await admin.from('client_errors')
      .select('id', { count: 'exact', head: true }).eq('ip_hash', ip_hash).gte('created_at', since);
    if ((count ?? 0) >= MAX_PER_IP) return json({ ok: true, skipped: 'rate_limited' });
  }

  // Ingelogd? Dan weten we wie. Zonder sessie stuurt de app de anon key mee;
  // getUser faalt dan gewoon en blijft user_id leeg.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  let user_id: string | null = null;
  let who = 'een niet-ingelogde bezoeker';
  if (token) {
    const { data } = await admin.auth.getUser(token);
    if (data?.user) {
      user_id = data.user.id;
      const { data: prof } = await admin.from('profiles').select('username').eq('id', user_id).maybeSingle();
      who = prof?.username ? `@${prof.username}` : 'een ingelogde gebruiker';
    }
  }

  const fingerprint = await sha256(`${source}:${normalize(message)}`);

  // Waarschuwen? Niet als dezelfde fout het afgelopen uur al gemeld is, of als
  // er dit uur al te veel waarschuwingen uit zijn.
  const hourAgo = new Date(Date.now() - ALERT_EVERY_MIN * 60_000).toISOString();
  const [{ count: sameRecent }, { count: alertsRecent }] = await Promise.all([
    admin.from('client_errors').select('id', { count: 'exact', head: true })
      .eq('fingerprint', fingerprint).eq('alerted', true).gte('created_at', hourAgo),
    admin.from('client_errors').select('id', { count: 'exact', head: true })
      .eq('alerted', true).gte('created_at', hourAgo),
  ]);
  const alert = (sameRecent ?? 0) === 0 && (alertsRecent ?? 0) < MAX_ALERTS_PER_HOUR;

  const { error: insertError } = await admin.from('client_errors').insert({
    source, message, detail, url, user_agent, user_id, fingerprint, ip_hash, alerted: alert,
  });
  if (insertError) {
    console.error('[report-error] insert failed:', insertError.message);
    return json({ error: 'Could not store' }, 500);
  }

  // Af en toe opruimen (goedkoop dankzij de index op created_at).
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    await admin.from('client_errors').delete().lt('created_at', cutoff);
  }

  if (!alert) return json({ ok: true, alerted: false });

  const { data: admins } = await admin.from('profiles').select('id').eq('is_admin', true);
  const title = `Fout bij ${who}`;
  const body = message.slice(0, 140);

  let pushed = 0;
  await Promise.all((admins ?? []).map(async (a) => {
    const res = await sendPushToUser(admin, a.id as string, {
      title, body, url: url ?? '/', tag: `error-${fingerprint.slice(0, 12)}`,
    });
    pushed += res.sent;
  }));

  const { subject, html } = clientErrorEmail({ source, message, url, who, device: deviceOf(user_agent), detail });
  let emailed = 0;
  await Promise.all(ERROR_EMAILS.map(async (to) => {
    const sent = await sendEmail({ to, subject, html });
    if (sent.ok) emailed += 1;
    else console.warn('[report-error] email failed:', sent.error);
  }));

  return json({ ok: true, alerted: true, pushed, emailed });
});
