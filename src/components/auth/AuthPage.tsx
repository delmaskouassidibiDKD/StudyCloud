import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, ArrowLeft, AlertCircle, CheckCircle2, X, ChevronRight, ChevronUp } from 'lucide-react';
import { StudyCloudAPI, getLegalPortalUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { DnaLogo } from '../DnaLogo';
import { LanguageSelector } from '../LanguageSelector';
import { EmailPendingVerification } from './EmailPendingVerification';
import { PhonePushNotification } from './PhonePushNotification';
import { ForgotPasswordFlow } from './ForgotPasswordFlow';
import { GmailBrandLogo, GoogleBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock } from './AuthBrandIcons';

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

  const fieldClass =
    'w-full h-11 px-3.5 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/40 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors';

  return (
    <div
      className="fixed inset-0 z-[99998] overflow-y-auto overflow-x-hidden overscroll-contain text-white"
      style={AUTH_CANVAS_STYLE}
    >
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
        className="min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 lg:px-8"
        style={{
          paddingTop: 'calc(3.5rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
        }}
      >
        {/* Cadre principal bleu StudyCloud structuré, carré et professionnel */}
        <div className="relative z-10 w-full max-w-5xl bg-[#12163b]/60 backdrop-blur-md border border-white/15 rounded-[4px] overflow-hidden shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche (Panneau institutionnel StudyCloud — desktop) */}
            <aside className="hidden md:flex md:col-span-5 flex-col justify-between bg-[#0e1233]/65 border-r border-white/12 p-7 lg:p-9">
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
                <p className="text-xs text-white/60 leading-relaxed mb-6">
                  Particuliers, étudiants, créateurs, indépendants et entreprises : un espace centralisé réunissant stockage cloud sécurisé, explorateur de ressources, place de marché et assistance IA.
                </p>

                {/* Liste structurée en lignes nettes */}
                <div className="divide-y divide-white/12 border-t border-b border-white/12">
                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">01</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Explorateur &amp; Hub de Ressources
                      </h4>
                      <p className="text-[11px] text-white/55 leading-relaxed">
                        Outils incontournables du web, logiciels et liens organisés pour travailler efficacement.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">02</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Place de Marché &amp; Boutique
                      </h4>
                      <p className="text-[11px] text-white/55 leading-relaxed">
                        Créez votre boutique en ligne pour proposer vos documents numériques, fiches et contenus.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">03</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Stockage Cloud &amp; Classeur 3D
                      </h4>
                      <p className="text-[11px] text-white/55 leading-relaxed">
                        Sauvegardez vos documents, photos, audios et vidéos accessibles partout avec visionneuses intégrées.
                      </p>
                    </div>
                  </div>

                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">04</span>
                    <div>
                      <h4 className="text-xs font-bold text-white mb-0.5">
                        Assistant IA Delmas &amp; Partage
                      </h4>
                      <p className="text-[11px] text-white/55 leading-relaxed">
                        Synthèses, rédaction, création pédagogique et partage sécurisé de dossiers en un clic.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Pied de colonne */}
              <div className="pt-6 flex items-center justify-between text-[11px] text-white/45">
                <span>DKD TECHNOLOGIES</span>
                <span className="font-semibold text-orange-400">Espace Cloud Sécurisé</span>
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
                      className="h-8 px-3 rounded-[4px] border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white transition-colors cursor-pointer"
                      title="Revenir au choix d'inscription"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Retour</span>
                    </button>
                  ) : mode !== 'login' ? (
                    <button
                      type="button"
                      onClick={() => { setMode('login'); resetForm(); }}
                      className="h-8 px-3 rounded-[4px] border border-white/20 bg-white/[0.06] hover:bg-white/[0.12] inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white transition-colors cursor-pointer"
                      title="Retour à la connexion"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Connexion</span>
                    </button>
                  ) : onBack ? (
                    <button
                      type="button"
                      onClick={onBack}
                      className="w-8 h-8 rounded-[4px] border border-white/20 bg-white/[0.06] flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  ) : null}

                  {/* Marque sur mobile */}
                  <div className="flex md:hidden items-center gap-2.5 notranslate select-none">
                    <DnaLogo className="w-8 h-8 shrink-0" glow={false} />
                    <div className="flex flex-col leading-tight">
                      <h1 className="font-extrabold tracking-tight text-lg leading-none">
                        <span className="text-orange-500">Study</span>
                        <span className="text-blue-400">Cloud</span>
                      </h1>
                      <p className="text-[8px] text-amber-400 font-bold uppercase tracking-[0.16em] mt-0.5">
                        DKD TECHNOLOGIES
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── CHOOSE MODE ── */}
              {mode === 'choose' && (
                <>
                  <div className="pb-4 mb-6 border-b border-white/12">
                    <h2 className="text-2xl font-bold text-white tracking-tight mb-1">Connexion</h2>
                    <p className="text-xs sm:text-sm text-white/60 font-medium">
                      Sélectionnez votre méthode d’accès à StudyCloud
                    </p>
                  </div>

                  {/* Bouton Google officiel bleu */}
                  <button
                    id="auth-google-btn"
                    type="button"
                    onClick={() => handleGoogleSignIn('login')}
                    className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1a73e8] hover:bg-[#1557b0] border border-white/20 flex items-center justify-between transition-colors mb-3 cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                        <GoogleBrandLogo size={16} />
                      </span>
                      <span>Continuer avec Google</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-white/75 shrink-0" />
                  </button>

                  {/* Séparateur */}
                  <div className="flex items-center gap-3 my-4">
                    <div className="flex-1 h-px bg-white/15" />
                    <span className="text-[11px] text-white/45 font-semibold tracking-wider uppercase">OU</span>
                    <div className="flex-1 h-px bg-white/15" />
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
                      <ChevronRight className="w-4 h-4 text-white/75 shrink-0" />
                    </button>

                    <button
                      id="auth-email-register-btn"
                      type="button"
                      onClick={() => { setMode('register'); resetForm(); }}
                      className="w-full h-11 px-4 rounded-[4px] font-semibold text-sm text-white/90 bg-white/[0.05] hover:bg-white/[0.11] border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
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
                  <div className="pb-4 mb-5 border-b border-white/12">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                      {mode === 'register' ? 'Nouveau compte StudyCloud' : 'Accès membre'}
                    </p>
                    <h2 className="text-2xl font-bold text-white mb-1 tracking-tight">
                      {mode === 'register' ? 'Créer un compte' : 'Connexion à votre espace'}
                    </h2>
                    <p className="text-xs sm:text-sm text-white/60 font-medium">
                      {mode === 'register'
                        ? (showRegisterEmailForm
                            ? 'Complétez les informations ci-dessous pour créer votre compte sécurisé.'
                            : 'Choisissez votre méthode d’inscription pour commencer.')
                        : 'Accédez à vos cours, documents et dossiers sauvegardés en toute sécurité.'}
                    </p>
                  </div>

                  {/* Bannière d'information (compte refusé/expiré ou compte non trouvé) */}
                  {accountNotFoundNotice && (
                    <div
                      className={`mb-5 p-3.5 rounded-[4px] flex items-start gap-3 border ${
                        accountNotFoundNotice.toLowerCase().includes('supprim') || accountNotFoundNotice.toLowerCase().includes('refus') || accountNotFoundNotice.toLowerCase().includes('écoulé') || accountNotFoundNotice.toLowerCase().includes('expir')
                          ? 'bg-red-500/15 border-red-500/45'
                          : 'bg-orange-500/12 border-orange-500/40'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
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
                            className="text-white/50 hover:text-white p-1 transition-colors rounded-[4px] hover:bg-white/10 cursor-pointer"
                            title="Fermer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs text-white/90 leading-relaxed">
                          {accountNotFoundNotice}
                        </p>
                        {email && !accountNotFoundNotice.toLowerCase().includes('supprim') && (
                          <p className="text-[11px] text-emerald-300/90 font-medium mt-1.5 flex items-center gap-1.5">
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
                        <ChevronRight className="w-4 h-4 text-white/75 shrink-0" />
                      </button>

                      {/* Séparateur propre */}
                      <div className="flex items-center gap-3 py-1">
                        <div className="flex-1 h-px bg-white/15" />
                        <span className="text-[11px] font-semibold text-white/45 uppercase tracking-wider">OU</span>
                        <div className="flex-1 h-px bg-white/15" />
                      </div>

                      {/* Bouton 2 : S'inscrire avec Google (bleu Google officiel) */}
                      <button
                        id="auth-register-google-btn"
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn('register')}
                        className="w-full h-12 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1a73e8] hover:bg-[#1557b0] border border-white/20 flex items-center justify-between transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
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
                                    className={`w-full h-11 pl-3.5 pr-9 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/40 bg-white/[0.08] outline-none transition-colors ${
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
                                    className="w-full h-11 pl-3.5 pr-10 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/40 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                    autoComplete="off"
                                    data-lpignore="true"
                                    data-1p-ignore="true"
                                    data-form-type="other"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white transition-colors cursor-pointer"
                                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                  >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Exigences de sécurité du mot de passe (pleine largeur alignée) */}
                            <div className="px-3.5 py-2.5 rounded-[4px] bg-white/[0.05] border border-white/12 space-y-1.5">
                              <p className="text-[11px] font-semibold text-white/65">Le mot de passe doit comporter :</p>
                              <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-1 text-[11px]">
                                <span className={`flex items-center gap-1.5 font-medium ${password.length >= 6 ? 'text-emerald-400' : 'text-white/50'}`}>
                                  <span>{password.length >= 6 ? '✓' : '—'}</span>
                                  <span>Min. 6 caractères</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[a-zA-Z]/.test(password) ? 'text-emerald-400' : 'text-white/50'}`}>
                                  <span>{/[a-zA-Z]/.test(password) ? '✓' : '—'}</span>
                                  <span>Des lettres (a-z)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[0-9]/.test(password) ? 'text-emerald-400' : 'text-white/50'}`}>
                                  <span>{/[0-9]/.test(password) ? '✓' : '—'}</span>
                                  <span>Des chiffres (0-9)</span>
                                </span>
                                <span className={`flex items-center gap-1.5 font-medium ${/[^a-zA-Z0-9]/.test(password) ? 'text-emerald-400' : 'text-white/50'}`}>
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
                                <label htmlFor="auth-email-input" className="text-xs font-semibold text-white/85">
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
                                  className={`w-full h-11 pl-3.5 pr-9 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/40 bg-white/[0.08] outline-none transition-colors ${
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

                            <div>
                              <div className="flex justify-between items-center mb-1.5">
                                <label htmlFor="auth-password-input" className="text-xs font-semibold text-white/85">
                                  Mot de passe <span className="text-orange-400">*</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowForgotPassword(true);
                                    setError(null);
                                  }}
                                  className="text-xs font-semibold text-orange-400 hover:text-orange-300 transition-colors cursor-pointer"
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
                                  className="w-full h-11 pl-3.5 pr-10 rounded-[4px] text-base sm:text-sm font-medium text-white placeholder-white/40 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                  autoComplete="off"
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  data-form-type="other"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((v) => !v)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white transition-colors cursor-pointer"
                                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                                >
                                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          </>
                        )}

                        {/* Questions de sécurité (register only — 2 colonnes symétriques carrées) */}
                        {mode === 'register' && (
                          <div className="pt-4 border-t border-white/12 space-y-3">
                            <div>
                              <p className="text-xs font-bold text-orange-400 uppercase tracking-wider">
                                Récupération de compte
                              </p>
                              <p className="text-[11px] text-white/55 mt-0.5 leading-relaxed">
                                Renseignez vos deux réponses secrètes pour récupérer votre mot de passe en cas d’oubli.
                              </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                              {/* Question 1 */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] font-semibold text-white/85">
                                    Question secrète 1 <span className="text-orange-400">*</span>
                                  </label>
                                  <span className={`text-[10px] font-mono font-semibold tabular-nums ${securityAnswer1.length >= 30 ? 'text-amber-400' : 'text-white/50'}`}>
                                    {securityAnswer1.length}/30
                                  </span>
                                </div>
                                <select
                                  value={securityQuestion1}
                                  onChange={(e) => setSecurityQuestion1(e.target.value)}
                                  className="w-full h-10 px-3 rounded-[4px] text-base sm:text-xs font-medium text-white bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                                >
                                  <option value="Quelle est votre ville de naissance ?" className="bg-[#1a1a3e] text-white">Quelle est votre ville de naissance ?</option>
                                  <option value="Quel est le nom de votre premier animal de compagnie ?" className="bg-[#1a1a3e] text-white">Quel est le nom de votre premier animal de compagnie ?</option>
                                  <option value="Quel est votre plat ivoirien préféré ?" className="bg-[#1a1a3e] text-white">Quel est votre plat ivoirien préféré ?</option>
                                  <option value="Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?" className="bg-[#1a1a3e] text-white">Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?</option>
                                </select>
                                <input
                                  type="text"
                                  value={securityAnswer1}
                                  onChange={(e) => setSecurityAnswer1(e.target.value.slice(0, 30))}
                                  maxLength={30}
                                  placeholder="Votre réponse secrète (max 30 car.) *"
                                  required
                                  className="w-full h-10 px-3 rounded-[4px] text-base sm:text-xs font-medium text-white placeholder-white/40 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                />
                              </div>

                              {/* Question 2 */}
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <label className="text-[11px] font-semibold text-white/85">
                                    Question secrète 2 <span className="text-orange-400">*</span>
                                  </label>
                                  <span className={`text-[10px] font-mono font-semibold tabular-nums ${securityAnswer2.length >= 30 ? 'text-amber-400' : 'text-white/50'}`}>
                                    {securityAnswer2.length}/30
                                  </span>
                                </div>
                                <select
                                  value={securityQuestion2}
                                  onChange={(e) => setSecurityQuestion2(e.target.value)}
                                  className="w-full h-10 px-3 rounded-[4px] text-base sm:text-xs font-medium text-white bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                                >
                                  <option value="Quel est le prénom de votre mère ?" className="bg-[#1a1a3e] text-white">Quel est le prénom de votre mère ?</option>
                                  <option value="Quel était votre surnom à l'école ?" className="bg-[#1a1a3e] text-white">Quel était votre surnom à l'école ?</option>
                                  <option value="Dans quelle commune avez-vous grandi ?" className="bg-[#1a1a3e] text-white">Dans quelle commune avez-vous grandi ?</option>
                                  <option value="Quel est le nom de votre école primaire ?" className="bg-[#1a1a3e] text-white">Quel est le nom de votre école primaire ?</option>
                                </select>
                                <input
                                  type="text"
                                  value={securityAnswer2}
                                  onChange={(e) => setSecurityAnswer2(e.target.value.slice(0, 30))}
                                  maxLength={30}
                                  placeholder="Votre réponse secrète (max 30 car.) *"
                                  required
                                  className="w-full h-10 px-3 rounded-[4px] text-base sm:text-xs font-medium text-white placeholder-white/40 bg-white/[0.08] border border-white/20 hover:border-white/30 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Error / Success */}
                        {error && (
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
                            <span className="text-[11px] sm:text-xs text-white/80 leading-relaxed font-medium">
                              J'ai lu et j'accepte les{' '}
                              <a
                                href={getLegalPortalUrl('cgu')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-400 hover:text-orange-300 underline font-semibold"
                              >
                                Conditions d'utilisation
                              </a>
                              {' '}et la{' '}
                              <a
                                href={getLegalPortalUrl('privacy')}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-orange-400 hover:text-orange-300 underline font-semibold"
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
                          className="w-full h-11 px-5 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isLoading ? (
                            <span className="flex items-center gap-2">
                              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                              </svg>
                              {mode === 'register' ? 'Création du compte...' : 'Connexion en cours...'}
                            </span>
                          ) : (
                            mode === 'register' ? 'Créer mon compte' : 'Se connecter'
                          )}
                        </button>
                      </form>

                      {/* Option Google bleu officiel */}
                      <div className="my-4 flex items-center gap-3">
                        <div className="flex-1 h-px bg-white/15" />
                        <span className="text-[11px] font-semibold text-white/45 uppercase tracking-wider">ou continuer avec</span>
                        <div className="flex-1 h-px bg-white/15" />
                      </div>

                      <button
                        type="button"
                        disabled={isGoogleLoading}
                        onClick={() => handleGoogleSignIn(mode === 'register' ? 'register' : 'login')}
                        className="w-full h-11 px-4 rounded-[4px] font-semibold text-sm text-white bg-[#1a73e8] hover:bg-[#1557b0] border border-white/20 flex items-center justify-center gap-3 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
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
                    </div>
                  )}

                  {/* Bascule Connexion <-> Inscription */}
                  <div className="mt-5 text-center">
                    <span className="text-xs sm:text-sm text-white/60 font-medium">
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

                  {/* Mentions légales */}
                  <div className="mt-5 pt-4 border-t border-white/12 text-center space-y-1">
                    <p className="text-[11px] text-white/50 leading-relaxed">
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
                    <p className="text-[10px] text-white/40">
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
