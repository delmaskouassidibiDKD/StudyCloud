import React, { useState, useEffect } from 'react';
import { Mail, Lock, Eye, EyeOff, ArrowLeft, AlertCircle, CheckCircle2, User, ShieldCheck, KeyRound, X, ChevronRight, ChevronUp } from 'lucide-react';
import { StudyCloudAPI, getLegalPortalUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { DnaLogo } from '../DnaLogo';
import { LanguageSelector } from '../LanguageSelector';
import { EmailPendingVerification } from './EmailPendingVerification';
import { PhonePushNotification } from './PhonePushNotification';
import { ForgotPasswordFlow } from './ForgotPasswordFlow';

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
  const { loginWithToken } = useAuth();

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
    return localStorage.getItem('sc_auth_prefill_email') || '';
  });
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [name, setName] = useState(() => {
    return localStorage.getItem('sc_auth_prefill_name') || '';
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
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

  // Questions de sécurité personnelles pour récupération de mot de passe
  const [securityQuestion1, setSecurityQuestion1] = useState('Quelle est votre ville de naissance ?');
  const [securityAnswer1, setSecurityAnswer1] = useState('');
  const [securityQuestion2, setSecurityQuestion2] = useState('Quel est le prénom de votre mère ?');
  const [securityAnswer2, setSecurityAnswer2] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Flux de mot de passe oublié
  const [showForgotPassword, setShowForgotPassword] = useState(false);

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
    setSecurityAnswer1('');
    setSecurityAnswer2('');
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
      if (!securityAnswer1.trim() || !securityAnswer2.trim()) {
        setError('Veuillez renseigner les réponses à vos deux questions de sécurité pour protéger votre compte.');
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

    setIsLoading(true);
    try {
      let res: any;
      if (mode === 'register') {
        try { localStorage.setItem('sc_pwa_post_signup_pending', '1'); } catch {}
        res = await StudyCloudAPI.register({
          name: name.trim(),
          email: email.trim(),
          password,
          securityQuestion1,
          securityAnswer1: securityAnswer1.trim(),
          securityQuestion2,
          securityAnswer2: securityAnswer2.trim(),
        });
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
        const targetEmail = email.trim().toLowerCase();
        const isLogin = mode === 'login' || !!res.isLogin;
        localStorage.setItem('sc_pending_verification_email', targetEmail);
        localStorage.setItem('sc_pending_verification_is_login', isLogin ? '1' : '0');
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
        loginWithToken(res.token, res.user);
        return;
      } else {
        setError(res.error || 'Une erreur est survenue.');
      }
    } catch (err: any) {
      if (err?.accountBlocked || err?.code === 'ACCOUNT_BLOCKED' || err?.data?.accountBlocked) {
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
    const state = action;
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${GOOGLE_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=${responseType}&scope=${encodeURIComponent(scope)}&state=${encodeURIComponent(state)}&prompt=select_account`;

    window.location.href = authUrl;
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
        onCodeSent={(target) => {
          setShowForgotPassword(false);
          setMode('login');
          setPushNotification({
            isVisible: true,
            message: 'Le code de réinitialisation a été envoyé à votre adresse email !',
            targetEmail: target,
          });
        }}
        onPasswordResetSuccess={() => {
          setShowForgotPassword(false);
          setMode('login');
          setSuccess('Mot de passe mis à jour avec succès ! Vous pouvez maintenant vous connecter.');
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
          localStorage.removeItem('sc_onboarding_expired_notice');
          localStorage.removeItem('sc_verification_expired_notice');
          setError(null);
          setPendingVerificationEmail(null);
          setMode('login');
        }}
        onEmailVerified={(token, user) => {
          localStorage.removeItem('sc_pending_verification_email');
          localStorage.removeItem('sc_pending_verification_is_login');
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

  return (
    <div
      className="fixed inset-0 z-[99998] overflow-y-auto overflow-x-hidden"
      style={{
        background: 'linear-gradient(135deg, #0f0c29 0%, #1a1a3e 40%, #24243e 70%, #0f2027 100%)',
      }}
    >
      {/* WhatsApp / Phone Push Notification Banner */}
      {pushNotification && pushNotification.isVisible && (
        <PhonePushNotification
          message={pushNotification.message}
          targetEmail={pushNotification.targetEmail}
          onClose={() => setPushNotification(null)}
        />
      )}

      {/* Background orbs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] right-[-5%] w-[500px] h-[500px] rounded-full opacity-15 blur-[90px] animate-pulse"
          style={{ background: 'radial-gradient(circle, #EA580C 0%, transparent 70%)' }} />
        <div className="absolute bottom-[-10%] left-[-5%] w-[450px] h-[450px] rounded-full opacity-15 blur-[90px] animate-pulse"
          style={{ background: 'radial-gradient(circle, #2563EB 0%, transparent 70%)', animationDelay: '2s' }} />
      </div>

      {/* Sélecteur de langue universel StudyCloud (en haut à droite, accessible immédiatement) */}
      <div className="absolute top-3 right-3 sm:top-5 sm:right-6 z-50">
        <LanguageSelector variant="floating" />
      </div>

      <div className="min-h-full w-full flex flex-col items-center justify-start p-4 sm:p-6 lg:p-8 py-8 sm:py-12">
        {/* Main Responsive Layout Wrapper (Wide Desktop Hero + Form Split Layout) */}
        <div className="relative z-10 w-full max-w-6xl xl:max-w-7xl my-auto">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-14 items-center">
            {/* Left Column (Desktop Hero & Brand Showcase - Visible on md: and up) */}
            <div className="hidden md:flex md:col-span-5 flex-col justify-between py-6 relative">
              {/* Inner background glow */}
              <div className="absolute -top-20 -left-20 w-64 h-64 rounded-full bg-orange-500/20 blur-[60px] pointer-events-none" />
              <div className="absolute -bottom-20 -right-20 w-64 h-64 rounded-full bg-blue-500/20 blur-[60px] pointer-events-none" />

              <div>
                {/* Brand Top */}
                <div className="flex items-center gap-3 mb-8 notranslate select-none">
                  <DnaLogo className="w-11 h-11 drop-shadow-[0_0_8px_rgba(234,88,12,0.6)] shrink-0" glow={true} />
                  <div className="flex flex-col leading-tight">
                    <h1 className="font-black tracking-tight text-2xl leading-none">
                      <span className="text-orange-500">Study</span>
                      <span className="text-blue-500">Cloud</span>
                    </h1>
                    <p className="text-[9px] text-amber-400 font-bold uppercase tracking-widest mt-1">
                      DKD TECHNOLOGIES
                    </p>
                  </div>
                </div>

                {/* Catchphrase */}
                <h2 className="text-2xl xl:text-3xl font-black text-white leading-tight mb-3">
                  Votre écosystème numérique tout-en-un pour travailler, créer, stocker et explorer.
                </h2>
                <p className="text-xs xl:text-sm text-white/60 leading-relaxed mb-6">
                  Particuliers, étudiants, créateurs, indépendants et entreprises : un espace centralisé réunissant stockage cloud sécurisé, explorateur de pépites du web, place de marché et intelligence artificielle intégrée.
                </p>

                {/* Information list written directly on background (no icons in front, no enclosing box borders) */}
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-bold text-white mb-1">
                      Explorateur &amp; Hub de Ressources du Web
                    </h4>
                    <p className="text-xs text-white/50 leading-relaxed">
                      Sélection et partage d'outils incontournables d'Internet, de logiciels utiles, de liens pratiques et d'astuces pour optimiser votre travail et votre apprentissage.
                    </p>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white mb-1">
                      Place de Marché &amp; Création de Boutique
                    </h4>
                    <p className="text-xs text-white/50 leading-relaxed">
                      Créez votre propre boutique en ligne pour proposer ou vendre vos documents numériques, fiches et contenus originaux en toute simplicité.
                    </p>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white mb-1">
                      Stockage Cloud Sécurisé &amp; Classeur 3D
                    </h4>
                    <p className="text-xs text-white/50 leading-relaxed">
                      Espace en ligne pour sauvegarder vos documents, photos, audios et vidéos accessibles partout, avec classeur 3D, calendrier et visionneuses multimédias.
                    </p>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white mb-1">
                      Intelligence Artificielle &amp; Partage Instantané
                    </h4>
                    <p className="text-xs text-white/50 leading-relaxed">
                      Assistant IA Delmas pour synthèses, devoirs guidés, rédaction et création pédagogique, couplé à StudyCloud Share pour distribuer des dossiers en un clic.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bottom info */}
              <div className="pt-6 border-t border-white/10 flex items-center justify-between text-[11px] text-white/40">
                <span>DKD TECHNOLOGIES Cloud</span>
                <span className="font-semibold text-orange-400">Écosystème Numérique Tout-en-Un</span>
              </div>
            </div>

            {/* Right Column (Auth Form) - 7 cols on md: and up, full width on mobile */}
            <div className="md:col-span-7 md:border-l md:border-white/12 md:pl-10 lg:pl-12 py-4 flex flex-col justify-center">
              {/* Header (visible on mobile/tablet or when back button needed) */}
              <div className="flex items-center gap-3 mb-5">
                {mode === 'register' && showRegisterEmailForm ? (
                  <button
                    type="button"
                    onClick={() => { setShowRegisterEmailForm(false); setError(null); }}
                    className="h-8 px-2.5 rounded-[4px] border border-white/15 bg-white/[0.04] hover:bg-white/10 inline-flex items-center gap-1.5 text-xs font-semibold text-white/75 hover:text-white transition-colors cursor-pointer"
                    title="Revenir au choix d'inscription"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Retour</span>
                  </button>
                ) : mode !== 'login' ? (
                  <button
                    type="button"
                    onClick={() => { setMode('login'); resetForm(); }}
                    className="h-8 px-2.5 rounded-[4px] border border-white/15 bg-white/[0.04] hover:bg-white/10 inline-flex items-center gap-1.5 text-xs font-semibold text-white/75 hover:text-white transition-colors cursor-pointer"
                    title="Retour à la connexion"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Connexion</span>
                  </button>
                ) : onBack ? (
                  <button
                    type="button"
                    onClick={onBack}
                    className="w-8 h-8 rounded-[4px] border border-white/15 bg-white/[0.04] flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                ) : null}

                {/* Mobile brand header (shown on small screens) */}
                <div className="flex md:hidden items-center gap-2.5 notranslate select-none">
                  <DnaLogo className="w-8 h-8 drop-shadow-[0_0_2px_rgba(0,0,0,1)]" glow={true} />
                  <div className="flex flex-col leading-tight">
                    <h1 className="font-extrabold tracking-tight text-xl leading-none">
                      <span className="text-orange-500">Study</span>
                      <span className="text-blue-500">Cloud</span>
                    </h1>
                    <p className="text-[8px] text-amber-400 font-bold uppercase tracking-widest mt-0.5">
                      DKD TECHNOLOGIES
                    </p>
                  </div>
                </div>
              </div>

              {/* ── CHOOSE MODE ── */}
              {mode === 'choose' && (
                <>
                  <div className="pb-5 mb-6 border-b border-white/12">
                    <h2 className="text-2xl font-black text-white tracking-tight mb-1">Connexion</h2>
                    <p className="text-xs sm:text-sm text-white/55 font-medium">Choisissez votre méthode de connexion</p>
                  </div>

                  {/* Google button (Blue with official Google logo) */}
                  <button
                    id="auth-google-btn"
                    type="button"
                    onClick={() => handleGoogleSignIn('login')}
                    className="w-full h-12 px-5 rounded-[4px] font-bold text-sm text-white flex items-center justify-center gap-3 mb-4 transition-colors hover:brightness-110 cursor-pointer"
                    style={{
                      background: '#1a73e8',
                      border: '1px solid rgba(255, 255, 255, 0.22)',
                    }}
                  >
                    <div className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                      <svg width="15" height="15" viewBox="0 0 18 18" fill="none">
                        <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4" />
                        <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853" />
                        <path d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05" />
                        <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335" />
                      </svg>
                    </div>
                    <span>Continuer avec Google</span>
                  </button>

                  {/* Separator */}
                  <div className="flex items-center gap-3 mb-4">
                    <div className="flex-1 h-px bg-white/15" />
                    <span className="text-[11px] text-white/40 font-bold tracking-wider uppercase">OU</span>
                    <div className="flex-1 h-px bg-white/15" />
                  </div>

                  {/* Email buttons */}
                  <div className="space-y-3">
                    <button
                      id="auth-email-login-btn"
                      type="button"
                      onClick={() => { setMode('login'); resetForm(); }}
                      className="w-full h-11 px-5 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#DC4F09] border border-orange-400/35 flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Mail className="w-4 h-4" />
                      <span>Se connecter avec email</span>
                    </button>

                    <button
                      id="auth-email-register-btn"
                      type="button"
                      onClick={() => { setMode('register'); resetForm(); }}
                      className="w-full h-11 px-5 rounded-[4px] font-bold text-sm text-white/90 bg-white/[0.06] hover:bg-white/[0.11] border border-white/20 flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <User className="w-4 h-4" />
                      <span>Créer un compte</span>
                    </button>
                  </div>

                  {/* Error */}
                  {error && (
                    <div className="mt-4 p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-500/35">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-red-300 font-medium leading-relaxed">{error}</p>
                    </div>
                  )}
                </>
              )}

              {/* ── LOGIN / REGISTER VIEWS ── */}
              {(mode === 'login' || mode === 'register') && (
                <>
                  <div className="pb-4 mb-5 border-b border-white/12">
                    <h2 className="text-2xl sm:text-3xl font-black text-white mb-1 tracking-tight">
                      {mode === 'register' ? 'Créer un compte' : 'Connexion à votre espace'}
                    </h2>
                    <p className="text-xs sm:text-sm text-white/55 font-medium">
                      {mode === 'register'
                        ? (showRegisterEmailForm
                            ? 'Renseignez vos informations ci-dessous pour créer votre espace Cloud sécurisé'
                            : 'Choisissez votre méthode d’inscription pour créer votre espace Cloud sécurisé')
                        : 'Accédez à vos cours, documents et dossiers sauvegardés en toute sécurité'}
                    </p>
                  </div>

                  {/* Bannière professionnelle d'information (compte refusé/expiré ou compte non trouvé) */}
                  {accountNotFoundNotice && (
                    <div
                      className="mb-5 p-3.5 sm:p-4 rounded-[4px] flex items-start gap-3 border transition-all animate-fadeIn"
                      style={{
                        background: accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('refus') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                          ? 'rgba(239, 68, 68, 0.14)'
                          : 'rgba(234, 88, 12, 0.13)',
                        borderColor: accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('refus') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                          ? 'rgba(239, 68, 68, 0.45)'
                          : 'rgba(249, 115, 22, 0.4)',
                      }}
                    >
                      <div className="w-8 h-8 rounded-[4px] bg-orange-500/20 border border-orange-500/40 flex items-center justify-center shrink-0 mt-0.5 text-orange-400">
                        <AlertCircle className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-bold text-orange-300 uppercase tracking-wider">
                            {accountNotFoundNotice.toLowerCase().includes('refus')
                              ? 'Compte refusé — Informations incomplètes'
                              : accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                                ? 'Temps écoulé — Inscription annulée'
                                : 'Compte non trouvé — Inscription'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setAccountNotFoundNotice(null)}
                            className="text-white/45 hover:text-white p-1 transition-colors rounded-[4px] hover:bg-white/10 cursor-pointer"
                            title="Fermer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-white/90 leading-relaxed">
                          {accountNotFoundNotice}
                        </p>
                        {email && !accountNotFoundNotice.toLowerCase().includes('supprim') && (
                          <p className="text-[11px] text-orange-200/75 font-semibold mt-1.5 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Votre adresse email a été conservée ci-dessous pour vous faire gagner du temps.</span>
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ── INSCRIPTION REPLIÉE : 2 BOUTONS SEULEMENT (EMAIL OU GOOGLE) ── */}
                  {mode === 'register' && !showRegisterEmailForm ? (
                    <div className="space-y-3.5 py-1 animate-fadeIn">
                      {/* Bouton 1 : S'inscrire avec email (déroule le formulaire) */}
                      <button
                        id="auth-register-open-email-btn"
                        type="button"
                        onClick={() => {
                          setShowRegisterEmailForm(true);
                          setError(null);
                          setSuccess(null);
                        }}
                        className="w-full h-12 px-5 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#DC4F09] border border-orange-400/40 flex items-center justify-between transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3">
                          <span className="w-7 h-7 rounded-[3px] bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                            <Mail className="w-4 h-4 text-white" />
                          </span>
                          <span>S'inscrire avec email</span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
                      </button>

                      {/* Séparateur propre */}
                      <div className="flex items-center gap-3 py-0.5">
                        <div className="flex-1 h-px bg-white/15" />
                        <span className="text-[11px] font-bold text-white/40 uppercase tracking-wider">OU</span>
                        <div className="flex-1 h-px bg-white/15" />
                      </div>

                      {/* Bouton 2 : S'inscrire avec Google */}
                      <button
                        id="auth-register-google-btn"
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn('register')}
                        className="w-full h-12 px-5 rounded-[4px] font-bold text-sm text-white bg-[#1a73e8] hover:bg-[#1557b0] border border-white/22 flex items-center justify-between transition-colors disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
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
                                <svg width="16" height="16" viewBox="0 0 18 18" fill="none">
                                  <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
                                  <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853"/>
                                  <path d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
                                  <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
                                </svg>
                              </span>
                              <span>S'inscrire avec Google</span>
                            </span>
                            <ChevronRight className="w-4 h-4 text-white/80 shrink-0" />
                          </>
                        )}
                      </button>

                      {error && (
                        <div className="p-3 rounded-[4px] bg-red-500/15 border border-red-500/35 text-red-300 text-xs flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <p className="font-medium leading-relaxed">{error}</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* ── FORMULAIRE CONNEXION OU FORMULAIRE INSCRIPTION DÉROULÉ (CHAMPS CARRÉS PRO) ── */
                    <div className="animate-fadeIn">
                      {mode === 'register' && (
                        <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/12">
                          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-400">
                            <Mail className="w-3.5 h-3.5" />
                            <span>Inscription avec email</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => { setShowRegisterEmailForm(false); setError(null); }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-white/60 hover:text-white px-2 py-1 rounded-[4px] border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>Replier</span>
                          </button>
                        </div>
                      )}

                      <form onSubmit={handleEmailAuth} className="space-y-4">
                        {/* Nom (register only) */}
                        {mode === 'register' && (
                          <div>
                            <label htmlFor="auth-name-input" className="text-xs font-bold text-white/75 mb-1.5 block">
                              Nom complet <span className="text-orange-400">*</span>
                            </label>
                            <div className="relative">
                              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
                              <input
                                id="auth-name-input"
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Ex : Konan Alexandre"
                                required
                                className="w-full h-11 pl-10 pr-3.5 rounded-[4px] text-sm font-medium text-white placeholder-white/35 bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                autoComplete="name"
                              />
                            </div>
                          </div>
                        )}

                        {/* Email & Password Grid (2 columns alignées pour inscription, empilées pour connexion) */}
                        {mode === 'register' ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                              {/* Email */}
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <label htmlFor="auth-email-input" className="text-xs font-bold text-white/75">
                                    Adresse email / Gmail <span className="text-orange-400">*</span>
                                  </label>
                                  {email.trim().length > 0 && isValidEmail(email) && (
                                    <span className="text-[10.5px] font-bold text-emerald-400 flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Valide
                                    </span>
                                  )}
                                </div>
                                <div className="relative">
                                  <Mail className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                    ? 'text-red-400'
                                    : email.trim().length > 0 && isValidEmail(email)
                                      ? 'text-emerald-400'
                                      : 'text-white/35'
                                    }`} />
                                  <input
                                    id="auth-email-input"
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    onBlur={() => setEmailTouched(true)}
                                    placeholder="exemple@gmail.com"
                                    required
                                    className={`w-full h-11 pl-10 pr-9 rounded-[4px] text-sm font-medium text-white placeholder-white/35 bg-white/[0.06] outline-none transition-colors ${email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                      ? 'border border-red-500/80 focus:ring-1 focus:ring-red-500/50'
                                      : email.trim().length > 0 && isValidEmail(email)
                                        ? 'border border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/50'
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

                              {/* Password */}
                              <div>
                                <label htmlFor="auth-register-password-input" className="text-xs font-bold text-white/75 mb-1.5 block">
                                  Mot de passe <span className="text-orange-400">*</span>
                                </label>
                                <div className="relative">
                                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
                                  <input
                                    id="auth-register-password-input"
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="w-full h-11 pl-10 pr-10 rounded-[4px] text-sm font-medium text-white placeholder-white/35 bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                    autoComplete="off"
                                    data-lpignore="true"
                                    data-1p-ignore="true"
                                    data-form-type="other"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/80 transition-colors cursor-pointer"
                                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                  >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Exigences de sécurité du mot de passe (pleine largeur, 1 ligne alignée sans trou vide) */}
                            <div className="px-3.5 py-2.5 rounded-[4px] bg-white/[0.04] border border-white/12 space-y-1.5">
                              <p className="text-[11px] font-bold text-white/65">Le mot de passe doit comporter :</p>
                              <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                                <span className={`flex items-center gap-1.5 font-medium ${password.length >= 6 ? 'text-emerald-400' : 'text-white/45'}`}>
                                  <span>{password.length >= 6 ? '✓' : '○'}</span>
                                  <span>Min. 6 caractères</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[a-zA-Z]/.test(password) ? 'text-emerald-400' : 'text-white/45'}`}>
                                  <span>{/[a-zA-Z]/.test(password) ? '✓' : '○'}</span>
                                  <span>Des lettres (a-z)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[0-9]/.test(password) ? 'text-emerald-400' : 'text-white/45'}`}>
                                  <span>{/[0-9]/.test(password) ? '✓' : '○'}</span>
                                  <span>Des chiffres (0-9)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[^a-zA-Z0-9]/.test(password) ? 'text-emerald-400' : 'text-white/45'}`}>
                                  <span>{/[^a-zA-Z0-9]/.test(password) ? '✓' : '○'}</span>
                                  <span>Spécial (@, #, !, ...)</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* Login mode: Email & Password stack */
                          <>
                            {/* Email */}
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label htmlFor="auth-email-input" className="text-xs font-bold text-white/75">
                                  Adresse email / Gmail <span className="text-orange-400">*</span>
                                </label>
                                {email.trim().length > 0 && isValidEmail(email) && (
                                  <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Format valide
                                  </span>
                                )}
                              </div>
                              <div className="relative">
                                <Mail className={`absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                  ? 'text-red-400'
                                  : email.trim().length > 0 && isValidEmail(email)
                                    ? 'text-emerald-400'
                                    : 'text-white/35'
                                  }`} />
                                <input
                                  id="auth-email-input"
                                  type="email"
                                  value={email}
                                  onChange={(e) => setEmail(e.target.value)}
                                  onBlur={() => setEmailTouched(true)}
                                  placeholder="exemple@gmail.com"
                                  required
                                  className={`w-full h-11 pl-10 pr-9 rounded-[4px] text-sm font-medium text-white placeholder-white/35 bg-white/[0.06] outline-none transition-colors ${email.trim().length > 0 && !isValidEmail(email) && (email.includes('@') || emailTouched)
                                    ? 'border border-red-500/80 focus:ring-1 focus:ring-red-500/50'
                                    : email.trim().length > 0 && isValidEmail(email)
                                      ? 'border border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/50'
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
                                  Format invalide (doit respecter ex : nom@gmail.com)
                                </p>
                              )}
                            </div>

                            {/* Password */}
                            <div>
                              <div className="flex justify-between items-center mb-1.5">
                                <label htmlFor="auth-password-input" className="text-xs font-bold text-white/75">
                                  Mot de passe <span className="text-orange-400">*</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowForgotPassword(true);
                                    setError(null);
                                  }}
                                  className="text-xs font-bold text-orange-400 hover:text-orange-300 transition-colors cursor-pointer flex items-center gap-1"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  <span>Mot de passe oublié ?</span>
                                </button>
                              </div>
                              <div className="relative">
                                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/35" />
                                <input
                                  id="auth-password-input"
                                  type={showPassword ? 'text' : 'password'}
                                  value={password}
                                  onChange={(e) => setPassword(e.target.value)}
                                  placeholder="••••••••"
                                  required
                                  className="w-full h-11 pl-10 pr-10 rounded-[4px] text-sm font-medium text-white placeholder-white/35 bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                  autoComplete="off"
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  data-form-type="other"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((v) => !v)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/80 transition-colors cursor-pointer"
                                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                >
                                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </>
                        )}

                        {/* Questions de sécurité personnelles (register only) — 2 colonnes 100 % alignées et carrées */}
                        {mode === 'register' && (
                          <div className="pt-4 border-t border-white/12 space-y-3">
                            <div className="flex items-center gap-2 text-xs font-bold text-orange-400">
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span>Informations de sécurité pour récupération de compte</span>
                            </div>
                            <p className="text-[11px] text-white/55 leading-relaxed">
                              Renseignez vos réponses secrètes. Elles vous permettront de récupérer votre mot de passe en cas d'oubli.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              {/* Question 1 */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] font-bold text-white/75">
                                    Question secrète 1 <span className="text-orange-400">*</span>
                                  </label>
                                  <span className={`text-[10px] font-semibold tabular-nums ${securityAnswer1.length >= 30 ? 'text-amber-400' : 'text-white/45'}`}>
                                    {securityAnswer1.length}/30 max
                                  </span>
                                </div>
                                <select
                                  value={securityQuestion1}
                                  onChange={(e) => setSecurityQuestion1(e.target.value)}
                                  className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                                >
                                  <option value="Quelle est votre ville de naissance ?" className="bg-slate-900 text-white">Quelle est votre ville de naissance ?</option>
                                  <option value="Quel est le nom de votre premier animal de compagnie ?" className="bg-slate-900 text-white">Quel est le nom de votre premier animal de compagnie ?</option>
                                  <option value="Quel est votre plat ivoirien préféré ?" className="bg-slate-900 text-white">Quel est votre plat ivoirien préféré ?</option>
                                  <option value="Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?" className="bg-slate-900 text-white">Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?</option>
                                </select>
                                <input
                                  type="text"
                                  value={securityAnswer1}
                                  onChange={(e) => setSecurityAnswer1(e.target.value.slice(0, 30))}
                                  maxLength={30}
                                  placeholder="Votre réponse secrète (max 30 car.) *"
                                  required
                                  className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/35 bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                />
                              </div>

                              {/* Question 2 */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] font-bold text-white/75">
                                    Question secrète 2 <span className="text-orange-400">*</span>
                                  </label>
                                  <span className={`text-[10px] font-semibold tabular-nums ${securityAnswer2.length >= 30 ? 'text-amber-400' : 'text-white/45'}`}>
                                    {securityAnswer2.length}/30 max
                                  </span>
                                </div>
                                <select
                                  value={securityQuestion2}
                                  onChange={(e) => setSecurityQuestion2(e.target.value)}
                                  className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                                >
                                  <option value="Quel est le prénom de votre mère ?" className="bg-slate-900 text-white">Quel est le prénom de votre mère ?</option>
                                  <option value="Quel était votre surnom à l'école ?" className="bg-slate-900 text-white">Quel était votre surnom à l'école ?</option>
                                  <option value="Dans quelle commune avez-vous grandi ?" className="bg-slate-900 text-white">Dans quelle commune avez-vous grandi ?</option>
                                  <option value="Quel est le nom de votre école primaire ?" className="bg-slate-900 text-white">Quel est le nom de votre école primaire ?</option>
                                </select>
                                <input
                                  type="text"
                                  value={securityAnswer2}
                                  onChange={(e) => setSecurityAnswer2(e.target.value.slice(0, 30))}
                                  maxLength={30}
                                  placeholder="Votre réponse secrète (max 30 car.) *"
                                  required
                                  className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/35 bg-white/[0.06] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Error / Success */}
                        {error && (
                          <div className="p-3 rounded-[4px] bg-red-500/15 border border-red-500/35 text-red-300 text-xs space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                              <p className="font-medium leading-relaxed">{error}</p>
                            </div>
                            {mode === 'login' && (
                              <div className="pt-2 border-t border-red-500/25 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowForgotPassword(true);
                                    setError(null);
                                  }}
                                  className="text-[11px] font-bold text-white bg-red-500/30 hover:bg-red-500/50 px-2.5 py-1 rounded-[4px] transition-colors cursor-pointer flex items-center gap-1"
                                >
                                  <KeyRound className="w-3 h-3" />
                                  <span>Mot de passe oublié ? Récupérer ici</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {success && (
                          <div className="p-3 rounded-[4px] flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/35">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <p className="text-xs text-emerald-300 font-medium">{success}</p>
                          </div>
                        )}

                        {/* Case obligatoire d'acceptation des Conditions avant création de compte */}
                        {mode === 'register' && (
                          <label className="flex items-start gap-3 p-3 rounded-[4px] bg-white/[0.04] border border-white/15 hover:border-orange-500/45 transition-colors cursor-pointer select-none">
                            <input
                              id="auth-accept-terms"
                              type="checkbox"
                              checked={acceptedTerms}
                              onChange={(e) => setAcceptedTerms(e.target.checked)}
                              className="mt-0.5 w-4 h-4 rounded-[2px] accent-orange-500 cursor-pointer shrink-0"
                            />
                            <span className="text-[11px] sm:text-xs text-white/80 leading-relaxed font-medium">
                              J'ai lu et j'accepte les{' '}
                              <a
                                href={getLegalPortalUrl('cgu')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-400 hover:text-orange-300 underline font-bold"
                              >
                                Conditions d'utilisation
                              </a>
                              {' '}et la{' '}
                              <a
                                href={getLegalPortalUrl('privacy')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-400 hover:text-orange-300 underline font-bold"
                              >
                                Politique de confidentialité
                              </a>
                              {' '}de StudyCloud. <span className="text-orange-400">*</span>
                            </span>
                          </label>
                        )}

                        {/* Submit */}
                        <button
                          id="auth-submit-btn"
                          type="submit"
                          disabled={isLoading || (mode === 'register' && !acceptedTerms)}
                          className="w-full h-11 px-5 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 border transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          style={{
                            background: (isLoading || (mode === 'register' && !acceptedTerms)) ? 'rgba(234,88,12,0.35)' : '#EA580C',
                            borderColor: (isLoading || (mode === 'register' && !acceptedTerms)) ? 'rgba(234,88,12,0.25)' : 'rgba(251,146,60,0.45)',
                          }}
                        >
                          {isLoading ? (
                            <span className="flex items-center gap-2">
                              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              {mode === 'register' ? 'Création de compte...' : 'Connexion en cours...'}
                            </span>
                          ) : (
                            mode === 'register' ? 'Créer mon compte' : 'Se connecter'
                          )}
                        </button>
                      </form>

                      {/* Google alternative */}
                      <div className="my-4 flex items-center gap-3">
                        <div className="flex-1 h-px bg-white/15" />
                        <span className="text-[11px] font-bold text-white/40 uppercase tracking-wider">ou continuer avec</span>
                        <div className="flex-1 h-px bg-white/15" />
                      </div>

                      <button
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn(mode === 'register' ? 'register' : 'login')}
                        className="w-full h-11 px-5 rounded-[4px] font-bold text-sm text-white bg-[#1a73e8] hover:bg-[#1557b0] border border-white/22 flex items-center justify-center gap-3 transition-colors disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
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
                            <div className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                              <svg width="15" height="15" viewBox="0 0 18 18" fill="none">
                                <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
                                <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853"/>
                                <path d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
                                <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
                              </svg>
                            </div>
                            <span>{mode === 'register' ? "S'inscrire avec Google" : 'Continuer avec Google'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Switch mode (Connexion <-> Inscription) */}
                  <div className="mt-5 text-center">
                    <span className="text-xs sm:text-sm text-white/55 font-medium">
                      {mode === 'register' ? 'Vous avez déjà un compte ? ' : 'Pas encore de compte ? '}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); resetForm(); }}
                      className="text-xs sm:text-sm font-bold text-orange-400 hover:text-orange-300 transition-colors cursor-pointer underline underline-offset-4 ml-1"
                    >
                      {mode === 'register' ? 'Se connecter' : 'Créer un compte'}
                    </button>
                  </div>

                  {/* Mentions & Conditions d'utilisation (Worker dédié dkd-legal) */}
                  <div className="mt-5 pt-4 border-t border-white/12 text-center space-y-1">
                    <p className="text-[11px] text-white/45 leading-relaxed">
                      En continuant, vous acceptez les{' '}
                      <a
                        href={getLegalPortalUrl('cgu')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-orange-400 hover:text-orange-300 underline font-medium cursor-pointer"
                      >
                        Conditions d'utilisation
                      </a>
                      {' '}et la{' '}
                      <a
                        href={getLegalPortalUrl('privacy')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-orange-400 hover:text-orange-300 underline font-medium cursor-pointer"
                      >
                        Politique de confidentialité
                      </a>
                      .
                    </p>
                    <p className="text-[10px] text-white/35">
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
