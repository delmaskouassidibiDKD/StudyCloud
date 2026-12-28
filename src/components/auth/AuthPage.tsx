import React, { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff, ArrowLeft, AlertCircle, CheckCircle2, X, ChevronRight, ChevronUp, Clock, Fingerprint } from 'lucide-react';
import { StudyCloudAPI, getLegalPortalUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { DnaLogo } from '../DnaLogo';
import { LanguageSelector } from '../LanguageSelector';
import { EmailPendingVerification } from './EmailPendingVerification';
import { PhonePushNotification } from './PhonePushNotification';
import { ForgotPasswordFlow, readStoredFpActiveSession, FP_ACTIVE_SESSION_KEY } from './ForgotPasswordFlow';
import { GmailBrandLogo, GoogleBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock, AuthSecurityShield } from './AuthBrandIcons';
import { isPasskeySupported, authenticateWithBrowserPasskey, mapWebAuthnErrorToFrench } from '../../utils/webauthn';
import { TurnstileGuard, type TurnstileGuardHandle } from './TurnstileGuard';

const LOGIN_LOCKOUT_STORAGE_KEY = 'sc_login_lockout';

interface StoredLoginLockout {
  email: string;
  lockedUntilMs: number;
  lockStage: number;
}

function readStoredLoginLockout(): StoredLoginLockout | null {
  try {
    const raw = localStorage.getItem(LOGIN_LOCKOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const ts = Number(parsed?.lockedUntilMs || 0);
    if (!parsed?.email || !Number.isFinite(ts) || ts <= Date.now()) {
      localStorage.removeItem(LOGIN_LOCKOUT_STORAGE_KEY);
      return null;
    }
    return {
      email: String(parsed.email).trim().toLowerCase(),
      lockedUntilMs: ts,
      lockStage: Number(parsed.lockStage || 1),
    };
  } catch {
    return null;
  }
}

function saveStoredLoginLockout(lock: StoredLoginLockout | null) {
  try {
    if (!lock || lock.lockedUntilMs <= Date.now()) {
      localStorage.removeItem(LOGIN_LOCKOUT_STORAGE_KEY);
    } else {
      localStorage.setItem(LOGIN_LOCKOUT_STORAGE_KEY, JSON.stringify(lock));
    }
  } catch {}
}

function formatLoginLockCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}h ${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`;
  }
  if (m > 0) {
    return `${m} min ${s.toString().padStart(2, '0')} s`;
  }
  return `${s} s`;
}

interface AuthPageProps {
  onBack?: () => void;
}

type AuthMode = 'choose' | 'login' | 'register';

const GOOGLE_CLIENT_ID =
  import.meta.env?.VITE_GOOGLE_CLIENT_ID ||
  '447906836160-cetqimg26feeu41saj58tmmnnnj8ebfa.apps.googleusercontent.com';

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  return EMAIL_REGEX.test(email.trim());
}

export function validatePasswordRules(pwd: string): {
  isValid: boolean;
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
  message?: string;
} {
  const hasMinLength = pwd.length >= 6;
  const hasLetter = /[a-zA-Z]/.test(pwd);
  const hasNumber = /[0-9]/.test(pwd);
  const hasSpecialChar = /[^a-zA-Z0-9]/.test(pwd);

  const isValid = hasMinLength && hasLetter && hasNumber && hasSpecialChar;

  let message = '';
  if (!hasMinLength) {
    message = 'Le mot de passe doit comporter au moins 6 caractères.';
  } else if (!hasLetter) {
    message = 'Le mot de passe doit contenir des lettres.';
  } else if (!hasNumber) {
    message = 'Le mot de passe doit contenir des chiffres.';
  } else if (!hasSpecialChar) {
    message = 'Le mot de passe doit contenir des caractères spéciaux (ex: @, #, $, !, etc.).';
  }

  return {
    isValid,
    hasMinLength,
    hasLetter,
    hasNumber,
    hasSpecialChar,
    message,
  };
}

export function AuthPage({ onBack }: AuthPageProps) {
  useAuthViewportLock();
  const { loginWithToken } = useAuth();
  const registerTurnstileRef = useRef<TurnstileGuardHandle | null>(null);

  // Mode direct : 'login' par défaut pour afficher la connexion immédiatement, ou 'register' si redirection
  const [mode, setMode] = useState<AuthMode>(() => {
    const saved = localStorage.getItem('sc_auth_redirect_mode');
    if (saved === 'register' || saved === 'login') return saved;
    return 'login';
  });
  // En mode inscription, le formulaire email est replié par défaut : l'utilisateur choisit d'abord entre "S'inscrire avec email" et "S'inscrire avec Google"
  const [showRegisterEmailForm, setShowRegisterEmailForm] = useState<boolean>(() => {
    return localStorage.getItem('sc_auth_redirect_mode') === 'register' && Boolean(localStorage.getItem('sc_auth_prefill_email'));
  });
  const [email, setEmail] = useState(() => {
    const prefill = localStorage.getItem('sc_auth_prefill_email');
    if (prefill) return prefill;
    const activeFp = readStoredFpActiveSession();
    if (activeFp && activeFp.expiresAtMs > Date.now() && !activeFp.dismissed) {
      return activeFp.email;
    }
    const activeLock = readStoredLoginLockout();
    if (activeLock && activeLock.lockedUntilMs > Date.now()) {
      return activeLock.email;
    }
    return '';
  });
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [name, setName] = useState(() => {
    return localStorage.getItem('sc_auth_prefill_name') || '';
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const passkeyAvailable = React.useMemo(() => isPasskeySupported(), []);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // Message informatif professionnel si compte non trouvé lors d'une tentative de connexion (Email ou Google)
  const [accountNotFoundNotice, setAccountNotFoundNotice] = useState<string | null>(() => {
    return localStorage.getItem('sc_auth_redirect_notice') || null;
  });

  // Écouter les redirections automatiques d'authentification (ex: tentative de connexion Google sans compte existant)
  React.useEffect(() => {
    const handleRedirectEvent = () => {
      const savedMode = localStorage.getItem('sc_auth_redirect_mode');
      const savedNotice = localStorage.getItem('sc_auth_redirect_notice');
      const savedEmail = localStorage.getItem('sc_auth_prefill_email');
      const savedName = localStorage.getItem('sc_auth_prefill_name');
      if (savedMode === 'register' || savedMode === 'login') {
        setMode(savedMode);
        setShowRegisterEmailForm(savedMode === 'register' && Boolean(savedEmail));
        setPendingVerificationEmail(null);
      }
      if (savedNotice) {
        setAccountNotFoundNotice(savedNotice);
      }
      if (savedEmail) {
        setEmail(savedEmail);
      }
      if (savedName) {
        setName(savedName);
      }
      localStorage.removeItem('sc_auth_redirect_mode');
      localStorage.removeItem('sc_auth_redirect_notice');
      localStorage.removeItem('sc_auth_prefill_email');
      localStorage.removeItem('sc_auth_prefill_name');
    };

    const handleSanctionConfirmed = () => {
      setPendingVerificationEmail(null);
      setMode('register');
      setShowRegisterEmailForm(false);
      setEmail('');
      setPassword('');
      setError(null);
      setIsLoading(false);
      setIsGoogleLoading(false);
    };

    handleRedirectEvent();
    window.addEventListener('studycloud_auth_redirect', handleRedirectEvent);
    window.addEventListener('studycloud_sanction_confirmed', handleSanctionConfirmed);
    return () => {
      window.removeEventListener('studycloud_auth_redirect', handleRedirectEvent);
      window.removeEventListener('studycloud_sanction_confirmed', handleSanctionConfirmed);
    };
  }, []);

  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Flux de mot de passe oublié : reprendre automatiquement si un code de 10 min est toujours en cours au retour
  const [showForgotPassword, setShowForgotPassword] = useState<boolean>(() => {
    const activeFp = readStoredFpActiveSession();
    if (!activeFp) return false;
    if (activeFp.expiresAtMs <= Date.now()) {
      try {
        localStorage.removeItem(FP_ACTIVE_SESSION_KEY);
      } catch {}
      return false;
    }
    return !activeFp.dismissed;
  });

  // Verrouillage progressif de connexion email/mot de passe (2 min -> 4 min -> 6 min -> 24 h), calculé en arrière-plan
  const [loginLockout, setLoginLockout] = useState<StoredLoginLockout | null>(() => readStoredLoginLockout());
  const [loginLockRemainingSec, setLoginLockRemainingSec] = useState<number>(() => {
    const saved = readStoredLoginLockout();
    return saved ? Math.max(0, Math.ceil((saved.lockedUntilMs - Date.now()) / 1000)) : 0;
  });

  useEffect(() => {
    const syncLoginLock = () => {
      if (!loginLockout) {
        setLoginLockRemainingSec(0);
        return;
      }
      const rem = Math.max(0, Math.ceil((loginLockout.lockedUntilMs - Date.now()) / 1000));
      setLoginLockRemainingSec(rem);
      if (rem <= 0) {
        setLoginLockout(null);
        saveStoredLoginLockout(null);
      }
    };
    syncLoginLock();
    const id = window.setInterval(syncLoginLock, 500);
    const onWake = () => syncLoginLock();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
    };
  }, [loginLockout]);

  const isCurrentEmailLoginLocked = Boolean(
    mode === 'login' &&
    loginLockout &&
    loginLockRemainingSec > 0 &&
    email.trim().toLowerCase() === loginLockout.email
  );

  // Notification WhatsApp / Téléphone en haut de l'écran
  const [pushNotification, setPushNotification] = useState<{
    isVisible: boolean;
    message: string;
    targetEmail?: string;
  } | null>(null);

  // État d'attente de confirmation email (persistant même après rafraîchissement)
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(() => {
    return localStorage.getItem('sc_pending_verification_email') || null;
  });
  const [isLoginVerification, setIsLoginVerification] = useState<boolean>(() => {
    return localStorage.getItem('sc_pending_verification_is_login') === '1';
  });

  useEffect(() => {
    localStorage.removeItem('sc_onboarding_expired_notice');
    localStorage.removeItem('sc_verification_expired_notice');
  }, []);

  // Réinitialiser l'état de chargement si l'utilisateur revient en arrière depuis Google (bfcache / Retour navigateur)
  useEffect(() => {
    const resetLoadingOnReturn = () => {
      const hasOAuthCode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('code');
      if (!hasOAuthCode) {
        setIsLoading(false);
        setIsGoogleLoading(false);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resetLoadingOnReturn();
      }
    };

    resetLoadingOnReturn();
    window.addEventListener('pageshow', resetLoadingOnReturn);
    window.addEventListener('popstate', resetLoadingOnReturn);
    window.addEventListener('focus', resetLoadingOnReturn);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pageshow', resetLoadingOnReturn);
      window.removeEventListener('popstate', resetLoadingOnReturn);
      window.removeEventListener('focus', resetLoadingOnReturn);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // ─── Helpers ────────────────────────────────────────────────────────────────

  const resetForm = () => {
    setShowRegisterEmailForm(false);
    setEmail('');
    setEmailTouched(false);
    setPassword('');
    setName('');
    setAcceptedTerms(false);
    setError(null);
    setAccountNotFoundNotice(null);
    setSuccess(null);
    localStorage.removeItem('sc_onboarding_expired_notice');
    localStorage.removeItem('sc_verification_expired_notice');
    localStorage.removeItem('sc_auth_redirect_mode');
    localStorage.removeItem('sc_auth_redirect_notice');
    localStorage.removeItem('sc_auth_prefill_email');
    localStorage.removeItem('sc_auth_prefill_name');
  };

  // ─── Email Auth ─────────────────────────────────────────────────────────────

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    localStorage.removeItem('sc_onboarding_expired_notice');
    localStorage.removeItem('sc_verification_expired_notice');

    if (!email.trim() || !password.trim()) {
      setError('Email et mot de passe sont requis.');
      return;
    }
    if (!isValidEmail(email)) {
      setError("Le format de l'adresse email est invalide. Veuillez respecter le format attendu (ex: exemple@gmail.com).");
      return;
    }
    if (mode === 'register') {
      const pwdRules = validatePasswordRules(password);
      if (!pwdRules.isValid) {
        setError(pwdRules.message || 'Le mot de passe doit comporter au moins 6 caractères et contenir des lettres, des chiffres et des caractères spéciaux (ex: @, #, $, !, etc.).');
        return;
      }
      if (!name.trim()) {
        setError('Le nom complet est requis.');
        return;
      }
      if (!acceptedTerms) {
        setError("Veuillez accepter les Conditions d'utilisation et la Politique de confidentialité pour créer votre compte.");
        return;
      }
    } else {
      if (password.length < 1) {
        setError('Le mot de passe est requis.');
        return;
      }
    }

    if (mode === 'login' && isCurrentEmailLoginLocked) {
      setError(null);
      return;
    }

    setIsLoading(true);
    let registerSucceeded = false;
    try {
      let res: any;
      if (mode === 'register') {
        const turnstileToken = (await registerTurnstileRef.current?.getToken(9000)) || '';
        if (!turnstileToken) {
          setError('Vérification de sécurité en cours ou connexion instable. Veuillez patienter une seconde puis réessayer.');
          registerTurnstileRef.current?.reset();
          return;
        }
        try { localStorage.setItem('sc_pwa_post_signup_pending', '1'); } catch {}
        res = await StudyCloudAPI.register({
          name: name.trim(),
          email: email.trim(),
          password,
          turnstileToken,
        });
        if (res?.success || res?.requiresVerification) {
          registerSucceeded = true;
        }
      } else {
        res = await StudyCloudAPI.login({ email: email.trim(), password });
      }

      // Si l'adresse e-mail est bloquée en base de données : la modale carrée noire forcée s'affiche sans laisser poursuivre
      if (res?.accountBlocked || (res as any)?.code === 'ACCOUNT_BLOCKED') {
        setPassword('');
        setError(null);
        return;
      }

      // Si aucun compte trouvé : Redirection automatique vers l'inscription avec message professionnel
      if (res.userNotFound || (res as any).code === 'USER_NOT_FOUND') {
        setMode('register');
        setShowRegisterEmailForm(true);
        setPassword('');
        setError(null);
        setAccountNotFoundNotice(
          "Aucun compte associé à cette adresse email n'a été trouvé. Nous vous avons orienté vers l'inscription : complétez simplement vos informations ci-dessous pour créer votre compte StudyCloud gratuitement !"
        );
        return;
      }

      // Si compte créé avec Google
      if (res.isGoogleAccount) {
        setError("Ce compte est associé à Google. Veuillez cliquer sur le bouton « Continuer avec Google » ci-dessous pour vous connecter.");
        return;
      }

      // Si confirmation email requise (inscription OU connexion 2FA)
      if (res.requiresVerification) {
        if (res.isLogin) {
          setLoginLockout(null);
          saveStoredLoginLockout(null);
        }
        const targetEmail = email.trim().toLowerCase();
        const isLogin = mode === 'login' || !!res.isLogin;
        localStorage.setItem('sc_pending_verification_email', targetEmail);
        localStorage.setItem('sc_pending_verification_is_login', isLogin ? '1' : '0');
        if (res.pollSecret) {
          localStorage.setItem('sc_pending_verification_poll_secret', String(res.pollSecret));
        } else {
          localStorage.removeItem('sc_pending_verification_poll_secret');
        }
        // Initialiser ou réinitialiser le compteur de renvois
        const initialCount = (res.resendCount !== undefined ? res.resendCount : 0).toString();
        localStorage.setItem(`sc_resend_count_${targetEmail}`, initialCount);
        localStorage.removeItem(`sc_resend_blocked_${targetEmail}`);
        // Initialiser ou réinitialiser le décompteur de 70 secondes
        const targetTime = res.nextAllowedAt ? new Date(res.nextAllowedAt).getTime() : (Date.now() + 70 * 1000);
        localStorage.setItem(`sc_resend_target_${targetEmail}`, targetTime.toString());
        setPendingVerificationEmail(targetEmail);
        setIsLoginVerification(isLogin);
        return;
      }

      // Cas 1 : Inscription déjà en cours (onboarding non finalisé sur cet appareil ou un autre)
      if (res.requiresOnboarding && res.token && res.user) {
        loginWithToken(res.token, res.user);
        return;
      }

      // Cas 2 : Compte déjà vérifié et actif
      if (res.alreadyRegistered || (res as any).code === 'ACCOUNT_ALREADY_EXISTS') {
        setMode('login');
        setPassword('');
        setError(
          res.error || "Cet e-mail est déjà associé à un compte. Veuillez vous connecter ou utiliser une autre adresse."
        );
        return;
      }

      if (res.success && res.token && res.user) {
        setLoginLockout(null);
        saveStoredLoginLockout(null);
        loginWithToken(res.token, res.user);
        return;
      } else {
        setError(res.error || 'Une erreur est survenue.');
      }
    } catch (err: any) {
      const errData = err?.data || {};
      if (errData.isLoginLocked || errData.code === 'LOGIN_TEMP_LOCKED') {
        const cleanTarget = email.trim().toLowerCase();
        const parsedUntil = errData.lockedUntil ? Date.parse(errData.lockedUntil) : NaN;
        const remSec = Number(errData.remainingSeconds) > 0 ? Number(errData.remainingSeconds) : 120;
        const lockedUntilMs =
          Number.isFinite(parsedUntil) && parsedUntil > Date.now()
            ? parsedUntil
            : Date.now() + remSec * 1000;
        const nextLock: StoredLoginLockout = {
          email: cleanTarget,
          lockedUntilMs,
          lockStage: Number(errData.lockStage || 1),
        };
        setLoginLockout(nextLock);
        setLoginLockRemainingSec(Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 1000)));
        saveStoredLoginLockout(nextLock);
        setPassword('');
        setError(null);
      } else if (err?.accountBlocked || err?.code === 'ACCOUNT_BLOCKED' || err?.data?.accountBlocked) {
        setPassword('');
        setError(null);
      } else if (err.alreadyRegistered || err.code === 'ACCOUNT_ALREADY_EXISTS' || err.status === 409 || err.message?.includes('existe déjà') || err.message?.includes('associé à un compte')) {
        setMode('login');
        setPassword('');
        setError(
          err.data?.error || err.message || "Cet e-mail est déjà associé à un compte. Veuillez vous connecter ou utiliser une autre adresse."
        );
      } else if (err.userNotFound || err.status === 404 || err.message?.includes('Aucun compte') || err.message?.includes('non trouvé')) {
        setMode('register');
        setShowRegisterEmailForm(true);
        setPassword('');
        setError(null);
        setAccountNotFoundNotice(
          "Aucun compte associé à cette adresse email n'a été trouvé. Nous vous avons orienté vers l'inscription : complétez simplement vos informations ci-dessous pour créer votre compte StudyCloud gratuitement !"
        );
      } else if (err.isGoogleAccount) {
        setError("Ce compte est associé à Google. Veuillez cliquer sur le bouton « Continuer avec Google » ci-dessous pour vous connecter.");
      } else {
        setError(err.message || 'Impossible de joindre le serveur. Réessayez.');
      }
    } finally {
      if (mode === 'register' && !registerSucceeded) {
        registerTurnstileRef.current?.reset();
      }
      setIsLoading(false);
    }
  };

  // ─── Google Auth ─────────────────────────────────────────────────────────────

  const handleGoogleSignIn = (targetAction?: 'login' | 'register') => {
    if (!GOOGLE_CLIENT_ID) {
      setError(
        'Google OAuth n\'est pas encore configuré. Veuillez ajouter votre Client ID Google dans la variable VITE_GOOGLE_CLIENT_ID, ou utilisez Email/Mot de passe.'
      );
      return;
    }

    setIsGoogleLoading(true);
    setError(null);
    // Sécurité anti-blocage si la navigation est interrompue
    setTimeout(() => setIsGoogleLoading(false), 12000);
    const action = targetAction || (mode === 'register' ? 'register' : 'login');
    if (action === 'register') {
      try { localStorage.setItem('sc_pwa_post_signup_pending', '1'); } catch {}
    }
    localStorage.setItem('sc_google_auth_mode', action);

    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    const scope = 'openid email profile';
    const responseType = 'code';
    // Nonce cryptographique CSRF pour sécuriser le retour OAuth Google
    let nonce = '';
    try {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    }
    const state = `${action}:${nonce}`;
    const stateRecord = JSON.stringify({ state, exp: Date.now() + 10 * 60 * 1000 });
    try {
      sessionStorage.setItem('sc_google_oauth_state', stateRecord);
      localStorage.setItem('sc_google_oauth_state', stateRecord);
    } catch {}
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${responseType}&scope=${encodeURIComponent(scope)}&state=${encodeURIComponent(state)}&prompt=select_account`;

    window.location.href = authUrl;
  };

  // ─── Passkey / Empreinte / Face ID (WebAuthn FIDO2) ──────────────────────────

  const handlePasskeySignIn = async () => {
    if (isPasskeyLoading) return;
    setIsPasskeyLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const optRes: any = await StudyCloudAPI.getPasskeyLoginOptions();
      if (!optRes?.success || !optRes?.options) {
        throw new Error(optRes?.error || 'Impossible de lancer la connexion par clé d’accès.');
      }
      const credential = await authenticateWithBrowserPasskey(optRes.options);
      const verifyRes: any = await StudyCloudAPI.verifyPasskeyLogin(credential);
      if (verifyRes?.accountBlocked || verifyRes?.code === 'ACCOUNT_BLOCKED') {
        setError(null);
        return;
      }
      if (verifyRes?.success && verifyRes?.token && verifyRes?.user) {
        setLoginLockout(null);
        saveStoredLoginLockout(null);
        loginWithToken(verifyRes.token, verifyRes.user);
        return;
      }
      setError(verifyRes?.error || 'Impossible de vérifier votre clé d’accès.');
    } catch (err: any) {
      if (err?.accountBlocked || err?.code === 'ACCOUNT_BLOCKED' || err?.data?.accountBlocked) {
        setError(null);
      } else {
        setError(mapWebAuthnErrorToFrench(err));
      }
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  // ─── Si mot de passe oublié est ouvert ────────────────────────────────────────

  if (showForgotPassword) {
    return (
      <ForgotPasswordFlow
        initialEmail={email}
        onCancel={() => {
          setShowForgotPassword(false);
          setError(null);
        }}
        onPasswordResetSuccess={(resetEmail) => {
          if (resetEmail) setEmail(resetEmail);
          setPassword('');
          setLoginLockout(null);
          saveStoredLoginLockout(null);
          setShowForgotPassword(false);
          setMode('login');
          setError(null);
          setSuccess('Votre mot de passe a été réinitialisé avec succès. Connectez-vous maintenant avec votre nouveau mot de passe.');
        }}
      />
    );
  }

  // ─── Si un email est en attente de confirmation ──────────────────────────────

  if (pendingVerificationEmail) {
    return (
      <EmailPendingVerification
        email={pendingVerificationEmail}
        isLogin={isLoginVerification}
        onBackToLogin={() => {
          localStorage.removeItem('sc_pending_verification_email');
          localStorage.removeItem('sc_pending_verification_is_login');
          localStorage.removeItem('sc_pending_verification_poll_secret');
          localStorage.removeItem('sc_onboarding_expired_notice');
          localStorage.removeItem('sc_verification_expired_notice');
          setError(null);
          setPendingVerificationEmail(null);
          setMode('login');
        }}
        onEmailVerified={(token, user) => {
          localStorage.removeItem('sc_pending_verification_email');
          localStorage.removeItem('sc_pending_verification_is_login');
          localStorage.removeItem('sc_pending_verification_poll_secret');
          localStorage.removeItem('sc_onboarding_expired_notice');
          localStorage.removeItem('sc_verification_expired_notice');
          setError(null);
          setPendingVerificationEmail(null);
          loginWithToken(token, user);
        }}
      />
    );
  }

  // ─── Render ──────────────────────────────────────────────────────────────────

  const fieldClass =
    'w-full h-11 px-3.5 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/65 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors';

  return (
    <div
      className="sc-auth-viewport z-[99998] text-white"
      style={AUTH_CANVAS_STYLE}
    >
      <AuthSecurityShield />
      {/* Notification bannière en haut de l'écran */}
      {pushNotification && pushNotification.isVisible && (
        <PhonePushNotification
          message={pushNotification.message}
          targetEmail={pushNotification.targetEmail}
          onClose={() => setPushNotification(null)}
        />
      )}

      {/* Sélecteur de langue StudyCloud (en haut à droite, respecte le creux iPhone) */}
      <div className="fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] sm:top-5 sm:right-6 z-50">
        <LanguageSelector variant="floating" />
      </div>

      <div
        className="sc-auth-center-wrap min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 lg:px-8"
        style={{
          paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
        }}
      >
        {/* Cadre principal bleu StudyCloud structuré, carré et sans clignotement GPU */}
        <div className="relative z-10 w-full max-w-5xl bg-[#141a42] border border-white/15 rounded-[4px] overflow-hidden shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche (Panneau institutionnel StudyCloud — desktop) */}
            <aside className="hidden md:flex md:col-span-5 flex-col justify-between bg-[#101538] border-r border-white/12 p-7 lg:p-9">
              <div>
                {/* Identité StudyCloud officielle */}
                <div className="flex items-center gap-3 pb-6 mb-6 border-b border-white/12 notranslate select-none">
                  <DnaLogo className="w-10 h-10 shrink-0" glow={false} />
                  <div className="flex flex-col leading-tight">
                    <h1 className="font-black tracking-tight text-xl leading-none">
                      <span className="text-orange-500">Study</span>
                      <span className="text-blue-400">Cloud</span>
                    </h1>
                    <p className="text-[9px] text-amber-400 font-bold uppercase tracking-[0.18em] mt-1">
                      DKD TECHNOLOGIES
                    </p>
                  </div>
                </div>

                {/* Titre exécutif */}
                <h2 className="text-xl lg:text-2xl font-bold text-white leading-snug tracking-tight mb-2.5">
                  Votre écosystème numérique tout-en-un pour travailler, créer, stocker et explorer.
                </h2>
                <p className="text-xs text-white/80 leading-relaxed mb-6">
                  Particuliers, étudiants, créateurs, indépendants et entreprises : un espace centralisé réunissant stockage cloud sécurisé, partage de fichiers, explorateur de ressources et assistance IA.
                </p>

                {/* Liste structurée en lignes nettes */}
                <div className="divide-y divide-white/12 border-t border-b border-white/12">
                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">01</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Explorateur &amp; Hub de Ressources
                      </h4>
                      <p className="text-[11px] text-white/75 leading-relaxed">
                        Outils incontournables du web, logiciels et liens organisés pour travailler efficacement.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">02</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Partage Sécurisé &amp; Liens
                      </h4>
                      <p className="text-[11px] text-white/75 leading-relaxed">
                        Créez des liens de partage protégés pour envoyer vos fichiers, documents et dossiers en un clic.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">03</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Stockage Cloud &amp; Classeur 3D
                      </h4>
                      <p className="text-[11px] text-white/75 leading-relaxed">
                        Sauvegardez vos documents, photos, audios et vidéos accessibles partout avec visionneuses intégrées.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">04</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Assistant IA Delmas
                      </h4>
                      <p className="text-[11px] text-white/75 leading-relaxed">
                        Synthèses, rédaction, création pédagogique et accompagnement intelligent au quotidien.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Pied de colonne */}
              <div className="pt-6 flex items-center justify-between text-[11px] text-white/75">
                <span>DKD TECHNOLOGIES</span>
                <span className="font-semibold text-orange-300">Espace Cloud Sécurisé</span>
              </div>
            </aside>

            {/* Colonne droite (Zone d'authentification / inscription) */}
            <div className="md:col-span-7 p-5 sm:p-8 lg:p-10 flex flex-col justify-center">
              {/* Barre supérieure (Retour + Marque sur mobile) */}
              <div className="flex items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-3">
                  {mode === 'register' && showRegisterEmailForm ? (
                    <button
                      type="button"
                      onClick={() => { setShowRegisterEmailForm(false); setError(null); }}
                      className="h-9 px-3 rounded-[4px] border border-white/25 bg-white/[0.08] hover:bg-white/[0.14] inline-flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white transition-colors cursor-pointer"
                      title="Revenir au choix d'inscription"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Retour</span>
                    </button>
                  ) : mode !== 'login' ? (
                    <button
                      type="button"
                      onClick={() => { setMode('login'); resetForm(); }}
                      className="h-9 px-3 rounded-[4px] border border-white/25 bg-white/[0.08] hover:bg-white/[0.14] inline-flex items-center gap-1.5 text-xs font-semibold text-white/90 hover:text-white transition-colors cursor-pointer"
                      title="Retour à la connexion"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Connexion</span>
                    </button>
                  ) : onBack ? (
                    <button
                      type="button"
                      onClick={onBack}
                      aria-label="Retour"
                      className="w-11 h-11 rounded-[4px] border border-white/25 bg-white/[0.08] flex items-center justify-center text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  ) : null}

                  {/* Marque sur mobile */}
                  <div className="flex md:hidden items-center gap-2.5 notranslate select-none">
                    <DnaLogo className="w-8 h-8 shrink-0" glow={false} />
                    <div className="flex flex-col leading-tight">
                      <h1 className="font-extrabold tracking-tight text-lg leading-none">
                        <span className="text-orange-400">Study</span>
                        <span className="text-blue-300">Cloud</span>
                      </h1>
                      <p className="text-[9px] text-amber-300 font-bold uppercase tracking-[0.16em] mt-0.5">
                        DKD TECHNOLOGIES
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── CHOOSE MODE ── */}
              {mode === 'choose' && (
                <>
                  <div className="pb-4 mb-6 border-b border-white/15">
                    <h2 className="text-2xl font-bold text-white tracking-tight mb-1">Connexion</h2>
                    <p className="text-xs sm:text-sm text-white/80 font-medium">
                      Sélectionnez votre méthode d’accès à StudyCloud
                    </p>
                  </div>

                  {/* Bouton Google officiel bleu (contraste WCAG AA 5.25:1) */}
                  <button
                    id="auth-google-btn"
                    type="button"
                    onClick={() => handleGoogleSignIn('login')}
                    className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1765CC] hover:bg-[#1354AA] border border-white/20 flex items-center justify-between transition-colors mb-3 cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                        <GoogleBrandLogo size={16} />
                      </span>
                      <span>Continuer avec Google</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-white/85 shrink-0" />
                  </button>

                  {/* Séparateur */}
                  <div className="flex items-center gap-3 my-4">
                    <div className="flex-1 h-px bg-white/20" />
                    <span className="text-[11px] text-white/75 font-semibold tracking-wider uppercase">OU</span>
                    <div className="flex-1 h-px bg-white/20" />
                  </div>

                  {/* Boutons Email */}
                  <div className="space-y-3">
                    <button
                      id="auth-email-login-btn"
                      type="button"
                      onClick={() => { setMode('login'); resetForm(); }}
                      className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-white/[0.10] hover:bg-white/[0.16] border border-white/25 flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                          <GmailBrandLogo size={18} />
                        </span>
                        <span>Se connecter avec email</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-white/85 shrink-0" />
                    </button>

                    <button
                      id="auth-email-register-btn"
                      type="button"
                      onClick={() => { setMode('register'); resetForm(); }}
                      className="w-full h-11 px-4 rounded-[4px] font-semibold text-sm text-white bg-white/[0.08] hover:bg-white/[0.14] border border-white/20 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <span>Créer un compte</span>
                    </button>
                  </div>

                  {error && (
                    <div className="mt-4 p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-500/40">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-red-200 font-medium leading-relaxed">{error}</p>
                    </div>
                  )}
                </>
              )}

              {/* ── LOGIN / REGISTER VIEWS ── */}
              {(mode === 'login' || mode === 'register') && (
                <>
                  <div className="pb-4 mb-5 border-b border-white/15">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-orange-300 mb-1">
                      {mode === 'register' ? 'Nouveau compte StudyCloud' : 'Accès membre'}
                    </p>
                    <h2 className="text-2xl font-bold text-white mb-1 tracking-tight">
                      {mode === 'register' ? 'Créer un compte' : 'Connexion à votre espace'}
                    </h2>
                    <p className="text-xs sm:text-sm text-white/80 font-medium">
                      {mode === 'register'
                        ? (showRegisterEmailForm
                            ? 'Complétez les informations ci-dessous pour créer votre compte sécurisé.'
                            : 'Choisissez votre méthode d’inscription pour commencer.')
                        : 'Accédez à vos cours, documents et dossiers sauvegardés en toute sécurité.'}
                    </p>
                  </div>

                  {/* Bannière d'information (session expirée, inscription incomplète ou compte non trouvé) */}
                  {accountNotFoundNotice && (
                    <div
                      className={`mb-5 p-3.5 rounded-[4px] flex items-start gap-3 border ${
                        accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('refus') || accountNotFoundNotice.toLowerCase().includes('incompl') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                          ? 'bg-red-500/15 border-red-500/45'
                          : 'bg-orange-500/12 border-orange-500/40'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-bold text-orange-300 uppercase tracking-wider">
                            {accountNotFoundNotice.toLowerCase().includes('refus') || accountNotFoundNotice.toLowerCase().includes('incompl') || accountNotFoundNotice.toLowerCase().includes('manquant')
                              ? 'Inscription incomplète'
                              : accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                                ? 'Session d’inscription expirée'
                                : 'Compte non trouvé — Inscription'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setAccountNotFoundNotice(null)}
                            className="text-white/75 hover:text-white p-1.5 transition-colors rounded-[4px] hover:bg-white/10 cursor-pointer"
                            title="Fermer"
                            aria-label="Fermer la notification"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-white/90 leading-relaxed">
                          {accountNotFoundNotice}
                        </p>
                        {email && !accountNotFoundNotice.toLowerCase().includes('supprim') && !accountNotFoundNotice.toLowerCase().includes('expir') && !accountNotFoundNotice.toLowerCase().includes('incompl') && (
                          <p className="text-[11px] text-emerald-300 font-medium mt-1.5 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Votre adresse email a été conservée ci-dessous.</span>
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ── INSCRIPTION REPLIÉE : 2 BOUTONS CARRÉS PROS (VRAI LOGO EMAIL + VRAI LOGO GOOGLE BLEU) ── */}
                  {mode === 'register' && !showRegisterEmailForm ? (
                    <div className="space-y-3 py-1">
                      {/* Bouton 1 : S'inscrire avec email (vrai logo Email / Gmail) */}
                      <button
                        id="auth-register-open-email-btn"
                        type="button"
                        onClick={() => {
                          setShowRegisterEmailForm(true);
                          setError(null);
                          setSuccess(null);
                        }}
                        className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-white/[0.10] hover:bg-white/[0.16] border border-white/25 flex items-center justify-between transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3">
                          <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                            <GmailBrandLogo size={18} />
                          </span>
                          <span>S'inscrire avec email</span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-white/85 shrink-0" />
                      </button>

                      {/* Séparateur propre */}
                      <div className="flex items-center gap-3 py-1">
                        <div className="flex-1 h-px bg-white/20" />
                        <span className="text-[11px] font-semibold text-white/75 uppercase tracking-wider">OU</span>
                        <div className="flex-1 h-px bg-white/20" />
                      </div>

                      {/* Bouton 2 : S'inscrire avec Google (bleu Google contraste WCAG AA 5.25:1) */}
                      <button
                        id="auth-register-google-btn"
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn('register')}
                        className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1765CC] hover:bg-[#1354AA] border border-white/20 flex items-center justify-between transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {isGoogleLoading ? (
                          <span className="w-full flex items-center justify-center gap-2">
                            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                            </svg>
                            <span>Redirection vers Google...</span>
                          </span>
                        ) : (
                          <>
                            <span className="flex items-center gap-3">
                              <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                                <GoogleBrandLogo size={16} />
                              </span>
                              <span>S'inscrire avec Google</span>
                            </span>
                            <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
                          </>
                        )}
                      </button>

                      {error && (
                        <div className="p-3 rounded-[4px] bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <p className="font-medium leading-relaxed">{error}</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* ── FORMULAIRE CONNEXION OU FORMULAIRE INSCRIPTION DÉROULÉ (CHAMPS CARRÉS PRO) ── */
                    <div>
                      {mode === 'register' && (
                        <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/12">
                          <span className="inline-flex items-center gap-2.5 text-xs font-bold text-white">
                            <span className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                              <GmailBrandLogo size={15} />
                            </span>
                            <span>Inscription avec email</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => { setShowRegisterEmailForm(false); setError(null); }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-white/70 hover:text-white px-2.5 py-1 rounded-[4px] border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] transition-colors cursor-pointer"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>Replier</span>
                          </button>
                        </div>
                      )}

                      <form onSubmit={handleEmailAuth} className="space-y-4">
                        {/* Nom complet (register only) */}
                        {mode === 'register' && (
                          <div>
                            <label htmlFor="auth-name-input" className="text-xs font-semibold text-white/85 mb-1.5 block">
                              Nom complet <span className="text-orange-400">*</span>
                            </label>
                            <input
                              id="auth-name-input"
                              type="text"
                              value={name}
                              onChange={(e) => setName(e.target.value)}
                              placeholder="Ex : Konan Alexandre"
                              required
                              className={fieldClass}
                              autoComplete="name"
                            />
                          </div>
                        )}

                        {/* Email & Password Grid (2 colonnes alignées pour inscription, empilées pour connexion) */}
                        {mode === 'register' ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                              {/* Email */}
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <label htmlFor="auth-email-input" className="text-xs font-semibold text-white/85">
                                    Adresse email / Gmail <span className="text-orange-400">*</span>
                                  </label>
                                  {email.trim().length > 0 && isValidEmail(email) && (
                                    <span className="text-[10.5px] font-semibold text-emerald-400 flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Valide
                                    </span>
                                  )}
                                </div>
                                <div className="relative">
                                  <input
                                    id="auth-email-input"
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    onBlur={() => setEmailTouched(true)}
                                    placeholder="exemple@gmail.com"
                                    required
                                    className={`w-full h-11 pl-3.5 pr-9 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/65 bg-white/[0.08] outline-none transition-colors ${
                                      email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                        ? 'border border-red-500/80 focus:ring-1 focus:ring-red-500/40'
                                        : email.trim().length > 0 && isValidEmail(email)
                                          ? 'border border-emerald-500/75 focus:ring-1 focus:ring-emerald-500/40'
                                          : 'border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40'
                                    }`}
                                    autoComplete="email"
                                  />
                                  {email.trim().length > 0 && isValidEmail(email) && (
                                    <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                                  )}
                                  {email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched) && (
                                    <AlertCircle className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-400" />
                                  )}
                                </div>
                                {email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched) && (
                                  <p className="text-[11px] text-red-400 font-medium mt-1">
                                    Format invalide (ex : nom@gmail.com)
                                  </p>
                                )}
                              </div>

                              {/* Mot de passe */}
                              <div>
                                <label htmlFor="auth-register-password-input" className="text-xs font-semibold text-white/85 mb-1.5 block">
                                  Mot de passe <span className="text-orange-400">*</span>
                                </label>
                                <div className="relative">
                                  <input
                                    id="auth-register-password-input"
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="w-full h-11 pl-3.5 pr-12 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/65 bg-white/[0.08] border border-white/25 hover:border-white/35 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                    autoComplete="off"
                                    data-lpignore="true"
                                    data-1p-ignore="true"
                                    data-form-type="other"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    className="absolute right-0 top-1/2 -translate-y-1/2 min-w-11 min-h-11 flex items-center justify-center text-white/75 hover:text-white transition-colors cursor-pointer"
                                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                  >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Exigences de sécurité du mot de passe (pleine largeur alignée) */}
                            <div className="px-3.5 py-2.5 rounded-[4px] bg-white/[0.05] border border-white/15 space-y-1.5">
                              <p className="text-[11px] font-semibold text-white/80">Le mot de passe doit comporter :</p>
                              <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                                <span className={`flex items-center gap-1.5 font-medium ${password.length >= 6 ? 'text-emerald-400' : 'text-white/75'}`}>
                                  <span>{password.length >= 6 ? '✓' : '—'}</span>
                                  <span>Min. 6 caractères</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[a-zA-Z]/.test(password) ? 'text-emerald-400' : 'text-white/75'}`}>
                                  <span>{/[a-zA-Z]/.test(password) ? '✓' : '—'}</span>
                                  <span>Des lettres (a-z)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[0-9]/.test(password) ? 'text-emerald-400' : 'text-white/75'}`}>
                                  <span>{/[0-9]/.test(password) ? '✓' : '—'}</span>
                                  <span>Des chiffres (0-9)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[^a-zA-Z0-9]/.test(password) ? 'text-emerald-400' : 'text-white/75'}`}>
                                  <span>{/[^a-zA-Z0-9]/.test(password) ? '✓' : '—'}</span>
                                  <span>Spécial (@, #, !)</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* Mode connexion : Email & Mot de passe empilés */
                          <>
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label htmlFor="auth-email-input" className="text-xs font-semibold text-white/90">
                                  Adresse email / Gmail <span className="text-orange-400">*</span>
                                </label>
                                {email.trim().length > 0 && isValidEmail(email) && (
                                  <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Format valide
                                  </span>
                                )}
                              </div>
                              <div className="relative">
                                <input
                                  id="auth-email-input"
                                  type="email"
                                  value={email}
                                  onChange={(e) => setEmail(e.target.value)}
                                  onBlur={() => setEmailTouched(true)}
                                  placeholder="exemple@gmail.com"
                                  required
                                  className={`w-full h-11 pl-3.5 pr-9 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/65 bg-white/[0.08] outline-none transition-colors ${
                                    email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                      ? 'border border-red-500/80 focus:ring-1 focus:ring-red-500/40'
                                      : email.trim().length > 0 && isValidEmail(email)
                                        ? 'border border-emerald-500/75 focus:ring-1 focus:ring-emerald-500/40'
                                        : 'border border-white/25 hover:border-white/35 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40'
                                  }`}
                                  autoComplete="email"
                                />
                                {email.trim().length > 0 && isValidEmail(email) && (
                                  <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                                )}
                                {email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched) && (
                                  <AlertCircle className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-red-400" />
                                )}
                              </div>
                              {email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched) && (
                                <p className="text-[11px] text-red-300 font-medium mt-1">
                                  Format invalide (ex : nom@gmail.com)
                                </p>
                              )}
                            </div>

                            <div>
                              <div className="flex justify-between items-center mb-1.5">
                                <label htmlFor="auth-password-input" className="text-xs font-semibold text-white/90">
                                  Mot de passe <span className="text-orange-400">*</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowForgotPassword(true);
                                    setError(null);
                                  }}
                                  className="text-xs font-semibold text-orange-300 hover:text-orange-200 py-1.5 px-1 transition-colors cursor-pointer"
                                >
                                  Mot de passe oublié ?
                                </button>
                              </div>
                              <div className="relative">
                                <input
                                  id="auth-password-input"
                                  type={showPassword ? 'text' : 'password'}
                                  value={password}
                                  onChange={(e) => setPassword(e.target.value)}
                                  placeholder="••••••••"
                                  required
                                  className="w-full h-11 pl-3.5 pr-12 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/65 bg-white/[0.08] border border-white/25 hover:border-white/35 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                  autoComplete="off"
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  data-form-type="other"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((v) => !v)}
                                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-11 min-h-11 flex items-center justify-center text-white/75 hover:text-white transition-colors cursor-pointer"
                                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                >
                                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </>
                        )}

                        {/* Verrouillage progressif connexion email/mot de passe (temps restant calculé en arrière-plan, sans mentionner Google) */}
                        {isCurrentEmailLoginLocked && loginLockout && (
                          <div className="p-3.5 rounded-[4px] bg-red-600/20 border-2 border-red-400/75 text-red-100 space-y-2">
                            <div className="flex items-start gap-2.5">
                              <Clock className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                              <div className="text-xs leading-relaxed flex-1 min-w-0">
                                <p className="font-bold text-red-100 uppercase tracking-wide text-[11px] mb-0.5">
                                  {loginLockout.lockStage >= 4
                                    ? 'Connexion bloquée jusqu’à demain'
                                    : 'Connexion temporairement impossible'}
                                </p>
                                <p className="text-red-100/90">
                                  {loginLockout.lockStage >= 4
                                    ? 'Vous ne pouvez plus vous connecter pour aujourd’hui. Veuillez patienter avant de réessayer.'
                                    : 'Vous ne pouvez pas vous connecter pour le moment. Veuillez patienter avant de réessayer.'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-red-400/30">
                              <span className="text-[11px] font-semibold text-red-200">Temps d’attente restant :</span>
                              <span className="font-mono font-black text-sm text-white bg-red-600 border border-red-300/80 px-2.5 py-0.5 rounded-[3px] tabular-nums">
                                {formatLoginLockCountdown(loginLockRemainingSec)}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Error / Success */}
                        {error && !isCurrentEmailLoginLocked && (
                          <div className="p-3 rounded-[4px] bg-red-500/15 border border-red-500/40 text-red-200 text-xs space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                              <p className="font-medium leading-relaxed">{error}</p>
                            </div>
                            {mode === 'login' && (
                              <div className="pt-2 border-t border-red-500/20 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowForgotPassword(true);
                                    setError(null);
                                  }}
                                  className="text-[11px] font-semibold text-white bg-red-500/25 hover:bg-red-500/40 border border-red-400/30 px-2.5 py-1 rounded-[4px] transition-colors cursor-pointer"
                                >
                                  Mot de passe oublié ? Récupérer ici
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {success && (
                          <div className="p-3 rounded-[4px] flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/40">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <p className="text-xs text-emerald-200 font-medium">{success}</p>
                          </div>
                        )}

                        {/* Case obligatoire d'acceptation des Conditions */}
                        {mode === 'register' && (
                          <label className="flex items-start gap-3 p-3 rounded-[4px] bg-white/[0.05] border border-white/15 hover:border-white/30 transition-colors cursor-pointer select-none">
                            <input
                              id="auth-accept-terms"
                              type="checkbox"
                              checked={acceptedTerms}
                              onChange={(e) => setAcceptedTerms(e.target.checked)}
                              className="mt-0.5 w-4 h-4 rounded-[2px] accent-orange-500 cursor-pointer shrink-0"
                            />
                            <span className="text-[11px] sm:text-xs text-white/85 leading-relaxed font-medium">
                              J'ai lu et j'accepte les{' '}
                              <a
                                href={getLegalPortalUrl('cgu')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-300 hover:text-orange-200 underline font-semibold"
                              >
                                Conditions d'utilisation
                              </a>
                              {' '}et la{' '}
                              <a
                                href={getLegalPortalUrl('privacy')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-300 hover:text-orange-200 underline font-semibold"
                              >
                                Politique de confidentialité
                              </a>
                              {' '}de StudyCloud. <span className="text-orange-400">*</span>
                            </span>
                          </label>
                        )}

                        {/* Protection anti-bot silencieuse (invisible pour les utilisateurs normaux) */}
                        {mode === 'register' && showRegisterEmailForm && (
                          <TurnstileGuard ref={registerTurnstileRef} action="register" className="!mt-0" />
                        )}

                        {/* Submit (contraste WCAG AA 5.18:1 #FFFFFF sur #C2410C) */}
                        <button
                          id="auth-submit-btn"
                          type="submit"
                          disabled={isLoading || (mode === 'register' && !acceptedTerms) || isCurrentEmailLoginLocked}
                          className="w-full h-11 px-5 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#C2410C] hover:bg-[#9A3412] border border-orange-300/35 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isLoading ? (
                            <span className="flex items-center gap-2">
                              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              {mode === 'register' ? 'Création du compte...' : 'Connexion en cours...'}
                            </span>
                          ) : isCurrentEmailLoginLocked ? (
                            <span className="flex items-center gap-2 tabular-nums">
                              <Clock className="w-4 h-4" />
                              <span>Patientez ({formatLoginLockCountdown(loginLockRemainingSec)})</span>
                            </span>
                          ) : (
                            mode === 'register' ? 'Créer mon compte' : 'Se connecter'
                          )}
                        </button>
                      </form>

                      {/* Option Google bleu officiel (contraste WCAG AA 5.25:1) */}
                      <div className="my-4 flex items-center gap-3">
                        <div className="flex-1 h-px bg-white/20" />
                        <span className="text-[11px] font-semibold text-white/75 uppercase tracking-wider">ou continuer avec</span>
                        <div className="flex-1 h-px bg-white/20" />
                      </div>

                      <button
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn(mode === 'register' ? 'register' : 'login')}
                        className="w-full h-11 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1765CC] hover:bg-[#1354AA] border border-white/20 flex items-center justify-center gap-3 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {isGoogleLoading ? (
                          <span className="flex items-center gap-2">
                            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                            </svg>
                            <span>Redirection vers Google...</span>
                          </span>
                        ) : (
                          <>
                            <span className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                              <GoogleBrandLogo size={15} />
                            </span>
                            <span>{mode === 'register' ? "S'inscrire avec Google" : 'Continuer avec Google'}</span>
                          </>
                        )}
                      </button>

                      {/* Connexion rapide par Empreinte / Face ID (Passkey) — mode connexion uniquement */}
                      {mode === 'login' && passkeyAvailable && (
                        <button
                          id="auth-passkey-btn"
                          type="button"
                          disabled={isPasskeyLoading}
                          onClick={handlePasskeySignIn}
                          className="mt-2.5 w-full h-11 px-4 rounded-[4px] font-semibold text-sm text-white bg-white/[0.10] hover:bg-white/[0.16] border border-white/25 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isPasskeyLoading ? (
                            <span className="flex items-center gap-2">
                              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              <span>Vérification biométrique...</span>
                            </span>
                          ) : (
                            <>
                              <Fingerprint className="w-4 h-4 text-orange-400 shrink-0" />
                              <span>Empreinte / Face ID (Clé d’accès)</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Bascule Connexion <-> Inscription */}
                  <div className="mt-5 text-center">
                    <span className="text-xs sm:text-sm text-white/80 font-medium">
                      {mode === 'register' ? 'Vous avez déjà un compte ? ' : 'Pas encore de compte ? '}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); resetForm(); }}
                      className="text-xs sm:text-sm font-bold text-orange-300 hover:text-orange-200 transition-colors cursor-pointer underline underline-offset-4 ml-1 py-1.5 px-1"
                    >
                      {mode === 'register' ? 'Se connecter' : 'Créer un compte'}
                    </button>
                  </div>

                  {/* Mentions légales */}
                  <div className="mt-5 pt-4 border-t border-white/15 text-center space-y-1.5">
                    <p className="text-[11px] text-white/75 leading-relaxed">
                      En continuant, vous acceptez les{' '}
                      <a
                        href={getLegalPortalUrl('cgu')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-orange-300 hover:text-orange-200 underline font-medium cursor-pointer"
                      >
                        Conditions d'utilisation
                      </a>
                      {' '}et la{' '}
                      <a
                        href={getLegalPortalUrl('privacy')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-orange-300 hover:text-orange-200 underline font-medium cursor-pointer"
                      >
                        Politique de confidentialité
                      </a>
                      .
                    </p>
                    <p className="text-[11px] text-white/75 font-medium">
                      Édité par DKD Technologies
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
