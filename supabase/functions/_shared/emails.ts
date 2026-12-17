// Branded HTML email templates for h-orbit notification emails.
// Visual language matches email-templates/confirm-signup.html (dark violet).

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface LayoutParams {
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  /** Vervangt de standaardregel over meldingsvoorkeuren — voor mails die
   *  bewust níet aan die voorkeuren gebonden zijn (admin-meldingen). */
  footerNoteHtml?: string;
}

const DEFAULT_FOOTER_NOTE = `Wil je deze meldingen niet meer ontvangen? Pas je voorkeuren aan onder
                <a href="https://h-orbit.nl/account" style="color:#a78bfa;text-decoration:none;">Account &rarr; Meldingen</a>.`;

function layout({ preheader, heading, bodyHtml, ctaLabel, ctaUrl, footerNoteHtml = DEFAULT_FOOTER_NOTE }: LayoutParams): string {
  const font = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif`;
  return `<!DOCTYPE html>
<html lang="nl" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${escapeHtml(heading)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-container { width: 100% !important; }
      .email-card     { padding: 32px 24px !important; }
      .hero-pad       { padding: 36px 24px 28px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#0d0a1a;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#0d0a1a;">
    <tr>
      <td align="center" style="padding:40px 16px 48px;">
        <table role="presentation" class="email-container" width="600" cellpadding="0" cellspacing="0" border="0"
               style="max-width:600px;width:100%;border-radius:20px;overflow:hidden;border:1px solid rgba(255,255,255,0.07);box-shadow:0 24px 80px rgba(0,0,0,0.6);">
          <!-- Hero -->
          <tr>
            <td class="hero-pad" align="center"
                style="background: linear-gradient(135deg, #2d1f5e 0%, #1a1040 50%, #0f0c28 100%);padding:44px 40px 32px;">
              <img src="https://h-orbit.nl/H-orbit-logo-email.png" width="84" height="76" alt="h-orbit" style="display:inline-block;border:0;outline:none;text-decoration:none;width:84px;height:76px;" />
              <h1 style="margin:14px 0 4px;font-family:${font};font-size:26px;font-weight:800;letter-spacing:-0.5px;color:#ffffff;">h<span style="color:#a78bfa;">-orbit</span></h1>
              <p style="margin:0;font-family:${font};font-size:12px;color:rgba(255,255,255,0.45);letter-spacing:0.08em;text-transform:uppercase;">Nederlandse muziekgemeenschap</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td class="email-card" align="left" style="background-color:#1a1528;padding:44px 48px;">
              <p style="margin:0 0 18px;font-family:${font};font-size:21px;font-weight:700;color:#ffffff;line-height:1.3;">${heading}</p>
              <div style="font-family:${font};font-size:15px;line-height:1.7;color:rgba(255,255,255,0.62);">${bodyHtml}</div>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:30px 0 8px;">
                <tr>
                  <td align="center">
                    <a href="${ctaUrl}" style="display:inline-block;background:linear-gradient(135deg,#7c3aed 0%,#6d28d9 100%);color:#ffffff;font-family:${font};font-size:15px;font-weight:700;text-decoration:none;padding:15px 38px;border-radius:12px;box-shadow:0 4px 20px rgba(124,58,237,0.45);">${escapeHtml(ctaLabel)} &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td align="center" style="background-color:#120f22;padding:26px 40px;border-top:1px solid rgba(255,255,255,0.05);">
              <p style="margin:0 0 10px;font-family:${font};font-size:12px;color:rgba(255,255,255,0.3);line-height:1.6;">
                ${footerNoteHtml}
              </p>
              <p style="margin:0;font-family:${font};font-size:12px;color:rgba(255,255,255,0.2);line-height:1.6;">
                &copy; ${new Date().getFullYear()} h-orbit &mdash; Nederlandse muziekgemeenschap<br />
                Vragen? Mail <a href="mailto:support@h-orbit.nl" style="color:rgba(255,255,255,0.35);text-decoration:none;">support@h-orbit.nl</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://h-orbit.nl';

export function newMessageEmail(opts: {
  recipientName: string;
  senderName: string;
  preview: string;
  conversationId: string;
}): { subject: string; html: string } {
  const preview = opts.preview.length > 140 ? `${opts.preview.slice(0, 140)}…` : opts.preview;
  return {
    subject: `Nieuw bericht van ${opts.senderName}`,
    html: layout({
      preheader: `${opts.senderName} stuurde je een bericht op h-orbit`,
      heading: `Je hebt een nieuw bericht &#128172;`,
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi ${escapeHtml(opts.recipientName)},</p>
        <p style="margin:0 0 16px;"><strong style="color:#ffffff;">${escapeHtml(opts.senderName)}</strong> heeft je een bericht gestuurd op h-orbit:</p>
        <div style="background:rgba(124,58,237,0.08);border:1px solid rgba(124,58,237,0.2);border-radius:10px;padding:14px 18px;color:rgba(255,255,255,0.8);font-style:italic;">&ldquo;${escapeHtml(preview)}&rdquo;</div>`,
      ctaLabel: 'Bericht lezen',
      ctaUrl: `${SITE_URL}/berichten/${opts.conversationId}`,
    }),
  };
}

export function bandInviteEmail(opts: {
  recipientName: string;
  inviterName: string;
  bandName: string;
  token: string;
}): { subject: string; html: string } {
  return {
    subject: `${opts.inviterName} nodigt je uit voor ${opts.bandName} op h-orbit`,
    html: layout({
      preheader: `${opts.inviterName} nodigt je uit om lid te worden van ${opts.bandName}`,
      heading: `Je bent uitgenodigd voor ${escapeHtml(opts.bandName)} &#127908;`,
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi ${escapeHtml(opts.recipientName)},</p>
        <p style="margin:0 0 16px;"><strong style="color:#ffffff;">${escapeHtml(opts.inviterName)}</strong> nodigt je uit om lid te worden van <strong style="color:#ffffff;">${escapeHtml(opts.bandName)}</strong> op h-orbit.</p>
        <p style="margin:0 0 16px;">Deze uitnodiging is 7 dagen geldig en eenmalig te gebruiken. Heb je nog geen account? Dan maak je er tijdens het accepteren direct een aan.</p>`,
      ctaLabel: 'Uitnodiging accepteren',
      ctaUrl: `${SITE_URL}/bandspace/join/${opts.token}`,
    }),
  };
}

export function newFollowerEmail(opts: {
  recipientName: string;
  followerName: string;
  followerUsername: string;
}): { subject: string; html: string } {
  return {
    subject: `${opts.followerName} volgt je nu op h-orbit`,
    html: layout({
      preheader: `${opts.followerName} is je gaan volgen op h-orbit`,
      heading: `Je hebt een nieuwe volger &#127881;`,
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi ${escapeHtml(opts.recipientName)},</p>
        <p style="margin:0 0 16px;"><strong style="color:#ffffff;">${escapeHtml(opts.followerName)}</strong> is je gaan volgen op h-orbit. Bekijk hun profiel en volg ze terug!</p>`,
      ctaLabel: 'Profiel bekijken',
      ctaUrl: `${SITE_URL}/profiel/${encodeURIComponent(opts.followerUsername)}`,
    }),
  };
}

/**
 * Naar elke admin zodra er een nummer is geüpload dat op goedkeuring wacht.
 * De knop gaat naar /admin, waar "Muziek goedkeuren" het standaardscherm is.
 */
export function uploadForReviewEmail(opts: {
  recipientName: string;
  uploaderName: string;
  contentLabel: string;   // bv. "Nieuw nummer"
  contentTitle: string;
}): { subject: string; html: string } {
  return {
    subject: `${opts.contentLabel} wacht op goedkeuring: "${opts.contentTitle}"`,
    html: layout({
      preheader: `${opts.uploaderName} uploadde "${opts.contentTitle}" — keur het goed of af in het beheerpaneel.`,
      heading: `${escapeHtml(opts.contentLabel)} wacht op goedkeuring`,
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi${opts.recipientName ? ' ' + escapeHtml(opts.recipientName) : ''},</p>
        <p style="margin:0 0 16px;"><strong style="color:#ffffff;">${escapeHtml(opts.uploaderName)}</strong> heeft
          <strong style="color:#ffffff;">&ldquo;${escapeHtml(opts.contentTitle)}&rdquo;</strong> geüpload. Het staat nog niet
          online: het wacht op jouw goedkeuring.</p>`,
      ctaLabel: 'Bekijken en goedkeuren',
      ctaUrl: `${SITE_URL}/admin`,
      footerNoteHtml: 'Je ontvangt deze mail omdat je admin bent op h-orbit. Admin-meldingen over uploads staan altijd aan.',
    }),
  };
}


/** Aanmelding voor de scenekaart → admins. De knop opent de beoordeelpagina
 *  in de app; accepteren gebeurt daar pas na een klik, niet door de link zelf
 *  (mailscanners openen links automatisch). */
export function sceneSubmissionEmail(opts: {
  recipientName: string;
  reviewUrl: string;
  place: { name: string; type: string; address: string | null; city: string; province: string; website: string | null; notes: string | null };
  contactName: string;
  contactEmail: string;
  message: string | null;
}): { subject: string; html: string } {
  const p = opts.place;
  const row = (label: string, value: string | null) => value
    ? `<tr><td style="padding:4px 12px 4px 0;color:rgba(255,255,255,0.45);vertical-align:top;white-space:nowrap;">${label}</td><td style="padding:4px 0;color:#ffffff;">${escapeHtml(value)}</td></tr>`
    : '';
  return {
    subject: `Nieuwe aanmelding voor de kaart: ${p.name} (${p.city})`,
    html: layout({
      preheader: `${opts.contactName} wil ${p.name} in ${p.city} op de scenekaart. Accepteer of wijs af met één klik.`,
      heading: 'Nieuwe locatie aangemeld',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi${opts.recipientName ? ' ' + escapeHtml(opts.recipientName) : ''},</p>
        <p style="margin:0 0 16px;">Er is een plek aangemeld voor de scenekaart. Hij staat er pas op als een admin hem accepteert.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;font-size:14px;">
          ${row('Naam', p.name)}${row('Type', p.type)}${row('Adres', p.address)}${row('Plaats', `${p.city}, ${p.province}`)}
          ${row('Website', p.website)}${row('Omschrijving', p.notes)}
          ${row('Aangemeld door', `${opts.contactName} (${opts.contactEmail})`)}${row('Bericht', opts.message)}
        </table>`,
      ctaLabel: 'Bekijken en accepteren',
      ctaUrl: opts.reviewUrl,
      footerNoteHtml: 'Je ontvangt deze mail omdat je admin bent op h-orbit. De link werkt maar voor één beoordeling; stuur hem niet door.',
    }),
  };
}

/** Bevestiging aan de aanvrager dat de plek op de kaart staat. */
export function sceneApprovedEmail(opts: { contactName: string; placeName: string; mapUrl: string }): { subject: string; html: string } {
  return {
    subject: `${opts.placeName} staat op de h-orbit scenekaart`,
    html: layout({
      preheader: `Je aanmelding is geaccepteerd: ${opts.placeName} staat nu op de kaart.`,
      heading: 'Je locatie staat op de kaart',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi ${escapeHtml(opts.contactName)},</p>
        <p style="margin:0 0 16px;">Bedankt voor je aanmelding! <strong style="color:#ffffff;">${escapeHtml(opts.placeName)}</strong>
          staat nu op de scenekaart van h-orbit, zodat muzikanten in de buurt je kunnen vinden.</p>
        <p style="margin:0 0 16px;">Klopt er iets niet of verandert er iets? Beantwoord deze mail, dan passen we het aan.</p>`,
      ctaLabel: 'Bekijk de kaart',
      ctaUrl: opts.mapUrl,
      footerNoteHtml: 'Je ontvangt deze eenmalige mail omdat je deze locatie bij h-orbit hebt aangemeld.',
    }),
  };
}

/** Eenmalige aankondiging: de bètaperiode is voorbij, Pro is live. */
export function launchAnnouncementEmail(opts: {
  recipientName: string;
  monthPrice: string;   // bv. "€10"
  yearPrice: string;    // bv. "€100"
  freeFeatures: string[];
  proFeatures: string[];
}): { subject: string; html: string } {
  const item = (t: string, mark: string, color: string) =>
    `<tr><td style="padding:3px 10px 3px 0;vertical-align:top;color:${color};font-weight:700;">${mark}</td><td style="padding:3px 0;">${escapeHtml(t)}</td></tr>`;
  const list = (items: string[], mark: string, color: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;font-size:14px;line-height:1.5;">${items.map((t) => item(t, mark, color)).join('')}</table>`;
  return {
    subject: 'De bètaperiode zit erop: h-orbit is live',
    html: layout({
      preheader: `h-orbit is officieel live. Alles wat je nu doet blijft gratis; met Pro (${opts.monthPrice}/maand) haal je er alles uit.`,
      heading: 'h-orbit is live',
      bodyHtml: `
        <p style="margin:0 0 16px;">Hoi${opts.recipientName ? ' ' + escapeHtml(opts.recipientName) : ''},</p>
        <p style="margin:0 0 16px;">Bedankt dat je er tijdens de bètaperiode bij was! Jullie feedback heeft h-orbit gemaakt tot wat het nu is. Vanaf vandaag zijn we officieel live.</p>
        <p style="margin:0 0 8px;color:#ffffff;font-weight:600;">Dit blijft gratis</p>
        ${list(opts.freeFeatures, '&#10003;', '#34d399')}
        <p style="margin:0 0 8px;color:#ffffff;font-weight:600;">Met Pro krijg je er dit bij</p>
        ${list(opts.proFeatures, '&#9733;', '#a78bfa')}
        <p style="margin:0 0 16px;">Pro kost <strong style="color:#ffffff;">${opts.monthPrice} per maand</strong> of <strong style="color:#ffffff;">${opts.yearPrice} per jaar</strong> (inclusief btw), en je zegt het op wanneer je wilt.</p>
        <p style="margin:0 0 16px;">Vragen of feedback? Beantwoord gewoon deze mail.</p>`,
      ctaLabel: 'Bekijk Pro',
      ctaUrl: `${SITE_URL}/account?tab=abonnement`,
      footerNoteHtml: 'Je ontvangt deze eenmalige mail omdat je een account hebt bij h-orbit. Het is een servicebericht over je account, geen nieuwsbrief.',
    }),
  };
}


/** Een gebruiker kreeg een fout in de app → admins. Eén mail per soort fout
 *  per uur (report-error ontdubbelt). Bevat geen formulierinhoud. */
export function clientErrorEmail(opts: {
  source: string;
  message: string;
  url: string | null;
  who: string;            // "@gebruikersnaam" of "een niet-ingelogde bezoeker"
  device: string;
  detail: string | null;
}): { subject: string; html: string } {
  const row = (label: string, value: string) => `
    <tr><td style="padding:4px 12px 4px 0;color:rgba(255,255,255,0.45);white-space:nowrap;vertical-align:top;">${label}</td>
        <td style="padding:4px 0;color:#ffffff;word-break:break-word;">${value}</td></tr>`;
  return {
    subject: `Fout op h-orbit (${opts.source}): ${opts.message.slice(0, 80)}`,
    html: layout({
      preheader: `${opts.who} kreeg een fout: ${opts.message.slice(0, 120)}`,
      heading: 'Een gebruiker kreeg een fout',
      bodyHtml: `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;margin:0 0 16px;">
          ${row('Melding', escapeHtml(opts.message))}
          ${row('Soort', escapeHtml(opts.source))}
          ${row('Wie', escapeHtml(opts.who))}
          ${row('Pagina', escapeHtml(opts.url ?? '—'))}
          ${row('Apparaat', escapeHtml(opts.device))}
        </table>
        ${opts.detail ? `<pre style="margin:0;padding:12px;border-radius:10px;background:rgba(255,255,255,0.05);color:rgba(255,255,255,0.7);font-size:11px;line-height:1.5;white-space:pre-wrap;word-break:break-word;">${escapeHtml(opts.detail.slice(0, 1500))}</pre>` : ''}
        <p style="margin:16px 0 0;color:rgba(255,255,255,0.45);font-size:13px;">Komt dezelfde fout vaker voor, dan krijg je hier hooguit één mail per uur over. Alle meldingen staan in de tabel <code>client_errors</code>.</p>`,
      ctaLabel: 'Naar h-orbit',
      ctaUrl: opts.url && opts.url.startsWith(SITE_URL) ? opts.url : SITE_URL,
      footerNoteHtml: 'Je ontvangt deze mail omdat je admin bent op h-orbit. Foutmeldingen staan altijd aan.',
    }),
  };
}
