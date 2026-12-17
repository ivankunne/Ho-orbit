import { supabase } from '@lib/supabase';

/**
 * Meldt een fout die een gebruiker tegenkwam aan de edge function
 * report-error, die hem opslaat (client_errors) en admins een push + e-mail
 * stuurt. Gooit nooit en blokkeert niets: foutrapportage mag zelf geen fout
 * veroorzaken.
 *
 * Nooit formulierinhoud, wachtwoorden of e-mailadressen meesturen — alleen
 * de foutmelding en waar het gebeurde.
 */

const MAX_PER_PAGELOAD = 10;
const sent = new Set<string>();

// Ruis die niets met h-orbit te maken heeft of waar we niets aan kunnen doen.
const IGNORE = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,                     // cross-origin, geen details
  /extension:\/\//i,                        // browserextensies
  /Failed to fetch$|Load failed$|NetworkError/i, // geen internet
  /AbortError|The operation was aborted/i,
  /dynamically imported module|Importing a module script failed|preloadError/i, // oude chunks na een deploy; main.tsx herlaadt
  /The play\(\) request was interrupted|NotAllowedError.*play/i, // autoplay-beleid van de browser
];

function describe(error: unknown): { message: string; detail?: string } {
  if (error instanceof Error) return { message: error.message || error.name, detail: error.stack };
  if (typeof error === 'string') return { message: error };
  try { return { message: JSON.stringify(error).slice(0, 500) }; } catch { return { message: String(error) }; }
}

export function reportError(source: string, error: unknown, extra?: string): void {
  try {
    const { message, detail } = describe(error);
    if (!message || IGNORE.some(re => re.test(message) || (detail && re.test(detail)))) return;

    const key = `${source}:${message}`;
    if (sent.has(key) || sent.size >= MAX_PER_PAGELOAD) return;
    sent.add(key);

    if (import.meta.env.DEV) {
      console.warn('[reportError]', source, message, extra ?? '');
      return;
    }

    supabase.functions.invoke('report-error', {
      body: {
        source,
        message,
        detail: [extra, detail].filter(Boolean).join('\n\n') || undefined,
        url: window.location.href.split('#')[0],
      },
    }).catch(() => {});
  } catch {
    // nooit verder gooien
  }
}

/** Onafgevangen fouten en promise-rejections, één keer bij het opstarten. */
export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => {
    // Alleen fouten uit onze eigen code, niet uit scripts van derden.
    if (e.filename && !e.filename.startsWith(window.location.origin)) return;
    reportError('onverwacht', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    reportError('onverwacht', e.reason);
  });
}

/** Foutmeldingen die gebruikers zien (toasts). Alles behalve invoerfouten
 *  ("Vul eerst een adres in", "Titel is verplicht") — die zijn geen bug. Ook
 *  ruwe meldingen als `err.message` gaan dus mee. */
const VALIDATION_TOAST = /^(vul|kies|geef|selecteer|voer|log in|je moet inloggen)\b|verplicht|te groot|niet gevonden/i;
export function reportErrorToast(message: unknown): void {
  if (typeof message === 'string' && message && !VALIDATION_TOAST.test(message)) reportError('melding', message);
}
