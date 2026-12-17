import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.');
}

/**
 * Resultaat van een bevestigingslink uit de e-mail. Supabase stuurt terug naar
 * de site met óf `#access_token=…&type=signup` (gelukt) óf
 * `#error=access_denied&error_code=otp_expired&…` (verlopen / al gebruikt).
 * Moet vóór createClient() worden gelezen: supabase-js haalt de hash daarna
 * weg. De wachtwoord-herstelpagina leest haar eigen hash zelf.
 */
export type AuthRedirect =
  | { kind: 'signup-confirmed' }
  | { kind: 'error'; code: string; description: string }
  | null;

function readAuthRedirect(): AuthRedirect {
  if (typeof window === 'undefined') return null;
  if (window.location.pathname.startsWith('/wachtwoord-herstellen')) return null;
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (hash.get('error_code') || hash.get('error_description')) {
    return {
      kind: 'error',
      code: hash.get('error_code') || hash.get('error') || '',
      description: hash.get('error_description') || '',
    };
  }
  if (hash.get('access_token') && hash.get('type') === 'signup') return { kind: 'signup-confirmed' };
  return null;
}

export const authRedirect: AuthRedirect = readAuthRedirect();

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder',
);
