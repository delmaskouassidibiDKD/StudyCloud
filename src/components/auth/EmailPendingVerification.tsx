import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Clock, RefreshCw, ArrowLeft, CheckCircle2, AlertTriangle, ShieldAlert } from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { DnaLogo } from '../DnaLogo';
import { GmailBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock } from './AuthBrandIcons';

interface EmailPendingVerificationProps {
  email: string;
  isLogin?: boolean;
  onBackToLogin: () => void;
  onEmailVerified?: (token: string, user: any) => void;
}

export function EmailPendingVerification({
  email,
  isLogin = false,
  onBackToLogin,
  onEmailVerified,
}: EmailPendingVerificationProps) {
  useAuthViewportLock();
  const [secondsLeft, setSecondsLeft] = useState(70);
  const [blockedUntil, setBlockedUntil] = useState<string | null>(null);
  const [blockStage, setBlockStage] = useState(1);
  const [resendCount, setResendCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isManualChecking, setIsManualChecking] = useState(false);
  const [isAutoDetected, setIsAutoDetected] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlightControllerRef = useRef<AbortController | null>(null);
  const inFlightStartedAtRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const isAutoDetectedRef = useRef<boolean>(false);

  const isBlocked = !!blockedUntil && new Date(blockedUntil).getTime() > Date.now();

  const COOLDOWN_KEY = `sc_resend_target_${email.toLowerCase()}`;
  const BLOCKED_KEY = `sc_resend_blocked_${email.toLowerCase()}`;
  const COUNT_KEY = `sc_resend_count_${email.toLowerCase()}`;
  const VERIF_START_KEY = `sc_verif_start_${email.toLowerCase()}`;
  const COOLDOWN_DURATION_MS = 70 * 1000; // 70 secondes entre deux demandes de renvoi
  const MAX_VERIF_WINDOW_MS = 30 * 60 * 1000; // 30 minutes max pour finaliser l'inscription

  // Initialisation et restauration de l'état persistant
  useEffect(() => {
    if (!localStorage.getItem(VERIF_START_KEY)) {
      localStorage.setItem(VERIF_START_KEY, Date.now().toString());
    }
    // Vérifier notice d'expiration éventuelle stockée lors d'un clic sur lien expiré
    const expiredNotice = localStorage.getItem('sc_verification_expired_notice');
    if (expiredNotice) {
      setError(expiredNotice);
      localStorage.removeItem('sc_verification_expired_notice');
    }

    // 1. Restaurer le compteur de renvois
    const savedCount = localStorage.getItem(COUNT_KEY);
    if (savedCount !== null) {
      setResendCount(parseInt(savedCount, 10) || 0);
    } else {
      setResendCount(0);
    }

    // 2. Restaurer le blocage progressif
    const savedBlockedUntil = localStorage.getItem(BLOCKED_KEY);
    if (savedBlockedUntil) {
      const blockedTime = new Date(savedBlockedUntil).getTime();
      if (blockedTime > Date.now()) {
        setBlockedUntil(savedBlockedUntil);
      } else {
        localStorage.removeItem(BLOCKED_KEY);
        localStorage.setItem(COUNT_KEY, '0');
        setBlockedUntil(null);
        setResendCount(0);
      }
    }

    // 3. Restaurer le décompteur de 70 secondes
    const savedTarget = localStorage.getItem(COOLDOWN_KEY);
    if (savedTarget) {
      const targetTime = parseInt(savedTarget, 10);
      const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
      if (remaining > 0) {
        setSecondsLeft(remaining);
      } else {
        setSecondsLeft(0);
      }
    } else {
      // Premier affichage : décompte initial de 70s
      const targetTime = Date.now() + COOLDOWN_DURATION_MS;
      localStorage.setItem(COOLDOWN_KEY, targetTime.toString());
      setSecondsLeft(70);
    }
  }, [email]);

  // Horloge de mise à jour toutes les 500ms et réveil instantané à la réactivation de l'écran
  useEffect(() => {
    const syncCooldown = () => {
      // Vérifier le blocage de 3h
      const savedBlockedUntil = localStorage.getItem(BLOCKED_KEY);
      if (savedBlockedUntil) {
        const blockedTime = new Date(savedBlockedUntil).getTime();
        const now = Date.now();
        if (blockedTime > now) {
          setBlockedUntil(savedBlockedUntil);
        } else {
          localStorage.removeItem(BLOCKED_KEY);
          localStorage.setItem(COUNT_KEY, '0');
          setBlockedUntil(null);
          setResendCount(0);
        }
      }

      // Vérifier l'expiration globale de 30 minutes en arrière-plan
      const verifStartStr = localStorage.getItem(VERIF_START_KEY);
      if (verifStartStr && Date.now() - parseInt(verifStartStr, 10) >= MAX_VERIF_WINDOW_MS) {
        localStorage.removeItem(VERIF_START_KEY);
        localStorage.removeItem(COOLDOWN_KEY);
        localStorage.removeItem('sc_pending_verification_email');
        localStorage.removeItem('sc_pending_verification_is_login');
        if (!isLogin) {
          StudyCloudAPI.cancelUnfinalizedAccount({ email }).catch(() => {});
          localStorage.setItem('sc_auth_redirect_mode', 'register');
          localStorage.setItem(
            'sc_auth_redirect_notice',
            "Le délai de 30 minutes pour finaliser votre inscription est écoulé. Vos informations et votre adresse e-mail ont été automatiquement supprimées. Veuillez recommencer l'inscription depuis le départ."
          );
          window.dispatchEvent(new Event('studycloud_auth_redirect'));
        }
        onBackToLogin();
        return;
      }

      // Vérifier le décompteur de 70 secondes
      const savedTarget = localStorage.getItem(COOLDOWN_KEY);
      if (savedTarget) {
        const targetTime = parseInt(savedTarget, 10);
        const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
        setSecondsLeft(remaining);
      } else {
        setSecondsLeft(0);
      }
    };

    syncCooldown();
    const interval = setInterval(syncCooldown, 500);

    const handleWakeUp = () => syncCooldown();
    document.addEventListener('visibilitychange', handleWakeUp);
    window.addEventListener('focus', handleWakeUp);
    window.addEventListener('pageshow', handleWakeUp);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleWakeUp);
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('pageshow', handleWakeUp);
    };
  }, [email]);

  // Vérification en direct auprès du serveur (avec protection anti-gel iOS Safari/PWA)
  const runVerificationCheck = useCallback(async (forceManual = false) => {
    if (!email || isAutoDetectedRef.current) return;
    if (!forceManual && typeof document !== 'undefined' && document.hidden) return;

    // Sur iPhone/iOS, une requête lancée juste avant de passer dans l'app Mail peut rester gelée :
    // si une requête précédente dure > 6s (ou si forceManual), on l'annule proprement et on relance.
    if (inFlightControllerRef.current) {
      const elapsed = Date.now() - inFlightStartedAtRef.current;
      if (forceManual || elapsed > 6000) {
        try {
          inFlightControllerRef.current.abort();
        } catch {}
        inFlightControllerRef.current = null;
      } else {
        return;
      }
    }

    const controller = new AbortController();
    inFlightControllerRef.current = controller;
    inFlightStartedAtRef.current = Date.now();
    const timeoutId = window.setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, 6500);

    if (forceManual) {
      setIsManualChecking(true);
      setError(null);
    }

    try {
      const res: any = await StudyCloudAPI.checkVerificationStatus(email, controller.signal);
      if (res && res.confirmed && res.token && res.user && isMountedRef.current) {
        isAutoDetectedRef.current = true;
        setIsAutoDetected(true);
        setMessage("Confirmation validée avec succès. Passage automatique à l'étape suivante...");

        localStorage.removeItem('sc_pending_verification_email');
        localStorage.removeItem('sc_pending_verification_is_login');
        localStorage.removeItem('sc_onboarding_expired_notice');
        localStorage.removeItem('sc_verification_expired_notice');
        localStorage.removeItem('dkd_verification_status');
        localStorage.removeItem('sc_email_verified_signal');

        setTimeout(() => {
          if (onEmailVerified) {
            onEmailVerified(res.token, res.user);
          } else {
            localStorage.setItem('sc_auth_token', res.token);
            localStorage.setItem('sc_auth_user', JSON.stringify(res.user));
            if (res.user?.id) localStorage.setItem('unifolder_user_id', String(res.user.id));
            localStorage.setItem('sc_last_active_at', String(Date.now()));
            window.location.reload();
          }
        }, 300);
      } else if (res && !res.confirmed && isMountedRef.current) {
        if (typeof res.resendCount === 'number') {
          setResendCount(res.resendCount);
          localStorage.setItem(COUNT_KEY, res.resendCount.toString());
        }
        if (res.isBlocked && res.blockedUntil) {
          setBlockedUntil(res.blockedUntil);
          localStorage.setItem(BLOCKED_KEY, res.blockedUntil);
        } else if (!res.isBlocked && !res.blockedUntil) {
          setBlockedUntil((prev) => {
            if (prev) localStorage.removeItem(BLOCKED_KEY);
            return null;
          });
        }
        if (typeof res.blockStage === 'number' && res.blockStage > 0) {
          setBlockStage(res.blockStage);
        }
        if (forceManual) {
          setError("La confirmation n'a pas encore été reçue. Cliquez sur le lien dans votre email puis réessayez.");
        }
      }
    } catch {
      if (forceManual && isMountedRef.current) {
        setError("Impossible de vérifier pour le moment. Vérifiez votre connexion internet et réessayez.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (inFlightControllerRef.current === controller) {
        inFlightControllerRef.current = null;
      }
      if (forceManual && isMountedRef.current) {
        setIsManualChecking(false);
      }
    }
  }, [email, onEmailVerified, COUNT_KEY, BLOCKED_KEY]);

  // Polling automatique et détection instantanée (iPhone, Android, Ordinateur)
  useEffect(() => {
    isMountedRef.current = true;

    // Vérification immédiate au montage
    runVerificationCheck(false);

    // 1. Polling régulier toutes les 2 secondes
    const pollInterval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        runVerificationCheck(false);
      }
    }, 2000);

    // 2. Réveil immédiat au retour depuis Apple Mail / Gmail sur iPhone (annule tout fetch gelé par iOS)
    const handleImmediateWakeUp = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stored = localStorage.getItem('dkd_verification_status');
        if (stored) {
          const data = JSON.parse(stored);
          if (Date.now() - data.timestamp < 300000 && data.status === 'confirmed') {
            localStorage.removeItem('dkd_verification_status');
          }
        }
      } catch {}
      if (inFlightControllerRef.current) {
        try {
          inFlightControllerRef.current.abort();
        } catch {}
        inFlightControllerRef.current = null;
      }
      runVerificationCheck(false);
    };

    document.addEventListener('visibilitychange', handleImmediateWakeUp);
    window.addEventListener('focus', handleImmediateWakeUp);
    window.addEventListener('pageshow', handleImmediateWakeUp);
    window.addEventListener('online', handleImmediateWakeUp);

    // 3. Écoute instantanée sur le même navigateur via BroadcastChannel
    let broadcastChannel: BroadcastChannel | null = null;
    try {
      broadcastChannel = new BroadcastChannel('studycloud_email_verification');
      broadcastChannel.onmessage = (ev) => {
        if (ev.data && (ev.data.email === email || ev.data.success)) {
          runVerificationCheck(false);
        }
      };
    } catch {}

    // 4. Écoute des signaux de stockage
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'dkd_verification_status' || e.key === 'sc_email_verified_signal') {
        runVerificationCheck(false);
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      isMountedRef.current = false;
      clearInterval(pollInterval);
      if (inFlightControllerRef.current) {
        try {
          inFlightControllerRef.current.abort();
        } catch {}
        inFlightControllerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleImmediateWakeUp);
      window.removeEventListener('focus', handleImmediateWakeUp);
      window.removeEventListener('pageshow', handleImmediateWakeUp);
      window.removeEventListener('online', handleImmediateWakeUp);
      window.removeEventListener('storage', handleStorageEvent);
      if (broadcastChannel) {
        try {
          broadcastChannel.close();
        } catch {}
      }
    };
  }, [email, runVerificationCheck]);

  // Renvoyer l'email
  const handleResend = async () => {
    if (secondsLeft > 0 || blockedUntil || isLoading) return;

    setIsLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res: any = await StudyCloudAPI.resendVerification(email);

      if (res.success) {
        const newCount = typeof res.resendCount === 'number' ? res.resendCount : (resendCount + 1);
        setResendCount(newCount);
        localStorage.setItem(COUNT_KEY, newCount.toString());

        const stage = typeof res.blockStage === 'number' && res.blockStage > 0 ? res.blockStage : 1;
        setBlockStage(stage);

        // Relancer le décompte persistant de 70 secondes
        const targetTime = res.nextAllowedAt ? new Date(res.nextAllowedAt).getTime() : (Date.now() + COOLDOWN_DURATION_MS);
        localStorage.setItem(COOLDOWN_KEY, targetTime.toString());
        const remaining = Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
        setSecondsLeft(remaining || 70);

        // Si bloqué (après 5 tentatives)
        if (res.isBlocked || res.blockedUntil || newCount >= 5) {
          const stageHours = stage === 1 ? 1 : stage === 2 ? 3 : 24;
          const blockDate = res.blockedUntil || new Date(Date.now() + stageHours * 3600 * 1000).toISOString();
          setBlockedUntil(blockDate);
          localStorage.setItem(BLOCKED_KEY, blockDate);
          setError(`Quota de 5 renvois atteint. Votre compte est suspendu temporairement pendant ${stageHours} heure${stageHours > 1 ? 's' : ''}.`);
        } else {
          setMessage('Un nouveau lien de confirmation vient de vous être envoyé par email.');
        }
      } else {
        if (res.isBlocked && res.blockedUntil) {
          setBlockedUntil(res.blockedUntil);
          localStorage.setItem(BLOCKED_KEY, res.blockedUntil);
          if (res.blockStage) setBlockStage(res.blockStage);
        }
        setError(res.error || "Impossible de renvoyer l'email.");
      }
    } catch (err: any) {
      if (err.data?.isBlocked && err.data?.blockedUntil) {
        setBlockedUntil(err.data.blockedUntil);
        localStorage.setItem(BLOCKED_KEY, err.data.blockedUntil);
        if (err.data.blockStage) setBlockStage(err.data.blockStage);
        if (typeof err.data.resendCount === 'number') {
          setResendCount(err.data.resendCount);
          localStorage.setItem(COUNT_KEY, err.data.resendCount.toString());
        }
      }
      setError(err.message || "Erreur lors du renvoi de l'email.");
    } finally {
      setIsLoading(false);
    }
  };

  // Formatage du décompte en secondes (ex: 70s)
  const formatSeconds = (sec: number) => {
    return `${sec}s`;
  };

  // Calcul du temps restant de blocage (heures, minutes et secondes en direct)
  const formatBlockedTime = () => {
    if (!blockedUntil) return '';
    const remainingMs = Math.max(0, new Date(blockedUntil).getTime() - Date.now());
    const hours = Math.floor(remainingMs / (3600 * 1000));
    const minutes = Math.floor((remainingMs % (3600 * 1000)) / 60000);
    const seconds = Math.floor((remainingMs % 60000) / 1000);
    if (hours > 0) {
      return `${hours}h ${minutes.toString().padStart(2, '0')}m ${seconds.toString().padStart(2, '0')}s`;
    }
    if (minutes > 0) {
      return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
    }
    return `${seconds}s`;
  };

  return (
    <div
      className="fixed inset-0 z-[99998] overflow-y-auto overflow-x-hidden overscroll-contain text-white"
      style={AUTH_CANVAS_STYLE}
    >
      <div
        className="min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 lg:px-8"
        style={{
          paddingTop: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
          paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Cadre principal structuré, carré et professionnel */}
        <div className="relative z-10 w-full max-w-4xl bg-[#12163b]/65 backdrop-blur-md border border-white/15 rounded-[4px] overflow-hidden shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche (Guide de vérification structuré) */}
            <aside className="md:col-span-5 bg-[#0e1233]/70 border-b md:border-b-0 md:border-r border-white/12 p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div>
                {/* Marque StudyCloud officielle */}
                <div className="flex items-center gap-2.5 pb-5 mb-5 border-b border-white/10 notranslate select-none">
                  <DnaLogo className="w-9 h-9 shrink-0" glow={false} />
                  <div className="flex flex-col leading-tight">
                    <h1 className="font-black tracking-tight text-lg leading-none">
                      <span className="text-orange-500">Study</span>
                      <span className="text-blue-400">Cloud</span>
                    </h1>
                    <p className="text-[8.5px] text-white/50 font-bold uppercase tracking-[0.16em] mt-1">
                      DKD TECHNOLOGIES
                    </p>
                  </div>
                </div>

                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-2">
                  {isLogin ? 'Validation de session' : 'Vérification d’inscription'}
                </p>
                <h3 className="text-base font-bold text-white leading-snug mb-4">
                  {isLogin
                    ? 'Confirmez cette connexion depuis votre boîte mail.'
                    : 'Finalisez la validation de votre adresse email.'}
                </h3>

                {/* Étapes numérotées */}
                <div className="divide-y divide-white/10 border-t border-b border-white/10">
                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">01</span>
                    <div>
                      <p className="text-xs font-semibold text-white">Ouvrez votre boîte mail</p>
                      <p className="text-[11px] text-white/50 mt-0.5 leading-relaxed">
                        Consultez votre messagerie (et le dossier Spams si besoin).
                      </p>
                    </div>
                  </div>
                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">02</span>
                    <div>
                      <p className="text-xs font-semibold text-white">Cliquez sur le lien sécurisé</p>
                      <p className="text-[11px] text-white/50 mt-0.5 leading-relaxed">
                        Le lien à usage unique valide votre identité immédiatement.
                      </p>
                    </div>
                  </div>
                  <div className="py-3 flex items-start gap-3">
                    <span className="text-[11px] font-mono font-bold text-orange-400 mt-0.5 shrink-0">03</span>
                    <div>
                      <p className="text-xs font-semibold text-white">Accès automatique</p>
                      <p className="text-[11px] text-white/50 mt-0.5 leading-relaxed">
                        Cette page détecte la confirmation et vous redirige sans action supplémentaire.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <p className="hidden md:block text-[11px] text-white/40 leading-relaxed">
                Protection anti-usurpation StudyCloud · Lien valable pour une durée limitée.
              </p>
            </aside>

            {/* Colonne droite (Statut et actions email) */}
            <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
              {/* En-tête avec vrai logo Email / Gmail */}
              <div className="flex items-start gap-3.5 pb-4 mb-5 border-b border-white/10">
                <div className="w-11 h-11 rounded-[4px] bg-white border border-white/20 flex items-center justify-center shrink-0">
                  <GmailBrandLogo size={26} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    {isLogin ? 'Autorisation de connexion requise' : 'Vérifiez votre boîte email'}
                  </h2>
                  <p className="text-xs sm:text-sm text-white/55 mt-1 leading-relaxed">
                    {isLogin
                      ? "Un lien d'autorisation à usage unique a été envoyé à votre adresse :"
                      : 'Un lien de confirmation sécurisé a été envoyé à votre adresse :'}
                  </p>
                </div>
              </div>

              {/* Adresse email ciblée */}
              <div className="rounded-[4px] px-4 py-3 mb-5 bg-white/[0.08] border border-white/22 flex items-center justify-between gap-3">
                <span className="text-sm sm:text-base font-mono font-bold text-orange-400 break-all select-all">
                  {email}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-[3px] bg-white/[0.08] border border-white/18 text-white/75 shrink-0">
                  En attente
                </span>
              </div>

              {/* Bannières Message / Erreur */}
              {message && (
                <div className="mb-4 p-3.5 rounded-[4px] bg-emerald-500/15 border border-emerald-400/45 text-emerald-100 text-xs sm:text-sm font-medium flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300 mt-0.5" />
                  <span>{message}</span>
                </div>
              )}

              {error && (
                <div className="mb-4 p-3.5 rounded-[4px] bg-red-500/15 border border-red-400/45 text-red-100 text-xs sm:text-sm font-medium flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-300 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Aide lorsque le délai de 70s est écoulé */}
              {!isBlocked && secondsLeft === 0 && (
                <div className="mb-4 p-3.5 rounded-[4px] bg-white/[0.08] border border-white/20 text-white/85 space-y-1">
                  <p className="font-semibold text-xs sm:text-sm text-white">
                    Vous n’avez pas encore reçu l’email ?
                  </p>
                  <p className="text-xs text-white/65 leading-relaxed">
                    Vérifiez votre dossier Spams / Courriers indésirables ou cliquez ci-dessous pour envoyer un nouveau lien.
                  </p>
                </div>
              )}

              {/* Blocage temporaire ou compteur de renvois */}
              {isBlocked ? (
                <div className="mb-5 p-4 rounded-[4px] bg-amber-500/12 border border-amber-400/45 text-amber-100 space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>
                      Limite de 5 renvois atteinte (Palier {blockStage} : {blockStage === 2 ? '3 heures' : blockStage === 3 ? '24 heures' : '1 heure'})
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-amber-100/85">
                    Vous avez demandé 5 renvois sans confirmation. Par mesure de sécurité anti-spam, le renvoi est suspendu pendant {blockStage === 2 ? '3 heures' : blockStage === 3 ? '24 heures' : '1 heure'}.
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-amber-400/25 text-xs">
                    <span className="font-semibold text-amber-200">Temps d’attente restant :</span>
                    <span className="font-mono font-bold text-white bg-amber-500/25 px-2.5 py-1 rounded-[3px] border border-amber-400/45 tabular-nums">
                      {formatBlockedTime()}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mb-5 p-3.5 rounded-[4px] bg-white/[0.08] border border-white/20 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-white/60">Renvois effectués :</span>
                      <span
                        className={`font-mono font-bold text-xs px-2 py-0.5 rounded-[3px] border ${
                          resendCount >= 4
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-white/[0.06] text-white border-white/10'
                        }`}
                      >
                        {resendCount} / 5
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-white/50">
                      {resendCount >= 5 ? (
                        <span className="text-amber-400 font-semibold">Quota atteint</span>
                      ) : (
                        <span>
                          {Math.max(0, 5 - resendCount)} disponible{Math.max(0, 5 - resendCount) > 1 ? 's' : ''}
                        </span>
                      )}
                    </span>
                  </div>

                  {/* Barre segmentée carrée (5 paliers) */}
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((step) => {
                      const isFilled = step <= resendCount;
                      return (
                        <div
                          key={step}
                          className={`h-1.5 rounded-[2px] transition-colors ${
                            isFilled
                              ? isLogin
                                ? 'bg-blue-500'
                                : 'bg-orange-500'
                              : 'bg-white/12'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Bouton direct de vérification (essentiel sur iPhone PWA au retour de l'app Mail) */}
              {!isAutoDetected && (
                <button
                  type="button"
                  onClick={() => runVerificationCheck(true)}
                  disabled={isManualChecking}
                  className="w-full h-11 px-5 mb-2.5 rounded-[4px] font-bold text-sm flex items-center justify-center gap-2 bg-[#1a73e8] hover:bg-[#1557b0] text-white border border-white/20 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isManualChecking ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Vérification en cours...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>J’ai confirmé mon email — Continuer</span>
                    </>
                  )}
                </button>
              )}

              {/* Bouton principal de renvoi */}
              <button
                type="button"
                onClick={handleResend}
                disabled={secondsLeft > 0 || isBlocked || isLoading || isAutoDetected}
                className={`w-full h-11 px-5 rounded-[4px] font-bold text-sm flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                  secondsLeft > 0 || isBlocked || isLoading || isAutoDetected
                    ? 'bg-white/[0.06] text-white/45 cursor-not-allowed border-white/15'
                    : isLogin
                      ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white border-blue-400/35'
                      : 'bg-[#EA580C] hover:bg-[#D94E07] text-white border-orange-400/35'
                }`}
              >
                {isAutoDetected ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>Validation confirmée · Redirection...</span>
                  </>
                ) : isLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Envoi du lien en cours...</span>
                  </>
                ) : isBlocked ? (
                  <>
                    <Clock className="w-4 h-4 text-amber-400" />
                    <span>Bloqué pendant {formatBlockedTime()}</span>
                  </>
                ) : secondsLeft > 0 ? (
                  <>
                    <Clock className="w-4 h-4 text-orange-400" />
                    <span className="tabular-nums">Lien actif · Renvoyer dans {formatSeconds(secondsLeft)}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    <span>Renvoyer l’email de confirmation</span>
                  </>
                )}
              </button>

              {/* Retour / modifier l'email */}
              <div className="mt-5 pt-4 border-t border-white/10 flex justify-between items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={onBackToLogin}
                  className="text-xs font-semibold text-white/65 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Modifier l’email ou retourner à la connexion</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
