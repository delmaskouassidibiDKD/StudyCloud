import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  RefreshCw,
  Eye,
  EyeOff,
  Check,
  Clock,
  Lock,
} from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { DnaLogo } from '../DnaLogo';
import { validatePasswordRules } from './AuthPage';
import { GmailBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock, AuthSecurityShield } from './AuthBrandIcons';
import { TurnstileGuard, type TurnstileGuardHandle } from './TurnstileGuard';

interface ForgotPasswordFlowProps {
  initialEmail?: string;
  onCancel: () => void;
  onPasswordResetSuccess: (email?: string) => void;
}

type Step = 'request' | 'verify' | 'success';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const CODE_VALIDITY_SEC = 10 * 60; // 10 minutes exactes
export const FP_ACTIVE_SESSION_KEY = 'sc_fp_active_session';
export const FP_BLOCKED_KEY = 'sc_fp_blocked_until';

export interface StoredFpActiveSession {
  email: string;
  expiresAtMs: number;
  dismissed?: boolean;
}

export function readStoredFpActiveSession(): StoredFpActiveSession | null {
  try {
    const raw = localStorage.getItem(FP_ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.email !== 'string' || !Number.isFinite(Number(parsed.expiresAtMs))) {
      localStorage.removeItem(FP_ACTIVE_SESSION_KEY);
      return null;
    }
    return {
      email: parsed.email.trim().toLowerCase(),
      expiresAtMs: Number(parsed.expiresAtMs),
      dismissed: Boolean(parsed.dismissed),
    };
  } catch {
    return null;
  }
}

function saveStoredFpActiveSession(session: StoredFpActiveSession | null) {
  try {
    if (!session) {
      localStorage.removeItem(FP_ACTIVE_SESSION_KEY);
    } else {
      localStorage.setItem(FP_ACTIVE_SESSION_KEY, JSON.stringify(session));
    }
  } catch {}
}

function readStoredFpBlockedUntil(): number {
  try {
    const raw = localStorage.getItem(FP_BLOCKED_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.blockedUntilMs || 0);
    if (ts > Date.now()) return ts;
    localStorage.removeItem(FP_BLOCKED_KEY);
    return 0;
  } catch {
    return 0;
  }
}

function saveStoredFpBlockedUntil(email: string, blockedUntilMs: number) {
  try {
    if (blockedUntilMs > Date.now()) {
      localStorage.setItem(FP_BLOCKED_KEY, JSON.stringify({ email, blockedUntilMs }));
    } else {
      localStorage.removeItem(FP_BLOCKED_KEY);
    }
  } catch {}
}

function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  return EMAIL_REGEX.test(email.trim());
}

function formatMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function ForgotPasswordFlow({
  initialEmail = '',
  onCancel,
  onPasswordResetSuccess,
}: ForgotPasswordFlowProps) {
  useAuthViewportLock();

  // Restaurer automatiquement une session de récupération encore active (< 10 min) même après sortie/retour
  const initialStored = React.useMemo(() => readStoredFpActiveSession(), []);
  const hasLiveStoredSession = Boolean(initialStored && initialStored.expiresAtMs > Date.now());
  const hadExpiredStoredSession = Boolean(initialStored && initialStored.expiresAtMs <= Date.now());

  const [step, setStep] = useState<Step>(() => (hasLiveStoredSession ? 'verify' : 'request'));
  const [accountEmail, setAccountEmail] = useState(() =>
    hasLiveStoredSession && initialStored?.email ? initialStored.email : initialEmail
  );
  const [accountEmailTouched, setAccountEmailTouched] = useState(false);
  const [cameViaExistingCode, setCameViaExistingCode] = useState(false);

  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    hadExpiredStoredSession
      ? 'Le délai de 10 minutes pour saisir le code envoyé précédemment est écoulé. Veuillez demander un nouveau code pour réessayer.'
      : null
  );
  const [infoNotice, setInfoNotice] = useState<string | null>(() =>
    hasLiveStoredSession
      ? 'Un code de vérification à 6 chiffres est en cours de validité pour cette adresse. Saisissez-le avant la fin du délai.'
      : null
  );
  const [codeExpiredBanner, setCodeExpiredBanner] = useState(false);

  // Décompteurs réels basés sur timestamps absolus (continuent en arrière-plan même si l'application est fermée)
  const [codeExpiresAtMs, setCodeExpiresAtMs] = useState<number>(() =>
    hasLiveStoredSession && initialStored ? initialStored.expiresAtMs : 0
  );
  const [codeRemainingSec, setCodeRemainingSec] = useState<number>(() =>
    hasLiveStoredSession && initialStored
      ? Math.max(0, Math.ceil((initialStored.expiresAtMs - Date.now()) / 1000))
      : 0
  );
  const [resendReadyAtMs, setResendReadyAtMs] = useState<number>(() =>
    hasLiveStoredSession && initialStored ? initialStored.expiresAtMs : 0
  );
  const [resendCooldownSec, setResendCooldownSec] = useState<number>(() =>
    hasLiveStoredSession && initialStored
      ? Math.max(0, Math.ceil((initialStored.expiresAtMs - Date.now()) / 1000))
      : 0
  );

  const [blockedUntilMs, setBlockedUntilMs] = useState<number>(() => readStoredFpBlockedUntil());
  const turnstileRef = useRef<TurnstileGuardHandle | null>(null);

  // Nettoyer une session expirée ou réactiver le verrouillage de persistance si session active
  useEffect(() => {
    if (hadExpiredStoredSession) {
      saveStoredFpActiveSession(null);
    } else if (hasLiveStoredSession && initialStored) {
      saveStoredFpActiveSession({
        email: initialStored.email,
        expiresAtMs: initialStored.expiresAtMs,
        dismissed: false,
      });
    }
  }, [hadExpiredStoredSession, hasLiveStoredSession, initialStored]);

  const syncTimers = useCallback(() => {
    const now = Date.now();
    const nextCodeRem = codeExpiresAtMs > 0 ? Math.max(0, Math.ceil((codeExpiresAtMs - now) / 1000)) : 0;
    const nextResendRem = resendReadyAtMs > 0 ? Math.max(0, Math.ceil((resendReadyAtMs - now) / 1000)) : 0;
    setCodeRemainingSec(nextCodeRem);
    setResendCooldownSec(nextResendRem);

    if (step === 'verify' && codeExpiresAtMs > 0 && nextCodeRem === 0) {
      setCodeExpiredBanner(true);
      setInfoNotice(null);
      saveStoredFpActiveSession(null);
    }

    if (blockedUntilMs > 0 && blockedUntilMs <= now) {
      setBlockedUntilMs(0);
      saveStoredFpBlockedUntil('', 0);
    }
  }, [step, codeExpiresAtMs, resendReadyAtMs, blockedUntilMs]);

  useEffect(() => {
    syncTimers();
    const id = window.setInterval(syncTimers, 500);
    const onWake = () => syncTimers();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
    };
  }, [syncTimers]);

  const isBlocked = blockedUntilMs > Date.now();
  const formatBlockedRemaining = () => {
    const ms = Math.max(0, blockedUntilMs - Date.now());
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}min`;
    if (m > 0) return `${m}min ${s.toString().padStart(2, '0')}s`;
    return `${s}s`;
  };

  // Étape 1 : Demande d'envoi du code sécurisé (verrouillé 10 min tant qu'un code est actif, 5 demandes / 24h en arrière-plan)
  const triggerResetCodeRequest = async (isResendAction: boolean) => {
    const cleanEmail = accountEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Veuillez renseigner votre adresse email.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError("Le format de votre adresse email est invalide (ex : exemple@gmail.com).");
      return;
    }

    // Bloquer tout renvoi côté client si les 10 minutes ne sont pas encore écoulées (double vérification serveur)
    if (isResendAction && (codeRemainingSec > 0 || resendCooldownSec > 0)) {
      setError(
        `Un code est déjà en cours de validité. Veuillez patienter la fin du délai (${formatMMSS(Math.max(codeRemainingSec, resendCooldownSec))}) avant d’en demander un nouveau.`
      );
      return;
    }

    if (isResendAction) {
      setIsResending(true);
    } else {
      setIsLoading(true);
    }
    setError(null);
    setInfoNotice(null);

    try {
      const turnstileToken = (await turnstileRef.current?.getToken(9000)) || '';
      if (!turnstileToken) {
        setError('Vérification de sécurité en cours ou connexion instable. Veuillez patienter une seconde puis réessayer.');
        turnstileRef.current?.reset();
        return;
      }
      const res: any = await StudyCloudAPI.requestPasswordReset(cleanEmail, turnstileToken);
      const validSec = Number(res?.expiresInSeconds) > 0 ? Number(res.expiresInSeconds) : CODE_VALIDITY_SEC;
      const now = Date.now();
      const parsedExpMs = res?.expiresAt ? Date.parse(res.expiresAt) : NaN;
      const expiresAtMs = Number.isFinite(parsedExpMs) && parsedExpMs > now ? parsedExpMs : now + validSec * 1000;

      setAccountEmail(cleanEmail);
      setCodeExpiresAtMs(expiresAtMs);
      setResendReadyAtMs(expiresAtMs);
      setCodeRemainingSec(Math.max(1, Math.ceil((expiresAtMs - now) / 1000)));
      setResendCooldownSec(Math.max(1, Math.ceil((expiresAtMs - now) / 1000)));
      setCodeExpiredBanner(false);
      setCameViaExistingCode(false);
      setResetCode('');
      saveStoredFpActiveSession({ email: cleanEmail, expiresAtMs, dismissed: false });
      setInfoNotice(
        res?.message ||
          'Si un compte StudyCloud est associé à cette adresse, un code de vérification à 6 chiffres vient d’être envoyé (valable 10 minutes).'
      );
      setStep('verify');
    } catch (err: any) {
      const errData = err?.data || {};
      if (errData.isBlocked && errData.blockedUntil) {
        const ts = Date.parse(errData.blockedUntil);
        if (Number.isFinite(ts) && ts > Date.now()) {
          setBlockedUntilMs(ts);
          saveStoredFpBlockedUntil(cleanEmail, ts);
        }
        saveStoredFpActiveSession(null);
        setError(
          err?.message ||
            'Votre limite de demandes pour aujourd’hui est expirée. Vous ne pouvez plus demander de code pour le moment.'
        );
        return;
      }
      if (errData.isCooldown) {
        const parsedServerExp = errData.activeCodeExpiresAt ? Date.parse(errData.activeCodeExpiresAt) : NaN;
        const retrySec = Number(errData.retryAfterSec) > 0 ? Number(errData.retryAfterSec) : 0;
        const activeExpMs =
          Number.isFinite(parsedServerExp) && parsedServerExp > Date.now()
            ? parsedServerExp
            : retrySec > 0
              ? Date.now() + retrySec * 1000
              : 0;
        if (activeExpMs > Date.now()) {
          setAccountEmail(cleanEmail);
          setCodeExpiresAtMs(activeExpMs);
          setResendReadyAtMs(activeExpMs);
          setCodeRemainingSec(Math.max(1, Math.ceil((activeExpMs - Date.now()) / 1000)));
          setResendCooldownSec(Math.max(1, Math.ceil((activeExpMs - Date.now()) / 1000)));
          setCodeExpiredBanner(false);
          setCameViaExistingCode(false);
          saveStoredFpActiveSession({ email: cleanEmail, expiresAtMs: activeExpMs, dismissed: false });
          setInfoNotice(
            'Un code de sécurité est déjà en cours de validité pour cette adresse. Saisissez le code reçu par email avant la fin du délai.'
          );
          setStep('verify');
          setError(null);
          return;
        }
      }
      setError(err?.message || 'Impossible de contacter le serveur. Veuillez réessayer.');
    } finally {
      turnstileRef.current?.reset();
      setIsLoading(false);
      setIsResending(false);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerResetCodeRequest(false);
  };

  // Étape 2 : Validation du code à 6 chiffres + définition & confirmation du nouveau mot de passe
  const handleFinalReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = accountEmail.trim().toLowerCase();
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      setError('Veuillez renseigner une adresse email valide.');
      return;
    }

    const cleanCode = resetCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Veuillez saisir le code exact à 6 chiffres reçu par email.');
      return;
    }

    if (codeExpiresAtMs > 0 && codeRemainingSec === 0) {
      setCodeExpiredBanner(true);
      saveStoredFpActiveSession(null);
      setError('Le délai de 10 minutes pour saisir ce code est écoulé. Cliquez sur « Renvoyer un nouveau code » pour réessayer.');
      return;
    }

    const pwdRules = validatePasswordRules(newPassword);
    if (!pwdRules.isValid) {
      setError(
        pwdRules.message ||
          'Le mot de passe doit comporter au moins 6 caractères et contenir des lettres, des chiffres et un caractère spécial (@, #, !, ...).'
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas. Veuillez vérifier votre saisie.');
      return;
    }

    setIsLoading(true);
    try {
      const res: any = await StudyCloudAPI.resetPassword({
        email: cleanEmail,
        code: cleanCode,
        newPassword,
      });

      if (res?.success) {
        saveStoredFpActiveSession(null);
        saveStoredFpBlockedUntil('', 0);
        try {
          localStorage.removeItem('sc_login_lockout');
        } catch {}
        setStep('success');
      } else {
        setError(res?.error || 'Code invalide ou expiré.');
      }
    } catch (err: any) {
      if (err?.data?.codeInvalidated || err?.status === 429) {
        saveStoredFpActiveSession(null);
        setCodeExpiresAtMs(0);
        setResendReadyAtMs(0);
        setCodeRemainingSec(0);
        setResendCooldownSec(0);
      }
      setError(err?.message || 'Code invalide ou expiré. Veuillez vérifier ou demander un nouveau code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelFlow = () => {
    if (step === 'verify' && codeExpiresAtMs > Date.now() && accountEmail.trim()) {
      saveStoredFpActiveSession({
        email: accountEmail.trim().toLowerCase(),
        expiresAtMs: codeExpiresAtMs,
        dismissed: true,
      });
    } else if (codeExpiresAtMs <= Date.now()) {
      saveStoredFpActiveSession(null);
    }
    onCancel();
  };

  const stepOrder: { id: Step; num: string; title: string; desc: string }[] = [
    { id: 'request', num: '01', title: 'Adresse du compte', desc: 'Envoi d’un code à usage unique' },
    { id: 'verify', num: '02', title: 'Code & mot de passe', desc: 'Saisie du code et nouveau mot de passe' },
    { id: 'success', num: '03', title: 'Accès rétabli', desc: 'Votre nouveau mot de passe est actif' },
  ];
  const currentStepIdx = stepOrder.findIndex((s) => s.id === step);

  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const waitBeforeResendSec = Math.max(codeRemainingSec, resendCooldownSec);
  const canResendNow = !isResending && !isBlocked && waitBeforeResendSec === 0 && isValidEmail(accountEmail);
  const isCodeExpiredNow = step === 'verify' && (codeExpiredBanner || (codeExpiresAtMs > 0 && codeRemainingSec === 0));

  return (
    <div
      className="sc-auth-viewport z-[99998] text-white"
      style={AUTH_CANVAS_STYLE}
    >
      <AuthSecurityShield />
      <div
        className="sc-auth-center-wrap min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 lg:px-8"
        style={{
          paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Cadre principal structuré, carré et sans clignotement GPU */}
        <div className="relative z-10 w-full max-w-5xl bg-[#141a42] border border-white/20 rounded-[4px] overflow-hidden shadow-2xl">
          {/* Compte à rebours toujours EN HAUT à l'étape de saisie du code — grand, encadré et en rouge */}
          {step === 'verify' && codeExpiresAtMs > 0 && (
            <div
              className="w-full px-4 sm:px-6 py-3 bg-red-600/20 border-b-2 border-red-500 flex flex-wrap items-center justify-between gap-3"
              title="Temps de validité restant pour votre code de sécurité"
            >
              <div className="flex items-center gap-2.5 text-red-100 min-w-0">
                <div className="w-8 h-8 rounded-[4px] bg-red-600 border border-red-300/70 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4 text-white" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-red-200 leading-none">
                    Validité du code de sécurité
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-white mt-0.5 leading-tight">
                    {codeRemainingSec > 0
                      ? 'Saisissez le code reçu par email avant expiration'
                      : 'Ce code a expiré — demandez un nouveau code ci-dessous'}
                  </p>
                </div>
              </div>
              <div className="px-4 py-1.5 rounded-[4px] bg-red-600 border-2 border-red-300 shadow-[0_0_16px_rgba(239,68,68,0.45)] flex items-center justify-center shrink-0">
                <span className="font-mono font-black text-xl sm:text-2xl tracking-wider text-white tabular-nums leading-none">
                  {formatMMSS(codeRemainingSec)}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche : Étapes & garanties de sécurité */}
            <aside className="md:col-span-4 bg-white/[0.04] border-b md:border-b-0 md:border-r border-white/15 p-5 sm:p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-white/12 notranslate select-none">
                  <div className="flex items-center gap-2.5">
                    <DnaLogo className="w-9 h-9 shrink-0" glow={false} />
                    <div className="flex flex-col leading-tight">
                      <h1 className="font-black tracking-tight text-lg leading-none">
                        <span className="text-orange-500">Study</span>
                        <span className="text-blue-400">Cloud</span>
                      </h1>
                      <p className="text-[8.5px] text-white/55 font-bold uppercase tracking-[0.16em] mt-1">
                        DKD TECHNOLOGIES
                      </p>
                    </div>
                  </div>
                  <span className="md:hidden text-[11px] font-mono font-bold text-orange-300 px-2 py-0.5 rounded-[3px] bg-white/[0.08] border border-white/20">
                    {currentStepIdx + 1}/3
                  </span>
                </div>

                <div className="hidden md:block divide-y divide-white/12 border-t border-b border-white/12">
                  {stepOrder.map((item, idx) => {
                    const isDone = idx < currentStepIdx || step === 'success';
                    const isCurrent = idx === currentStepIdx && step !== 'success';
                    return (
                      <div
                        key={item.id}
                        className={`py-3.5 flex items-start gap-3 ${!isDone && !isCurrent ? 'opacity-55' : ''}`}
                      >
                        <span
                          className={`w-6 h-6 rounded-[3px] text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border ${
                            isDone
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                              : isCurrent
                                ? 'bg-[#EA580C] border-orange-400/50 text-white'
                                : 'bg-white/[0.08] border-white/25 text-white/75'
                          }`}
                        >
                          {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : item.num}
                        </span>
                        <div className="min-w-0">
                          <p className={`text-xs font-bold ${isCurrent || isDone ? 'text-white' : 'text-white/85'}`}>
                            {item.title}
                          </p>
                          <p className="text-[11px] text-white/55 mt-0.5 leading-relaxed">{item.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="hidden md:block text-[11px] text-white/50 leading-relaxed">
                Un code temporaire vous est envoyé par email afin de sécuriser la réinitialisation de votre mot de passe.
              </p>
            </aside>

            {/* Colonne droite : Formulaires */}
            <div className="md:col-span-8 p-5 sm:p-7 lg:p-8 flex flex-col justify-center">
              {/* Bannière limite journalière expirée si bloqué */}
              {isBlocked && (
                <div className="mb-4 p-3.5 rounded-[4px] bg-amber-500/12 border border-amber-400/45 text-amber-100 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>Limite de demandes atteinte pour aujourd’hui</span>
                  </div>
                  <p className="text-[11.5px] text-amber-100/85 leading-relaxed">
                    Votre limite de demandes pour aujourd’hui est expirée. Vous ne pouvez plus demander de code pour le moment. Temps d’attente restant : <strong>{formatBlockedRemaining()}</strong>.
                  </p>
                </div>
              )}

              {/* ── ÉTAPE 1 : ADRESSE EMAIL ── */}
              {step === 'request' && (
                <div>
                  <div className="pb-4 mb-5 border-b border-white/12">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                      Étape 1 sur 2 · Récupération sécurisée
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                      Mot de passe oublié
                    </h2>
                    <p className="text-xs sm:text-sm text-white/65 mt-1 leading-relaxed">
                      Indiquez l’adresse email de votre compte StudyCloud pour recevoir un code de vérification à usage unique valable 10 minutes.
                    </p>
                  </div>

                  <form onSubmit={handleRequestSubmit} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="fp-email" className="text-xs font-semibold text-white/90 block">
                          Adresse email du compte <span className="text-orange-400">*</span>
                        </label>
                        {accountEmail.trim().length > 0 && isValidEmail(accountEmail) && (
                          <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Format valide
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="fp-email"
                          type="email"
                          value={accountEmail}
                          onChange={(e) => {
                            setAccountEmail(e.target.value);
                            if (error) setError(null);
                          }}
                          onBlur={() => setAccountEmailTouched(true)}
                          placeholder="exemple@gmail.com"
                          required
                          autoFocus
                          disabled={isBlocked || isLoading}
                          className={`w-full h-11 pl-3.5 pr-10 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 outline-none transition-colors bg-white/[0.10] ${
                            accountEmail.trim().length > 0 && !isValidEmail(accountEmail) && (accountEmail.includes('@') || accountEmailTouched)
                              ? 'border border-red-400 focus:ring-1 focus:ring-red-400/40'
                              : accountEmail.trim().length > 0 && isValidEmail(accountEmail)
                                ? 'border border-emerald-400 focus:ring-1 focus:ring-emerald-400/40'
                                : 'border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40'
                          }`}
                        />
                        {accountEmail.trim().length > 0 && isValidEmail(accountEmail) && (
                          <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                        )}
                        {accountEmail.trim().length > 0 && !isValidEmail(accountEmail) && (accountEmail.includes('@') || accountEmailTouched) && (
                          <AlertTriangle className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-400" />
                        )}
                      </div>
                      {accountEmail.trim().length > 0 && !isValidEmail(accountEmail) && (accountEmail.includes('@') || accountEmailTouched) && (
                        <p className="text-[11px] text-red-300 font-medium mt-1">
                          Format invalide (ex : nom@gmail.com)
                        </p>
                      )}
                    </div>

                    {error && (
                      <div className="p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-400/45 text-red-100 text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <span className="leading-relaxed">{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isBlocked || isLoading}
                      className="w-full h-11 px-5 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isLoading ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Envoi du code en cours...</span>
                        </>
                      ) : (
                        <span>Recevoir le code par email</span>
                      )}
                    </button>
                  </form>

                  <div className="mt-5 pt-4 border-t border-white/12 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <button
                      type="button"
                      onClick={handleCancelFlow}
                      className="text-white/75 hover:text-white inline-flex items-center gap-1.5 font-semibold transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Retour à la connexion</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setInfoNotice(null);
                        setCameViaExistingCode(true);
                        setStep('verify');
                      }}
                      className="text-orange-400 hover:text-orange-300 font-semibold transition-colors cursor-pointer"
                    >
                      J’ai déjà reçu un code
                    </button>
                  </div>
                </div>
              )}

              {/* ── ÉTAPE 2 : SAISIE DU CODE + NOUVEAU MOT DE PASSE + CONFIRMATION ── */}
              {step === 'verify' && (
                <div>
                  <div className="pb-3.5 mb-4 border-b border-white/12">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-0.5">
                      Étape 2 sur 2 · Vérification & nouveau mot de passe
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                      Définissez votre nouveau mot de passe
                    </h2>
                  </div>

                  {isCodeExpiredNow && (
                    <div className="mb-4 p-3.5 rounded-[4px] bg-red-600/20 border-2 border-red-400/75 text-red-100 space-y-2">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                        <div className="text-xs leading-relaxed">
                          <p className="font-bold text-red-100 uppercase tracking-wide text-[11px] mb-0.5">
                            Délai écoulé — Code expiré
                          </p>
                          <p>
                            Le temps de 10 minutes pour saisir le code envoyé par email est écoulé. Ce code n’est plus valide ; veuillez demander un nouveau code pour réessayer.
                          </p>
                        </div>
                      </div>
                      {!isBlocked && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            disabled={!canResendNow}
                            onClick={() => triggerResetCodeRequest(true)}
                            className="h-9 px-4 rounded-[4px] font-bold text-xs text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-300/40 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isResending ? 'animate-spin' : ''}`} />
                            <span>{isResending ? 'Envoi en cours...' : 'Renvoyer un nouveau code'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {!isCodeExpiredNow && infoNotice && (
                    <div className="mb-4 p-3 rounded-[4px] bg-emerald-500/15 border border-emerald-400/45 flex items-start gap-2.5 text-emerald-100 text-xs leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                      <span>{infoNotice}</span>
                    </div>
                  )}

                  <form onSubmit={handleFinalReset} className="space-y-4">
                    {/* Adresse email (modifiable si l'utilisateur est passé par "J'ai déjà un code" ou veut corriger) */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="fp-verify-email" className="text-xs font-semibold text-white/90">
                          Adresse email du compte <span className="text-orange-400">*</span>
                        </label>
                        {!cameViaExistingCode && (
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setInfoNotice(null);
                              setStep('request');
                            }}
                            className="text-[11px] font-semibold text-orange-400 hover:text-orange-300 cursor-pointer"
                          >
                            Changer d’adresse
                          </button>
                        )}
                      </div>

                      {cameViaExistingCode || !accountEmail.trim() ? (
                        <input
                          id="fp-verify-email"
                          type="email"
                          value={accountEmail}
                          onChange={(e) => {
                            setAccountEmail(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="exemple@gmail.com"
                          required
                          className="w-full h-10.5 px-3.5 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                        />
                      ) : (
                        <div className="h-10.5 px-3.5 rounded-[4px] bg-white/[0.08] border border-white/22 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                              <GmailBrandLogo size={15} />
                            </span>
                            <span className="text-sm font-mono font-semibold text-white truncate">
                              {accountEmail}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-[3px] bg-white/[0.08] border border-white/18 text-white/75 shrink-0">
                            Ciblé
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Code OTP à 6 chiffres + bouton Renvoyer */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label htmlFor="fp-otp-code" className="text-xs font-semibold text-white/90">
                          Code de vérification à 6 chiffres <span className="text-orange-400">*</span>
                        </label>
                        <button
                          type="button"
                          disabled={!canResendNow}
                          onClick={() => triggerResetCodeRequest(true)}
                          className="text-[11px] font-semibold text-orange-400 hover:text-orange-300 disabled:text-white/40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1"
                        >
                          <RefreshCw className={`w-3 h-3 ${isResending ? 'animate-spin' : ''}`} />
                          <span>
                            {isResending
                              ? 'Envoi...'
                              : isBlocked
                                ? 'Limite atteinte'
                                : waitBeforeResendSec > 0
                                  ? `Renvoyer disponible dans ${formatMMSS(waitBeforeResendSec)}`
                                  : 'Renvoyer un nouveau code'}
                          </span>
                        </button>
                      </div>
                      <input
                        id="fp-otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={resetCode}
                        onChange={(e) => {
                          setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          if (error) setError(null);
                        }}
                        placeholder="000000"
                        required
                        autoFocus
                        className="w-full h-11 px-3.5 rounded-[4px] text-center text-lg font-mono font-black tracking-[0.35em] text-orange-300 placeholder-white/35 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                      />
                      <p className="text-[11px] text-white/55 mt-1">
                        Consultez votre boîte de réception (et le dossier Spams / Courriers indésirables).
                      </p>
                    </div>

                    {/* Nouveau mot de passe + Confirmation côte à côte sur PC */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label htmlFor="fp-new-pwd" className="text-xs font-semibold text-white/90 mb-1 block">
                          Nouveau mot de passe <span className="text-orange-400">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="fp-new-pwd"
                            type={showPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => {
                              setNewPassword(e.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="Nouveau mot de passe"
                            required
                            autoComplete="new-password"
                            className="w-full h-10.5 pl-3.5 pr-10 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                            title={showPassword ? 'Masquer' : 'Afficher'}
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="fp-confirm-pwd" className="text-xs font-semibold text-white/90 mb-1 block">
                          Confirmer le mot de passe <span className="text-orange-400">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="fp-confirm-pwd"
                            type={showConfirmPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="Retapez le mot de passe"
                            required
                            autoComplete="new-password"
                            className={`w-full h-10.5 pl-3.5 pr-10 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] outline-none transition-colors ${
                              passwordsMismatch
                                ? 'border border-red-400 focus:ring-1 focus:ring-red-400/40'
                                : passwordsMatch
                                  ? 'border border-emerald-400 focus:ring-1 focus:ring-emerald-400/40'
                                  : 'border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                            title={showConfirmPassword ? 'Masquer' : 'Afficher'}
                          >
                            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {passwordsMismatch && (
                          <p className="text-[11px] text-red-300 font-medium mt-1">
                            Les mots de passe ne correspondent pas.
                          </p>
                        )}
                        {passwordsMatch && (
                          <p className="text-[11px] text-emerald-300 font-medium mt-1">
                            Les mots de passe correspondent.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Critères de robustesse */}
                    <div className="px-3.5 py-2.5 rounded-[4px] bg-white/[0.07] border border-white/18 space-y-1.5">
                      <p className="text-[11px] font-semibold text-white/80">Exigences du mot de passe :</p>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                        <span className={`flex items-center gap-1.5 font-medium ${newPassword.length >= 6 ? 'text-emerald-300' : 'text-white/65'}`}>
                          <span>{newPassword.length >= 6 ? '✓' : '—'}</span>
                          <span>Min. 6 caractères</span>
                        </span>
                        <span className={`flex items-center gap-1.5 font-medium ${/[a-zA-Z]/.test(newPassword) ? 'text-emerald-300' : 'text-white/65'}`}>
                          <span>{/[a-zA-Z]/.test(newPassword) ? '✓' : '—'}</span>
                          <span>Des lettres (a-z)</span>
                        </span>
                        <span className={`flex items-center gap-1.5 font-medium ${/[0-9]/.test(newPassword) ? 'text-emerald-300' : 'text-white/65'}`}>
                          <span>{/[0-9]/.test(newPassword) ? '✓' : '—'}</span>
                          <span>Des chiffres (0-9)</span>
                        </span>
                        <span className={`flex items-center gap-1.5 font-medium ${/[^a-zA-Z0-9]/.test(newPassword) ? 'text-emerald-300' : 'text-white/65'}`}>
                          <span>{/[^a-zA-Z0-9]/.test(newPassword) ? '✓' : '—'}</span>
                          <span>Spécial (@, #, !)</span>
                        </span>
                      </div>
                    </div>

                    {error && (
                      <div className="p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-400/45 text-red-100 text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <span className="leading-relaxed">{error}</span>
                      </div>
                    )}

                    <div className="pt-2 border-t border-white/12 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={handleCancelFlow}
                        className="h-11 px-4 rounded-[4px] font-semibold text-xs text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Annuler</span>
                      </button>

                      <button
                        type="submit"
                        disabled={isLoading || isCodeExpiredNow}
                        className="flex-1 sm:flex-none h-11 px-6 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isLoading ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Mise à jour...</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-4 h-4" />
                            <span>Enregistrer mon mot de passe</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Protection anti-bot silencieuse (invisible pour les utilisateurs normaux) */}
              {step !== 'success' && (
                <TurnstileGuard ref={turnstileRef} action="password_reset" />
              )}

              {/* ── ÉTAPE 3 : CONFIRMATION FINALE ── */}
              {step === 'success' && (
                <div className="space-y-5 py-2">
                  <div className="w-12 h-12 rounded-[4px] bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-300">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-300 mb-1">
                      Récupération terminée
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                      Mot de passe mis à jour avec succès
                    </h2>
                    <p className="text-xs sm:text-sm text-white/70 mt-1.5 leading-relaxed">
                      Votre nouveau mot de passe est maintenant actif. Un email de confirmation vous a été envoyé et vous pouvez vous connecter à votre espace StudyCloud.
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/12 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onPasswordResetSuccess(accountEmail.trim().toLowerCase())}
                      className="w-full sm:w-auto h-11 px-7 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer"
                    >
                      Se connecter maintenant
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
