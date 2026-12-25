import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { StudyCloudAPI } from '../../services/api';
import { DnaLogo } from '../DnaLogo';
import {
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { validatePasswordRules } from './AuthPage';
import { GoogleBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock } from './AuthBrandIcons';

export function GoogleSecuritySetupPage() {
  useAuthViewportLock();
  const { user, token, updateProfile, logout } = useAuth();

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Questions de sécurité personnelles
  const [securityQuestion1, setSecurityQuestion1] = useState(
    user?.security_question_1 || 'Quelle est votre ville de naissance ?'
  );
  const [securityAnswer1, setSecurityAnswer1] = useState('');

  const [securityQuestion2, setSecurityQuestion2] = useState(
    user?.security_question_2 || 'Quel est le prénom de votre mère ?'
  );
  const [securityAnswer2, setSecurityAnswer2] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ─── Décompteur strict par étape (5 minutes, ne repart jamais à zéro, fonctionne en arrière-plan) ───
  const STEP_DURATION_MS = 5 * 60 * 1000;
  const GLOBAL_DURATION_MS = 30 * 60 * 1000;
  const stepDeadlineKey = `sc_step_deadline_${user?.id || 'default'}_security`;
  const globalDeadlineKey = `sc_global_deadline_${user?.id || 'default'}`;
  const isExpiringRef = useRef(false);

  const getEffectiveDeadlineMs = useCallback(() => {
    const now = Date.now();
    let globalDl = Number(localStorage.getItem(globalDeadlineKey) || 0);
    if (!globalDl) {
      globalDl = now + GLOBAL_DURATION_MS;
      localStorage.setItem(globalDeadlineKey, String(globalDl));
    }

    let stepDl = Number(localStorage.getItem(stepDeadlineKey) || 0);
    if (!stepDl) {
      stepDl = Math.min(globalDl, now + STEP_DURATION_MS);
      localStorage.setItem(stepDeadlineKey, String(stepDl));
    }
    return Math.min(globalDl, stepDl);
  }, [globalDeadlineKey, stepDeadlineKey]);

  const calculateRemainingSeconds = useCallback(() => {
    const deadlineMs = getEffectiveDeadlineMs();
    const diffSec = Math.ceil((deadlineMs - Date.now()) / 1000);
    return Math.max(0, diffSec);
  }, [getEffectiveDeadlineMs]);

  const [timeLeft, setTimeLeft] = useState<number>(calculateRemainingSeconds);

  const handleSessionExpired = useCallback(async () => {
    if (isExpiringRef.current) return;
    isExpiringRef.current = true;
    try {
      await StudyCloudAPI.cancelUnfinalizedAccount(
        { userId: user?.id, email: user?.email },
        token || undefined
      );
    } catch {}
    localStorage.removeItem(stepDeadlineKey);
    localStorage.removeItem(globalDeadlineKey);
    localStorage.setItem('sc_auth_redirect_mode', 'register');
    localStorage.setItem(
      'sc_auth_redirect_notice',
      "Le temps imparti pour cette étape de l'inscription est écoulé. Vos informations et votre adresse e-mail ont été automatiquement supprimées de la base de données. Veuillez recommencer l'inscription depuis l'accueil."
    );
    window.dispatchEvent(new Event('studycloud_auth_redirect'));
    logout();
  }, [user?.id, user?.email, token, stepDeadlineKey, globalDeadlineKey, logout]);

  // Décompteur ininterrompu : continue de s'écouler en arrière-plan même si l'utilisateur quitte l'application
  useEffect(() => {
    const syncContinuousTimer = () => {
      const remaining = calculateRemainingSeconds();
      setTimeLeft(remaining);
      if (remaining <= 0) {
        handleSessionExpired();
      }
    };

    syncContinuousTimer();
    const timer = setInterval(syncContinuousTimer, 500);
    const handleWakeUp = () => syncContinuousTimer();

    document.addEventListener('visibilitychange', handleWakeUp);
    window.addEventListener('focus', handleWakeUp);
    window.addEventListener('pageshow', handleWakeUp);
    window.addEventListener('storage', handleWakeUp);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWakeUp);
      window.removeEventListener('focus', handleWakeUp);
      window.removeEventListener('pageshow', handleWakeUp);
      window.removeEventListener('storage', handleWakeUp);
    };
  }, [calculateRemainingSeconds, handleSessionExpired]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('Session invalide. Veuillez vous reconnecter.');
      return;
    }

    const pwdRules = validatePasswordRules(password);
    if (!pwdRules.isValid) {
      setError(
        pwdRules.message ||
          'Le mot de passe doit comporter au moins 6 caractères et contenir des lettres, des chiffres et des caractères spéciaux (ex: @, #, $, !, etc.).'
      );
      return;
    }

    if (!securityAnswer1.trim()) {
      setError('Veuillez renseigner la réponse à la première question de sécurité.');
      return;
    }

    if (securityAnswer1.trim().length > 30) {
      setError('La première réponse secrète ne doit pas dépasser 30 caractères.');
      return;
    }

    if (!securityAnswer2.trim()) {
      setError('Veuillez renseigner la réponse à la deuxième question de sécurité.');
      return;
    }

    if (securityAnswer2.trim().length > 30) {
      setError('La deuxième réponse secrète ne doit pas dépasser 30 caractères.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await StudyCloudAPI.setupSecurity(token, {
        password,
        securityQuestion1,
        securityAnswer1: securityAnswer1.trim().slice(0, 30),
        securityQuestion2,
        securityAnswer2: securityAnswer2.trim().slice(0, 30),
      });

      if (res.success && res.user) {
        localStorage.removeItem(stepDeadlineKey);
        updateProfile(res.user);
      } else {
        setError(res.message || 'Une erreur est survenue lors de la configuration.');
      }
    } catch (err: any) {
      if (err?.accountDeleted || err?.status === 410 || err.message?.includes('expir') || err.message?.includes('410') || err.message?.includes('écoulé')) {
        handleSessionExpired();
        return;
      }
      setError(err.message || 'Erreur réseau. Veuillez réessayer.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[99997] overflow-y-auto overflow-x-hidden overscroll-contain text-white select-none"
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
        <div className="relative z-10 w-full max-w-6xl bg-[#12163b]/68 backdrop-blur-md border border-white/20 rounded-[4px] overflow-hidden shadow-2xl">
          {/* Compte à rebours toujours EN HAUT — grand, encadré et en rouge (mobile & ordinateur) */}
          <div
            className="w-full px-4 sm:px-6 py-3 bg-red-600/20 border-b-2 border-red-500 flex flex-wrap items-center justify-between gap-3"
            title="Temps restant pour finaliser cette étape"
          >
            <div className="flex items-center gap-2.5 text-red-100 min-w-0">
              <div className="w-8 h-8 rounded-[4px] bg-red-600 border border-red-300/70 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-red-200 leading-none">
                  Compte à rebours — Étape 1
                </p>
                <p className="text-xs sm:text-sm font-bold text-white mt-0.5 leading-tight">
                  Temps restant pour sécuriser votre compte
                </p>
              </div>
            </div>
            <div className="px-4 py-1.5 rounded-[4px] bg-red-600 border-2 border-red-300 shadow-[0_0_16px_rgba(239,68,68,0.45)] flex items-center justify-center shrink-0">
              <span className="font-mono font-black text-xl sm:text-2xl tracking-wider text-white tabular-nums leading-none">
                {formatTime(timeLeft)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche (Navigation & sécurité du compte Google) */}
            <aside className="md:col-span-4 bg-white/[0.04] border-b md:border-b-0 md:border-r border-white/15 p-5 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                {/* Identité StudyCloud */}
                <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-white/12 notranslate">
                  <div className="flex items-center gap-2.5">
                    <DnaLogo className="w-9 h-9 shrink-0" glow={false} />
                    <div className="flex flex-col leading-tight">
                      <span className="font-black text-lg tracking-tight leading-none">
                        <span className="text-orange-500">Study</span>
                        <span className="text-blue-400">Cloud</span>
                      </span>
                      <span className="text-[8.5px] text-white/55 font-bold uppercase tracking-[0.16em] mt-1">
                        DKD TECHNOLOGIES
                      </span>
                    </div>
                  </div>
                </div>

                {/* Compte Google connecté */}
                {user?.email && (
                  <div className="p-3 rounded-[4px] bg-white/[0.08] border border-white/20 mb-4">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                        <GoogleBrandLogo size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-white/60">
                          Compte Google lié
                        </p>
                        <p className="text-xs font-semibold text-white truncate">{user.email}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Parcours structuré */}
                <div className="hidden md:block space-y-0 divide-y divide-white/12 border-t border-b border-white/12">
                  <div className="py-3.5 flex items-start gap-3">
                    <span className="w-6 h-6 rounded-[3px] bg-[#EA580C] text-white text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                      01
                    </span>
                    <div>
                      <p className="text-xs font-bold text-white">Sécurité du compte</p>
                      <p className="text-[11px] text-white/60 mt-0.5 leading-relaxed">
                        Mot de passe personnel et questions de récupération.
                      </p>
                    </div>
                  </div>
                  <div className="py-3.5 flex items-start gap-3 opacity-65">
                    <span className="w-6 h-6 rounded-[3px] bg-white/[0.08] border border-white/25 text-white/75 text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                      02
                    </span>
                    <div>
                      <p className="text-xs font-semibold text-white/85">Configuration du profil</p>
                      <p className="text-[11px] text-white/55 mt-0.5 leading-relaxed">
                        Statut, coordonnées et finalisation de l’espace.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <p className="hidden md:block text-[11px] text-white/50 leading-relaxed">
                Protection chiffrée StudyCloud · Vos réponses secrètes restent strictement confidentielles.
              </p>
            </aside>

            {/* Colonne droite (Formulaire de sécurité carré) */}
            <div className="md:col-span-8 p-5 sm:p-7 lg:p-8">
              <div className="pb-4 mb-5 border-b border-white/12">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                  Étape 1 — Protection du compte
                </p>
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Sécurisez votre compte Google
                </h1>
                <p className="text-xs sm:text-sm text-white/65 mt-1 leading-relaxed">
                  Définissez votre mot de passe StudyCloud et vos deux questions secrètes pour récupérer votre espace à tout moment.
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-[4px] bg-red-500/15 border border-red-400/50 flex items-start gap-2.5 text-red-100 text-xs sm:text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-300 mt-0.5" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                {/* Section Mot de passe */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-white/90">
                      Nouveau mot de passe <span className="text-orange-400">*</span>
                    </label>
                    <span className="text-[11px] text-white/55">Utilisable pour vous reconnecter par email</span>
                  </div>

                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="Saisissez votre mot de passe"
                      className="w-full h-11 pl-3.5 pr-11 rounded-[4px] text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white transition-colors cursor-pointer"
                      title={showPassword ? 'Masquer' : 'Afficher'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Critères du mot de passe alignés en 4 cases carrées */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <div className={`px-3 py-2 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                      password.length >= 6 ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50' : 'bg-white/[0.07] text-white/75 border-white/20'
                    }`}>
                      <span>{password.length >= 6 ? '✓' : '—'}</span>
                      <span>Min. 6 car.</span>
                    </div>
                    <div className={`px-3 py-2 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                      /[a-zA-Z]/.test(password) ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50' : 'bg-white/[0.07] text-white/75 border-white/20'
                    }`}>
                      <span>{/[a-zA-Z]/.test(password) ? '✓' : '—'}</span>
                      <span>Des lettres</span>
                    </div>
                    <div className={`px-3 py-2 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                      /[0-9]/.test(password) ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50' : 'bg-white/[0.07] text-white/75 border-white/20'
                    }`}>
                      <span>{/[0-9]/.test(password) ? '✓' : '—'}</span>
                      <span>Des chiffres</span>
                    </div>
                    <div className={`px-3 py-2 rounded-[4px] text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors ${
                      /[^a-zA-Z0-9]/.test(password) ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50' : 'bg-white/[0.07] text-white/75 border-white/20'
                    }`}>
                      <span>{/[^a-zA-Z0-9]/.test(password) ? '✓' : '—'}</span>
                      <span>Spécial (@, #, !)</span>
                    </div>
                  </div>
                </div>

                {/* Section Questions secrètes de récupération */}
                <div className="pt-4 border-t border-white/12 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-white uppercase tracking-wider">
                      Questions secrètes de récupération
                    </p>
                    <p className="text-[11px] text-white/60 mt-0.5">
                      Ces deux réponses servent à vérifier votre identité en cas de perte de mot de passe.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Question 1 */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-white/90">
                          Question secrète 1 <span className="text-orange-400">*</span>
                        </label>
                        <span className={`text-[10.5px] font-mono font-semibold tabular-nums ${securityAnswer1.length >= 30 ? 'text-amber-300' : 'text-white/55'}`}>
                          {securityAnswer1.length}/30
                        </span>
                      </div>
                      <select
                        value={securityQuestion1}
                        onChange={(e) => setSecurityQuestion1(e.target.value)}
                        className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                      >
                        <option value="Quelle est votre ville de naissance ?" className="bg-[#162044] text-white">Quelle est votre ville de naissance ?</option>
                        <option value="Quel est le nom de votre premier animal de compagnie ?" className="bg-[#162044] text-white">Quel est le nom de votre premier animal de compagnie ?</option>
                        <option value="Quel est votre plat ivoirien préféré ?" className="bg-[#162044] text-white">Quel est votre plat ivoirien préféré ?</option>
                        <option value="Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?" className="bg-[#162044] text-white">Quel est le prénom de votre meilleur(e) ami(e) d'enfance ?</option>
                      </select>
                      <input
                        type="text"
                        value={securityAnswer1}
                        onChange={(e) => setSecurityAnswer1(e.target.value.slice(0, 30))}
                        maxLength={30}
                        placeholder="Votre réponse secrète 1 (max 30 car.) *"
                        required
                        className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                      />
                    </div>

                    {/* Question 2 */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-white/90">
                          Question secrète 2 <span className="text-orange-400">*</span>
                        </label>
                        <span className={`text-[10.5px] font-mono font-semibold tabular-nums ${securityAnswer2.length >= 30 ? 'text-amber-300' : 'text-white/55'}`}>
                          {securityAnswer2.length}/30
                        </span>
                      </div>
                      <select
                        value={securityQuestion2}
                        onChange={(e) => setSecurityQuestion2(e.target.value)}
                        className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none cursor-pointer transition-colors"
                      >
                        <option value="Quel est le prénom de votre mère ?" className="bg-[#162044] text-white">Quel est le prénom de votre mère ?</option>
                        <option value="Quel était votre surnom à l'école ?" className="bg-[#162044] text-white">Quel était votre surnom à l'école ?</option>
                        <option value="Dans quelle commune avez-vous grandi ?" className="bg-[#162044] text-white">Dans quelle commune avez-vous grandi ?</option>
                        <option value="Quel est le nom de votre école primaire ?" className="bg-[#162044] text-white">Quel est le nom de votre école primaire ?</option>
                      </select>
                      <input
                        type="text"
                        value={securityAnswer2}
                        onChange={(e) => setSecurityAnswer2(e.target.value.slice(0, 30))}
                        maxLength={30}
                        placeholder="Votre réponse secrète 2 (max 30 car.) *"
                        required
                        className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* Bouton Continuer */}
                <div className="pt-4 border-t border-white/12 flex justify-end">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full sm:w-auto h-11 px-7 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Enregistrement...</span>
                      </>
                    ) : (
                      <>
                        <span>Appliquer et continuer</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
