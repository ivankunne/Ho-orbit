import { useState, useEffect, useRef } from 'react';
import { SELF_SERVICE_ROLES } from '@lib/roles';
import { X, Music, Eye, EyeOff, ArrowRight, Check, Camera } from 'lucide-react';
import { useAuth, EMAIL_NOT_CONFIRMED_MSG, CONFIRM_LINK_EXPIRED_MSG } from '@context/AuthContext';
import { useAuthModal } from '@context/AuthModalContext';
import { supabase } from '@/lib/supabase';
import UserAvatar from '@components/UserAvatar';
import { Input } from '@components/ui/input';
import { Button } from '@components/ui/button';
import GenrePicker from '@components/GenrePicker';
import { Checkbox } from '@components/ui/checkbox';

// ─── Login form ──────────────────────────────────────────────────────────────

export function LoginForm({ onSuccess, onSwitch, onQuickSignup }: { onSuccess: () => void; onSwitch: () => void; onQuickSignup: () => void }) {
  const { login, error, setError, requestPasswordReset } = useAuth();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'login' | 'forgot' | 'resend'>('login');
  const canResend = error === EMAIL_NOT_CONFIRMED_MSG || error === CONFIRM_LINK_EXPIRED_MSG;
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const ok = await login(form.identifier, form.password);
    setLoading(false);
    if (ok) onSuccess();
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMsg('');
    setResetLoading(true);
    const result = await requestPasswordReset(resetEmail);
    setResetLoading(false);
    if (result.ok) setResetSent(true);
    else setResetMsg(result.error || 'Er ging iets mis.');
  };

  if (mode === 'resend') {
    return (
      <ResendConfirmation
        initialEmail={form.identifier.includes('@') ? form.identifier.trim() : ''}
        onBack={() => { setError(''); setMode('login'); }}
      />
    );
  }

  if (mode === 'forgot') {
    return (
      <div>
        <h2 className="text-2xl font-bold text-white mb-1">Wachtwoord vergeten</h2>
        <p className="text-slate-400 text-sm mb-6">
          Vul je e-mailadres in en we sturen je een link om je wachtwoord opnieuw in te stellen.
        </p>

        {resetSent ? (
          <div className="text-center py-2">
            <div className="w-16 h-16 rounded-full bg-violet-600/20 border border-violet-500/30 flex items-center justify-center mx-auto mb-4">
              <Check size={28} className="text-violet-400" />
            </div>
            <p className="text-slate-300 text-sm leading-relaxed mb-6">
              Als er een account bestaat voor <span className="text-white font-medium">{resetEmail}</span>,
              ontvang je een e-mail met een herstellink.
            </p>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => { setMode('login'); setResetSent(false); setResetEmail(''); }}
            >
              Terug naar inloggen
            </Button>
          </div>
        ) : (
          <>
            {resetMsg && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
                {resetMsg}
              </div>
            )}
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">E-mailadres</label>
                <Input
                  type="email"
                  value={resetEmail}
                  onChange={e => { setResetEmail(e.target.value); setResetMsg(''); }}
                  placeholder="jouw@email.nl"
                  autoComplete="email"
                  required
                />
              </div>
              <Button type="submit" disabled={resetLoading || !resetEmail} className="w-full mt-1">
                {resetLoading
                  ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  : <>Herstellink versturen <ArrowRight size={16} /></>}
              </Button>
            </form>
            <p className="text-center text-sm text-slate-400 mt-5">
              <button
                onClick={() => { setMode('login'); setResetMsg(''); }}
                className="text-violet-400 hover:text-violet-300 font-medium transition-colors"
              >
                Terug naar inloggen
              </button>
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-2xl font-bold text-white mb-1">Welkom terug</h2>
      <p className="text-slate-400 text-sm mb-6">Log in op je h-orbit account</p>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
          {error}
          {canResend && (
            <button
              type="button"
              onClick={() => setMode('resend')}
              className="block mt-2 font-medium text-violet-300 hover:text-violet-200 underline underline-offset-2 transition-colors"
            >
              Nieuwe bevestigingslink sturen
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2">
            E-mailadres of gebruikersnaam
          </label>
          <Input
            type="text"
            value={form.identifier}
            onChange={e => { setForm(f => ({ ...f, identifier: e.target.value })); setError(''); }}
            placeholder="jouw@email.nl of gebruikersnaam"
            autoComplete="username"
            required
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium text-slate-300">Wachtwoord</label>
            <button
              type="button"
              onClick={() => { setError(''); setMode('forgot'); }}
              className="text-xs text-violet-400 hover:text-violet-300 transition-colors"
            >
              Vergeten?
            </button>
          </div>
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={e => { setForm(f => ({ ...f, password: e.target.value })); setError(''); }}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(v => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-1 transition-colors"
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={loading || !form.identifier || !form.password}
          className="w-full mt-1"
        >
          {loading ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <>Inloggen <ArrowRight size={16} /></>
          )}
        </Button>
      </form>

      <p className="text-center text-sm text-slate-400 mt-5">
        Nog geen account?{' '}
        <button onClick={onSwitch} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Aanmelden
        </button>
      </p>
      <p className="text-center text-xs text-slate-500 mt-3">
        Alleen luisteren en stemmen?{' '}
        <button onClick={onQuickSignup} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Snel account maken
        </button>
      </p>
    </div>
  );
}

// ─── Bevestigingsmail opnieuw sturen ─────────────────────────────────────────

function ResendButton({ email }: { email: string }) {
  const { resendConfirmation } = useAuth();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [msg, setMsg] = useState('');

  const send = async () => {
    setMsg('');
    setState('sending');
    const result = await resendConfirmation(email);
    if (result.ok) setState('sent');
    else { setState('idle'); setMsg(result.error || 'Er ging iets mis.'); }
  };

  return (
    <div className="mt-5">
      {state === 'sent' ? (
        <p className="text-sm text-green-400">Nieuwe link verstuurd. Gebruik de link uit déze mail.</p>
      ) : (
        <Button onClick={send} disabled={state === 'sending'} variant="secondary" className="w-full">
          {state === 'sending'
            ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            : 'Bevestigingsmail opnieuw sturen'}
        </Button>
      )}
      {msg && <p className="text-sm text-red-400 mt-2">{msg}</p>}
    </div>
  );
}

function ResendConfirmation({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const { resendConfirmation } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setLoading(true);
    const result = await resendConfirmation(email);
    setLoading(false);
    if (result.ok) setSent(true);
    else setMsg(result.error || 'Er ging iets mis.');
  };

  return (
    <div>
      <h2 className="text-2xl font-bold text-white mb-1">Nieuwe bevestigingslink</h2>
      <p className="text-slate-400 text-sm mb-6">
        Vul het e-mailadres in waarmee je je hebt aangemeld. We sturen je een nieuwe link om je account te activeren.
      </p>

      {sent ? (
        <div className="text-center py-2">
          <div className="w-16 h-16 rounded-full bg-violet-600/20 border border-violet-500/30 flex items-center justify-center mx-auto mb-4">
            <Check size={28} className="text-violet-400" />
          </div>
          <p className="text-slate-300 text-sm leading-relaxed mb-2">
            Als <span className="text-white font-medium">{email}</span> nog niet bevestigd is, staat er zo een nieuwe link in je inbox.
          </p>
          <p className="text-slate-500 text-xs leading-relaxed mb-6">
            Kijk ook in je spam of ongewenste e-mail, en gebruik de link uit de nieuwste mail.
          </p>
          <Button variant="ghost" className="w-full" onClick={onBack}>Terug naar inloggen</Button>
        </div>
      ) : (
        <>
          {msg && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
              {msg}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">E-mailadres</label>
              <Input
                type="email"
                value={email}
                onChange={e => { setEmail(e.target.value); setMsg(''); }}
                placeholder="jouw@email.nl"
                autoComplete="email"
                required
              />
            </div>
            <Button type="submit" disabled={loading || !email} className="w-full mt-1">
              {loading
                ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                : <>Link versturen <ArrowRight size={16} /></>}
            </Button>
          </form>
          <p className="text-center text-sm text-slate-400 mt-5">
            <button onClick={onBack} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
              Terug naar inloggen
            </button>
          </p>
        </>
      )}
    </div>
  );
}

// ─── Signup form ─────────────────────────────────────────────────────────────

const STEPS = ['Account', 'Profiel', 'Klaar'];

export function SignupForm({ onSuccess, onSwitch, onQuickSignup }: { onSuccess: () => void; onSwitch: () => void; onQuickSignup: () => void }) {
  const { signup, error, setError } = useAuth();
  const [step, setStep] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [form, setFormState] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    displayName: '',
    location: '',
    isArtist: false,
    isPodcaster: false,
    genre: '',
    agreeTerms: false,
  });

  const set = (key: string, val: any) => {
    setFormState(f => ({ ...f, [key]: val }));
    setFormErrors(e => ({ ...e, [key]: '' }));
  };

  useEffect(() => {
    return () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); };
  }, [avatarPreview]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const validateStep0 = () => {
    const errs: Record<string, string> = {};
    if (!form.username.trim()) errs.username = 'Gebruikersnaam is verplicht';
    else if (form.username.length < 3) errs.username = 'Minimaal 3 tekens';
    else if (!/^[a-zA-Z0-9_]+$/.test(form.username)) errs.username = 'Alleen letters, cijfers en _';
    if (!form.email.includes('@')) errs.email = 'Ongeldig e-mailadres';
    if (form.password.length < 6) errs.password = 'Minimaal 6 tekens';
    if (form.password !== form.confirmPassword) errs.confirmPassword = 'Wachtwoorden komen niet overeen';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 0 && !validateStep0()) return;
    setStep(s => s + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.agreeTerms) {
      setFormErrors({ agreeTerms: 'Je moet akkoord gaan met de voorwaarden' });
      return;
    }
    setLoading(true);
    const result = await signup({ ...form, avatarFile });
    setLoading(false);
    if (result?.ok) {
      result.needsConfirmation ? setConfirmationSent(true) : onSuccess();
    }
  };

  if (confirmationSent) {
    return (
      <div className="text-center py-4">
        <div className="w-16 h-16 rounded-full bg-violet-600/20 border border-violet-500/30 flex items-center justify-center mx-auto mb-4">
          <Check size={28} className="text-violet-400" />
        </div>
        <h2 className="text-xl font-bold text-white mb-2">Controleer je e-mail</h2>
        <p className="text-slate-400 text-sm leading-relaxed">
          We hebben een bevestigingslink gestuurd naar{' '}
          <span className="text-white font-medium">{form.email}</span>.
          Klik op de link om je account te activeren.
        </p>
        <p className="text-slate-500 text-xs leading-relaxed mt-3">
          Niets ontvangen? Kijk ook in je spam of ongewenste e-mail. Gebruik altijd de nieuwste mail — een nieuwe link maakt de vorige ongeldig.
        </p>
        <ResendButton email={form.email} />
        <Button onClick={onSuccess} variant="ghost" className="mt-3 w-full">Sluiten</Button>
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-2xl font-bold text-white mb-1">Account aanmaken</h2>
      <p className="text-slate-400 text-sm mb-5">Sluit je aan bij de Nederlandse muziekgemeenschap</p>

      {/* Step indicator */}
      <div className="flex items-center gap-1.5 mb-6">
        {STEPS.map((s, i) => (
          <div key={s} className="flex items-center gap-1.5 flex-1">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors shrink-0 ${
              i < step ? 'bg-violet-600 text-white' :
              i === step ? 'bg-violet-600/20 border border-violet-500 text-violet-400' :
              'bg-white/5 text-slate-500 border border-white/10'
            }`}>
              {i < step ? <Check size={12} /> : i + 1}
            </div>
            <span className={`text-xs hidden sm:block ${i <= step ? 'text-slate-300' : 'text-slate-600'}`}>{s}</span>
            {i < STEPS.length - 1 && (
              <div className={`flex-1 h-px ${i < step ? 'bg-violet-600/50' : 'bg-white/10'}`} />
            )}
          </div>
        ))}
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
          {error}
        </div>
      )}

      {/* Step 0: Account */}
      {step === 0 && (
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Gebruikersnaam *</label>
            <Input
              value={form.username}
              onChange={e => set('username', e.target.value)}
              placeholder="bijv. jandevries"
              className={formErrors.username ? 'border-red-500/50' : ''}
            />
            {formErrors.username && <p className="text-red-400 text-xs mt-1">{formErrors.username}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">E-mailadres *</label>
            <Input
              type="email"
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="jij@voorbeeld.nl"
              className={formErrors.email ? 'border-red-500/50' : ''}
            />
            {formErrors.email && <p className="text-red-400 text-xs mt-1">{formErrors.email}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Wachtwoord *</label>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={e => set('password', e.target.value)}
                placeholder="Minimaal 6 tekens"
                className={`pr-11 ${formErrors.password ? 'border-red-500/50' : ''}`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-1"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {formErrors.password && <p className="text-red-400 text-xs mt-1">{formErrors.password}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Wachtwoord bevestigen *</label>
            <Input
              type="password"
              value={form.confirmPassword}
              onChange={e => set('confirmPassword', e.target.value)}
              placeholder="••••••••"
              className={formErrors.confirmPassword ? 'border-red-500/50' : ''}
            />
            {formErrors.confirmPassword && <p className="text-red-400 text-xs mt-1">{formErrors.confirmPassword}</p>}
          </div>
          <Button onClick={handleNext} className="w-full mt-1">
            Volgende <ArrowRight size={16} />
          </Button>
        </div>
      )}

      {/* Step 1: Profile + avatar */}
      {step === 1 && (
        <div className="space-y-4">
          {/* Avatar picker */}
          <div className="flex flex-col items-center gap-2 pb-2">
            <div className="relative">
              <UserAvatar
                src={avatarPreview}
                name={form.displayName || form.username}
                size={80}
                className="ring-4 ring-white/10"
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="absolute bottom-0 right-0 w-7 h-7 bg-violet-600 hover:bg-violet-500 rounded-full flex items-center justify-center border-2 border-[#1e1833] transition-colors"
                title="Profielfoto kiezen"
              >
                <Camera size={13} className="text-white" />
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleAvatarChange}
              />
            </div>
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="text-xs text-violet-400 hover:text-violet-300 transition-colors"
            >
              {avatarPreview ? 'Andere foto kiezen' : 'Profielfoto toevoegen'}
            </button>
            <p className="text-xs text-slate-500">Optioneel · JPG, PNG of WebP</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Weergavenaam</label>
            <Input
              value={form.displayName}
              onChange={e => set('displayName', e.target.value)}
              placeholder="Je naam of artiestennaam"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Locatie</label>
            <Input
              value={form.location}
              onChange={e => set('location', e.target.value)}
              placeholder="bijv. Amsterdam, Nederland"
            />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-300">Wat maak je? <span className="font-normal text-slate-500">Allebei kan, of geen van beide</span></p>
            {SELF_SERVICE_ROLES.map(r => {
              const key = r.id === 'Artiest' ? 'isArtist' : 'isPodcaster';
              return (
                <label key={r.id}
                  className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${form[key] ? 'border-violet-500/40 bg-violet-600/10' : 'border-white/10 hover:border-violet-500/30'}`}
                >
                  <Checkbox
                    checked={form[key]}
                    onCheckedChange={(checked) => set(key, checked === true)}
                    className="shrink-0"
                  />
                  <div>
                    <p className="text-white text-sm font-medium">{r.label}</p>
                    <p className="text-slate-400 text-xs">{r.desc}</p>
                  </div>
                </label>
              );
            })}
            <p className="text-xs text-slate-500">Je kunt dit later altijd aanpassen in je instellingen.</p>
          </div>
          {form.isArtist && (
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">Primair genre</label>
              <GenrePicker value={form.genre} onChange={(val) => set('genre', val)} />
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <Button onClick={() => setStep(0)} variant="ghost" className="flex-1">Terug</Button>
            <Button onClick={handleNext} className="flex-1">Volgende <ArrowRight size={16} /></Button>
          </div>
        </div>
      )}

      {/* Step 2: Review & submit */}
      {step === 2 && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Avatar preview in summary */}
          <div className="flex items-center gap-4 p-4 bg-white/[0.03] border border-white/5 rounded-xl">
            <UserAvatar
              src={avatarPreview}
              name={form.displayName || form.username}
              size={52}
              className="ring-2 ring-white/10 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-white font-semibold text-sm truncate">{form.displayName || form.username}</p>
              <p className="text-slate-400 text-xs">@{form.username}</p>
              <p className="text-slate-500 text-xs mt-0.5">
                {[form.isArtist && `Artiest${form.genre ? ` · ${form.genre}` : ''}`, form.isPodcaster && 'Podcaster'].filter(Boolean).join(' + ') || 'Luisteraar'}
              </p>
            </div>
          </div>

          <div className="bg-white/[0.03] border border-white/5 rounded-xl px-4 py-3 space-y-2">
            {[
              { label: 'E-mail', value: form.email },
              ...(form.location ? [{ label: 'Locatie', value: form.location }] : []),
            ].map(item => (
              <div key={item.label} className="flex justify-between text-sm">
                <span className="text-slate-400">{item.label}</span>
                <span className="text-white font-medium">{item.value}</span>
              </div>
            ))}
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <Checkbox
              checked={form.agreeTerms}
              onCheckedChange={(checked) => set('agreeTerms', checked)}
              className="mt-0.5 shrink-0"
            />
            <span className="text-sm text-slate-300 leading-relaxed">
              Ik ga akkoord met de{' '}
              <a href="/voorwaarden" target="_blank" rel="noreferrer" className="text-violet-400 hover:underline">gebruiksvoorwaarden</a>
              {' '}en het{' '}
              <a href="/privacy" target="_blank" rel="noreferrer" className="text-violet-400 hover:underline">privacybeleid</a>.
            </span>
          </label>
          {formErrors.agreeTerms && (
            <p className="text-red-400 text-xs -mt-2">{formErrors.agreeTerms}</p>
          )}

          <div className="flex gap-2">
            <Button type="button" onClick={() => setStep(1)} variant="ghost" className="flex-1">Terug</Button>
            <Button type="submit" disabled={loading} className="flex-1">
              {loading
                ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                : <><Check size={16} /> Aanmelden</>
              }
            </Button>
          </div>
        </form>
      )}

      <p className="text-center text-sm text-slate-400 mt-5">
        Al een account?{' '}
        <button onClick={onSwitch} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Inloggen
        </button>
      </p>
      <p className="text-center text-xs text-slate-500 mt-3">
        Alleen luisteren en stemmen?{' '}
        <button onClick={onQuickSignup} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          Snel account maken
        </button>
      </p>
    </div>
  );
}

// ─── Quick account form (username + password only, no email) ────────────────

export function QuickSignupForm({ onSuccess, onBack }: { onSuccess: () => void; onBack: () => void }) {
  const { login, error, setError } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error: rpcError } = await supabase.rpc('create_quick_account', {
      p_username: username,
      p_password: password,
    });
    if (rpcError) {
      setError(rpcError.message);
      setLoading(false);
      return;
    }
    const ok = await login(username, password);
    setLoading(false);
    if (ok) onSuccess();
  };

  return (
    <div>
      <h2 className="text-2xl font-bold text-white mb-1">Snel account</h2>
      <p className="text-slate-400 text-sm mb-6">Alleen luisteren en stemmen — geen e-mail nodig.</p>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm px-4 py-3 rounded-xl mb-4">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2">Gebruikersnaam</label>
          <Input
            value={username}
            onChange={e => { setUsername(e.target.value); setError(''); }}
            placeholder="bijv. jandevries"
            autoComplete="username"
            required
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-300 mb-2">Wachtwoord</label>
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={e => { setPassword(e.target.value); setError(''); }}
              placeholder="Minimaal 6 tekens"
              autoComplete="new-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(v => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-1 transition-colors"
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <Button type="submit" disabled={loading || !username.trim() || password.length < 6} className="w-full mt-1">
          {loading ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <>Account maken <ArrowRight size={16} /></>
          )}
        </Button>
      </form>

      <p className="text-center text-sm text-slate-400 mt-5">
        <button onClick={onBack} className="text-violet-400 hover:text-violet-300 font-medium transition-colors">
          ← Terug
        </button>
      </p>
    </div>
  );
}

// ─── Modal shell ─────────────────────────────────────────────────────────────

export default function AuthModal() {
  const { isOpen, tab, open, close } = useAuthModal();
  const { setError } = useAuth();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [isOpen, close]);

  if (!isOpen) return null;

  const switchTab = (t: 'login' | 'signup' | 'quick') => {
    setError('');
    open(t);
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={close} />

      <div className="relative bg-[#1e1833] border border-white/10 rounded-2xl shadow-2xl shadow-black/60 w-full max-w-md max-h-[92vh] overflow-y-auto z-10">
        <button
          onClick={close}
          className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors z-10"
          aria-label="Sluiten"
        >
          <X size={18} />
        </button>

        <div className="p-6">
          <div className="flex items-center gap-2 mb-5 pr-8">
            <img src="/H-orbit-logo.png" alt="h-orbit" className="h-8 w-auto" />
          </div>

          {tab !== 'quick' && (
            <div className="flex border-b border-white/10 -mx-6 px-6 mb-6">
              <button
                onClick={() => switchTab('login')}
                className={`pb-3 px-1 mr-6 text-sm font-medium border-b-2 transition-colors ${
                  tab === 'login' ? 'border-violet-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-300'
                }`}
              >
                Inloggen
              </button>
              <button
                onClick={() => switchTab('signup')}
                className={`pb-3 px-1 text-sm font-medium border-b-2 transition-colors ${
                  tab === 'signup' ? 'border-violet-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-300'
                }`}
              >
                Aanmelden
              </button>
            </div>
          )}

          {tab === 'login' ? (
            <LoginForm onSuccess={close} onSwitch={() => switchTab('signup')} onQuickSignup={() => switchTab('quick')} />
          ) : tab === 'signup' ? (
            <SignupForm onSuccess={close} onSwitch={() => switchTab('login')} onQuickSignup={() => switchTab('quick')} />
          ) : (
            <QuickSignupForm onSuccess={close} onBack={() => switchTab('signup')} />
          )}
        </div>
      </div>
    </div>
  );
}
