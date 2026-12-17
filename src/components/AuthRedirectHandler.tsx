import { useEffect } from 'react';
import { authRedirect } from '@lib/supabase';
import { useAuth, CONFIRM_LINK_EXPIRED_MSG } from '@context/AuthContext';
import { useAuthModal } from '@context/AuthModalContext';
import { useToast } from '@components/Toast';
import { reportError } from '@lib/errorReporting';

/**
 * Geeft feedback na het klikken op de bevestigingslink uit de e-mail. Zonder
 * dit landde iemand stil op de homepage — bij succes zonder te weten dat het
 * gelukt was, bij een verlopen link met alleen `#error=…` in de adresbalk.
 */
// Eén keer per paginalading, ook als de component opnieuw mount.
let handled = false;

export default function AuthRedirectHandler() {
  const { user, setError } = useAuth();
  const { open } = useAuthModal();
  const addToast = useToast() as unknown as (msg: string, type?: string, duration?: number) => void;

  useEffect(() => {
    if (!authRedirect || handled) return;
    handled = true;

    if (authRedirect.kind === 'signup-confirmed') {
      addToast('Je e-mailadres is bevestigd — welkom bij h-orbit!', 'success', 6000);
      return;
    }

    // Foutmelding uit de adresbalk halen, zodat hij niet blijft staan of bij
    // verversen terugkomt.
    reportError('bevestigingslink', `${authRedirect.code}: ${authRedirect.description}`);

    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);

    if (user) {
      addToast('Deze link is verlopen of al gebruikt — je bent al ingelogd.', 'info', 6000);
      return;
    }
    setError(CONFIRM_LINK_EXPIRED_MSG);
    open('login');
    // Alleen bij het opstarten van de app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
