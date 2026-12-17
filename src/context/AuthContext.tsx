import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { supabase } from '@lib/supabase';
import { rolesOf, type CreatorRole } from '@lib/roles';
import { reportError } from '@lib/errorReporting';

const AuthContext = createContext<any>(null);

function mapProfile(profile: any, authUser: any) {
  return {
    id: authUser.id,
    username: profile?.username || authUser.user_metadata?.username || authUser.email?.split('@')[0] || '',
    displayName: profile?.display_name || profile?.username || authUser.user_metadata?.display_name || '',
    email: authUser.email || '',
    avatar: profile?.avatar_url || null,
    banner: profile?.banner_url || null,
    bio: profile?.bio || '',
    location: profile?.location || '',
    role: profile?.role || 'Luisteraar',
    // Wat iemand maakt (Artiest/Podcast/Radio) — bepaalt de rechten; `role`
    // is alleen het label. Zie src/lib/roles.ts.
    roles: rolesOf(profile),
    verified: profile?.verified || false,
    isAdmin: profile?.is_admin || false,
    followers: profile?.followers_count || 0,
    following: profile?.following_count || 0,
    joinedDate: profile?.joined_date || '',
    likedTracks: profile?.liked_tracks || [],
    uploadedTracks: profile?.uploaded_tracks || [],
    attendingEvents: profile?.attending_events || [],
    preferredGenres: profile?.preferred_genres || [],
    notifications: profile?.notification_prefs || {},
    social: profile?.social || {},
    bookingInfo: profile?.booking_info || {},
    needsOnboarding: profile?.needs_onboarding ?? false,
    discoverPrefs: profile?.discover_prefs || {},
    // Synced by the stripe-webhook Edge Function only — see
    // protect_subscription_columns() in stripe_subscriptions_migration.sql.
    plan: profile?.plan || 'free',
    // Pro gekregen van h-orbit (pro_granted_migration.sql): plan blijft 'paid'
    // los van Stripe.
    proGranted: profile?.pro_granted ?? false,
    subscriptionStatus: profile?.subscription_status || null,
    currentPeriodEnd: profile?.current_period_end || null,
    cancelAtPeriodEnd: profile?.cancel_at_period_end ?? false,
  };
}

/** Rollen uit het aanmeldformulier ("Ik maak muziek" / "Ik maak een podcast"). */
function signupRoles(data: { isArtist?: boolean; isPodcaster?: boolean }): CreatorRole[] {
  return [...(data.isArtist ? ['Artiest' as const] : []), ...(data.isPodcaster ? ['Podcast' as const] : [])];
}

// Getoond in het inlogvenster; LoginForm laat bij deze twee meldingen de knop
// "nieuwe bevestigingslink" zien.
export const EMAIL_NOT_CONFIRMED_MSG = 'Je e-mailadres is nog niet bevestigd. Controleer je inbox (en je spam/ongewenste mail).';
export const CONFIRM_LINK_EXPIRED_MSG = 'Deze bevestigingslink is verlopen of al gebruikt. Probeer gewoon in te loggen — lukt dat niet, vraag dan hieronder een nieuwe link aan.';

function translateError(msg: string): string {
  if (!msg) return 'Er is een fout opgetreden.';
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login') || lower.includes('invalid credentials')) return 'Onjuiste inloggegevens.';
  if (lower.includes('email not confirmed')) return EMAIL_NOT_CONFIRMED_MSG;
  if (lower.includes('for security purposes') || lower.includes('rate limit')) return 'Je hebt net al een e-mail aangevraagd. Wacht een minuut en probeer het opnieuw.';
  if (lower.includes('already confirmed')) return 'Dit e-mailadres is al bevestigd — je kunt gewoon inloggen.';
  if (lower.includes('database error saving new user')) return 'Aanmelden is mislukt. Mogelijk is deze gebruikersnaam al in gebruik — probeer een andere.';
  if (lower.includes('user already registered') || lower.includes('already been registered')) return 'Er bestaat al een account met dit e-mailadres.';
  if (lower.includes('password')) return 'Wachtwoord voldoet niet aan de vereisten (minimaal 6 tekens).';
  return msg;
}

/**
 * Wat iemand bij het aanmelden koos (rollen, woonplaats) maar nog niet kon
 * worden opgeslagen omdat er vóór de e-mailbevestiging geen sessie is. Het
 * staat in user_metadata.signup_profile (server-side, dus ook goed als de link
 * op een ander apparaat wordt geopend) en wordt bij de eerste echte sessie hier
 * in het eigen profiel gezet — een gewone update als auth.uid() = id.
 */
let applyingSignupProfile = false;
async function applyPendingSignupProfile(authUser: any, profile: any): Promise<any | null> {
  const pending = authUser?.user_metadata?.signup_profile;
  if (!pending || applyingSignupProfile) return null;
  applyingSignupProfile = true;
  try {
    const pendingRoles: CreatorRole[] = Array.isArray(pending.roles) ? pending.roles : [];
    const currentRoles: string[] = Array.isArray(profile?.roles) ? profile.roles : [];
    const roles = Array.from(new Set([...currentRoles, ...pendingRoles]));
    const patch: Record<string, any> = { roles };
    if (!profile?.location && pending.location) patch.location = pending.location;
    if (!profile?.role || profile.role === 'Luisteraar') patch.role = roles[0] ?? 'Luisteraar';

    const { data, error } = await supabase.from('profiles')
      .update(patch).eq('id', authUser.id).select('*').maybeSingle();
    if (error || !data) { // volgende sessie opnieuw proberen
      reportError('aanmelden: profiel invullen', error?.message || 'geen profielrij bijgewerkt');
      return null;
    }
    await supabase.auth.updateUser({ data: { signup_profile: null } }).catch(() => {});
    return data;
  } finally {
    applyingSignupProfile = false;
  }
}

// Fouten die door de gebruiker zelf komen (verkeerd wachtwoord, al bestaand
// account, te vaak geprobeerd) zijn geen bug en gaan niet naar de admins.
const EXPECTED_AUTH_ERROR = /invalid login|invalid credentials|email not confirmed|already registered|already been registered|already confirmed|password|for security purposes|rate limit|invalid format|unable to validate email/i;

/** Vertaalt een auth-fout en meldt hem aan de admins als hij onverwacht is. */
function authFail(source: string, msg: string): string {
  if (msg === 'timeout') reportError(source, 'Time-out: server reageerde niet binnen de limiet');
  else if (msg && !EXPECTED_AUTH_ERROR.test(msg)) reportError(source, msg);
  return translateError(msg);
}

function profileCacheKey(userId: string) { return `ho_profile_${userId}`; }

function saveProfileCache(userId: string, data: any) {
  try { localStorage.setItem(profileCacheKey(userId), JSON.stringify(data)); } catch {}
}

function loadProfileCache(userId: string): any | null {
  try {
    const s = localStorage.getItem(profileCacheKey(userId));
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}

function clearProfileCache(userId: string) {
  try { localStorage.removeItem(profileCacheKey(userId)); } catch {}
}

// De door supabase-js opgeslagen sessie, synchroon uit localStorage.
// getSession() kan bij het opstarten netwerk nodig hebben (token-refresh) en
// dus hangen of tijdelijk niets teruggeven; deze read kan dat niet.
function readStoredSession(): { user: any } | null {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    if (!key) return null;
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    const session = raw?.user ? raw : raw?.currentSession;
    return session?.user ? session : null;
  } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Synchron beslissen bij de allereerste render: opgeslagen sessie → direct
  // ingelogd de app in; geen sessie → direct het inlogscherm. Nooit een
  // laadscherm voor de vraag "is er een account?" — dat antwoord staat al
  // in localStorage. getSession()/onAuthStateChange verfijnen daarna.
  const [user, setUser] = useState<any>(() => {
    const stored = readStoredSession();
    return stored?.user ? mapProfile(loadProfileCache(stored.user.id), stored.user) : null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function applySession(session: any) {
      if (!session?.user) {
        if (active) { setUser(null); setLoading(false); }
        return;
      }
      const uid = session.user.id;
      // Eerste sessie na het bevestigen van het e-mailadres: zet wat bij het
      // aanmelden gekozen is alsnog in het profiel.
      const reconcile = (profile: any) => {
        applyPendingSignupProfile(session.user, profile).then(updated => {
          if (active && updated) {
            saveProfileCache(uid, updated);
            setUser(mapProfile(updated, session.user));
          }
        }).catch(() => {});
      };
      try {
        const result = await Promise.race([
          supabase.from('profiles').select('*').eq('id', uid).single(),
          new Promise<never>((_, r) => setTimeout(() => r(new Error('timeout')), 4_000)),
        ]);
        if (active) {
          if (result.error) {
            // DB error — use cache or auth metadata, retry profile in background
            const cached = loadProfileCache(uid);
            setUser(mapProfile(cached, session.user));
            setLoading(false);
            supabase.from('profiles').select('*').eq('id', uid).single()
              .then(({ data }) => {
                if (active && data) {
                  saveProfileCache(uid, data);
                  setUser(mapProfile(data, session.user));
                  reconcile(data);
                }
              })
              .catch(() => {});
          } else {
            saveProfileCache(uid, result.data);
            setUser(mapProfile(result.data, session.user));
            setLoading(false);
            reconcile(result.data);
          }
        }
      } catch {
        // Timeout — use cache immediately so avatar/role don't flash, retry in background
        if (active) {
          const cached = loadProfileCache(uid);
          setUser(mapProfile(cached, session.user));
          setLoading(false);
          supabase.from('profiles').select('*').eq('id', uid).single()
            .then(({ data }) => {
              if (active && data) {
                saveProfileCache(uid, data);
                setUser(mapProfile(data, session.user));
                reconcile(data);
              }
            })
            .catch(() => {});
        }
      }
    }

    // De optimistische boot gebeurt al synchron in de useState-initializer
    // hierboven; hier alleen nog de sessie bevestigen/verversen via het netwerk.
    const stored = readStoredSession();

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session || !stored) {
        applySession(session);
        return;
      }
      // Opgeslagen sessie maar (nog) geen bevestigde sessie — waarschijnlijk een
      // mislukte token-refresh door een opstart-netwerkblip. Nooit hier uitloggen:
      // een echt ingetrokken token levert altijd een SIGNED_OUT-event op, en dat
      // handelt onAuthStateChange hieronder al af. Alleen nog één keer bevestigen.
      setTimeout(() => {
        if (!active) return;
        supabase.auth.getSession().then(({ data: { session: retried } }) => {
          if (active && retried) applySession(retried);
        }).catch(() => {});
      }, 4_000);
    }).catch(() => {
      if (active) setLoading(false);
    });

    // Handle real-time auth changes: sign-in, sign-out, token refresh.
    // Skip INITIAL_SESSION — already handled by getSession above.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || event === 'INITIAL_SESSION') return;
      applySession(session);
    });

    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const login = async (emailOrUsername: string, password: string): Promise<boolean> => {
    setError('');
    let email = emailOrUsername.trim();

    try {
      // Gebruikersnaam: de server zoekt het e-mailadres op en logt in
      // (edge function login-username). Het adres komt nooit in de browser —
      // vroeger las die het uit profiles.email, dat daardoor voor iedereen
      // leesbaar moest zijn.
      if (!email.includes('@')) {
        const res = await Promise.race([
          supabase.functions.invoke('login-username', { body: { username: email, password } }),
          new Promise<never>((_, r) => setTimeout(() => r(new Error('timeout')), 15_000)),
        ]);
        const body = res.data ?? await (res.error as { context?: Response })?.context?.json?.().catch(() => null);
        if (!body?.access_token) {
          // Geen antwoord van de function = storing, geen verkeerd wachtwoord.
          if (!body) reportError('inloggen (gebruikersnaam)', res.error?.message || 'login-username gaf geen antwoord');
          setError(body?.error === 'email_not_confirmed'
            ? translateError('Email not confirmed')
            : 'Onjuiste gebruikersnaam of wachtwoord.');
          return false;
        }
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: body.access_token, refresh_token: body.refresh_token,
        });
        if (sessionError) {
          setError(authFail('inloggen', sessionError.message));
          return false;
        }
        return true;
      }

      const result = await Promise.race([
        supabase.auth.signInWithPassword({ email, password }),
        new Promise<never>((_, r) => setTimeout(() => r(new Error('timeout')), 15_000)),
      ]);
      if (result.error) {
        setError(authFail('inloggen', result.error.message));
        return false;
      }
      return true;
    } catch (e: any) {
      if (e?.message === 'timeout') {
        authFail('inloggen', 'timeout');
        setError('Verbinding met de server duurt te lang. Controleer je internet of probeer later opnieuw.');
      } else {
        setError(authFail('inloggen', e?.message || 'Inloggen mislukt.'));
      }
      return false;
    }
  };

  const signup = async (data: any): Promise<{ ok: boolean; needsConfirmation?: boolean }> => {
    setError('');
    let authData: any, authError: any;
    try {
      const result = await Promise.race([
        supabase.auth.signUp({
          email: data.email,
          password: data.password,
          options: {
            data: {
              username: data.username,
              display_name: data.displayName || data.username,
              // Wordt bij de eerste sessie in het profiel gezet — zie
              // applyPendingSignupProfile().
              signup_profile: { location: data.location || null, roles: signupRoles(data) },
            },
          },
        }),
        new Promise<never>((_, r) => setTimeout(() => r(new Error('timeout')), 20_000)),
      ]);
      authData = result.data;
      authError = result.error;
    } catch (e: any) {
      const msg = authFail('aanmelden', e?.message || 'Aanmelden mislukt.');
      setError(e?.message === 'timeout'
        ? 'Verbinding met de server duurt te lang. Controleer je internet of probeer later opnieuw.'
        : msg);
      return { ok: false };
    }

    if (authError) {
      setError(authFail('aanmelden', authError.message));
      return { ok: false };
    }

    // Supabase deliberately does NOT return an error for signUp() against an
    // email that's already registered and confirmed — it returns a fake user
    // object instead (email-enumeration protection). The tell is an empty
    // `identities` array. Without this check, the upsert below would try to
    // overwrite that real, existing account's profile row (followers_count,
    // role, verified, etc.) back to blank signup defaults.
    if (authData.user && Array.isArray(authData.user.identities) && authData.user.identities.length === 0) {
      setError('Er bestaat al een account met dit e-mailadres. Log in plaats van opnieuw aan te melden.');
      return { ok: false };
    }

    // E-mailbevestiging staat aan: er is nog geen sessie. Het profiel-row
    // bestaat al (trigger on_auth_user_created); rollen/woonplaats staan in
    // user_metadata.signup_profile en worden bij de eerste login ingevuld.
    // Hier NIET anoniem naar profiles schrijven — dat hing af van een broze
    // RLS-uitzondering en liet nieuwe gebruikers vastlopen op "profiel kon
    // niet worden opgeslagen", waarna ze opnieuw aanmeldden en daarmee hun
    // eerste bevestigingslink ongeldig maakten.
    if (authData.user && authData.session) {
      const { error: profileError } = await supabase.from('profiles').upsert({
        id: authData.user.id,
        username: data.username,
        display_name: data.displayName || data.username,
        location: data.location || null,
        roles: signupRoles(data),
        role: signupRoles(data)[0] ?? 'Luisteraar',
        needs_onboarding: true,
        followers_count: 0,
        following_count: 0,
        verified: false,
        is_admin: false,
      });
      // The auth user now exists whether or not this succeeds — but without a
      // profile row nothing else in the app works for this account. Report the
      // failure instead of silently returning ok:true (this previously masked
      // a schema-drift bug the same way the profiles.booking_info one did).
      if (profileError) {
        reportError('aanmelden: profiel opslaan', profileError.message);
        setError('Account is aangemaakt, maar het profiel kon niet worden opgeslagen. Probeer opnieuw in te loggen of neem contact op met support.');
        return { ok: false };
      }
      await supabase.auth.updateUser({ data: { signup_profile: null } }).catch(() => {});
      sessionStorage.setItem('ho_show_onboarding', 'true');

      // Upload avatar if provided and the user has an active session
      if (authData.session && data.avatarFile instanceof File) {
        try {
          const ext = data.avatarFile.name.split('.').pop() ?? 'jpg';
          const path = `avatars/${authData.user.id}_${Date.now()}.${ext}`;
          const { error: uploadError } = await supabase.storage
            .from('audio')
            .upload(path, data.avatarFile, { contentType: data.avatarFile.type, upsert: true });
          if (!uploadError) {
            const { data: { publicUrl } } = supabase.storage.from('audio').getPublicUrl(path);
            await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', authData.user.id);
          }
        } catch {
          // Avatar upload is non-critical — user can set it later from account settings
        }
      }
    }

    return { ok: true, needsConfirmation: !authData.session };
  };

  const logout = async () => {
    if (user?.id) clearProfileCache(user.id);
    await supabase.auth.signOut();
    setUser(null);
  };

  // Nieuwe bevestigingsmail — voor wie de eerste link kwijt is, of bij wie die
  // verlopen/al gebruikt was.
  const resendConfirmation = async (email: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = email.trim();
    if (!trimmed.includes('@')) return { ok: false, error: 'Vul een geldig e-mailadres in.' };
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: trimmed });
      if (error) return { ok: false, error: authFail('bevestigingsmail opnieuw', error.message) };
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: authFail('bevestigingsmail opnieuw', e?.message || 'Er ging iets mis.') };
    }
  };

  // Send a password-reset email. The link returns the user to /wachtwoord-herstellen
  // where they set a new password. Uses the Resend SMTP configured in Supabase Auth.
  const requestPasswordReset = async (email: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = email.trim();
    if (!trimmed) return { ok: false, error: 'Vul je e-mailadres in.' };
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/wachtwoord-herstellen`,
      });
      if (error) return { ok: false, error: authFail('wachtwoord vergeten', error.message) };
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: authFail('wachtwoord vergeten', e?.message || 'Er ging iets mis.') };
    }
  };

  // Set a new password for the user in the active recovery session.
  const updatePassword = async (newPassword: string): Promise<{ ok: boolean; error?: string }> => {
    if (!newPassword || newPassword.length < 6) {
      return { ok: false, error: 'Wachtwoord moet minimaal 6 tekens zijn.' };
    }
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { ok: false, error: authFail('wachtwoord wijzigen', error.message) };
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: authFail('wachtwoord wijzigen', e?.message || 'Er ging iets mis.') };
    }
  };

  const updateProfile = (updates: Record<string, any>) => {
    const EDITABLE = [
      'displayName', 'bio', 'location', 'email', 'avatar', 'banner',
      'preferredGenres', 'notifications', 'social', 'bookingInfo',
      'needsOnboarding', 'role', 'roles', 'discoverPrefs',
    ];
    const safe = Object.fromEntries(Object.entries(updates).filter(([k]) => EDITABLE.includes(k)));
    setUser((prev: any) => {
      const next = { ...prev, ...safe };
      // Keep cache in sync so avatar/role survive hard refreshes
      if (prev?.id) {
        const cached = loadProfileCache(prev.id);
        if (cached) {
          const fieldMap: Record<string, string> = {
            avatar: 'avatar_url', banner: 'banner_url', displayName: 'display_name',
            bio: 'bio', location: 'location', role: 'role', roles: 'roles',
            preferredGenres: 'preferred_genres', social: 'social',
            bookingInfo: 'booking_info', needsOnboarding: 'needs_onboarding',
          };
          for (const [k, v] of Object.entries(safe)) {
            if (fieldMap[k]) cached[fieldMap[k]] = v;
          }
          saveProfileCache(prev.id, cached);
        }
      }
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, signup, error, setError, updateProfile, loading, requestPasswordReset, resendConfirmation, updatePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
