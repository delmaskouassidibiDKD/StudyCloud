import React, { useState, useEffect } from 'react';
import { ArrowLeft, AlertTriangle, CheckCircle2, ShieldAlert, RefreshCw, Eye, EyeOff, Check } from 'lucide-react';
import { StudyCloudAPI } from '../../services/api';
import { DnaLogo } from '../DnaLogo';
import { validatePasswordRules } from './AuthPage';
import { GmailBrandLogo, AUTH_CANVAS_STYLE, useAuthViewportLock } from './AuthBrandIcons';

interface ForgotPasswordFlowProps {
  initialEmail?: string;
  onCancel: () => void;
  onCodeSent: (targetEmail: string) => void;
  onPasswordResetSuccess: () => void;
}

type Step = 'email' | 'questions' | 'target-email' | 'reset-code';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  return EMAIL_REGEX.test(email.trim());
}

export function ForgotPasswordFlow({
  initialEmail = '',
  onCancel,
  onCodeSent,
  onPasswordResetSuccess,
}: ForgotPasswordFlowProps) {
  useAuthViewportLock();
  const [step, setStep] = useState<Step>('email');
  const [accountEmail, setAccountEmail] = useState(initialEmail);
  const [accountEmailTouched, setAccountEmailTouched] = useState(false);
  const [targetEmail, setTargetEmail] = useState(initialEmail);
  const [targetEmailTouched, setTargetEmailTouched] = useState(false);
  const [question1, setQuestion1] = useState('Quelle est votre ville de naissance ?');
  const [question2, setQuestion2] = useState('Quel est le prénom de votre mère ?');
  const [answer1, setAnswer1] = useState('');
  const [answer2, setAnswer2] = useState('');
  const [resetSessionToken, setResetSessionToken] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockedUntil, setBlockedUntil] = useState<string | null>(null);
  const [attemptsToday, setAttemptsToday] = useState(0);

  // Vérifier si un blocage est enregistré localement pour cet email
  useEffect(() => {
    if (!accountEmail) return;
    const blockKey = `sc_pw_reset_blocked_${accountEmail.toLowerCase().trim()}`;
    const savedBlockedUntil = localStorage.getItem(blockKey);
    if (savedBlockedUntil) {
      const blockedTime = new Date(savedBlockedUntil).getTime();
      if (blockedTime > Date.now()) {
        setBlockedUntil(savedBlockedUntil);
      } else {
        localStorage.removeItem(blockKey);
        setBlockedUntil(null);
      }
    }
  }, [accountEmail]);

  // Décompteur de temps pour le blocage de 24h
  const formatBlockedTime = () => {
    if (!blockedUntil) return '';
    const remainingMs = Math.max(0, new Date(blockedUntil).getTime() - Date.now());
    const hours = Math.floor(remainingMs / (3600 * 1000));
    const minutes = Math.ceil((remainingMs % (3600 * 1000)) / 60000);
    if (hours > 0) return `${hours}h ${minutes}min`;
    return `${minutes} minute(s)`;
  };

  const isBlocked = !!blockedUntil && new Date(blockedUntil).getTime() > Date.now();

  // Étape 1 : Valider l'email et récupérer les questions de sécurité
  const handleStartRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountEmail.trim()) {
      setError('Veuillez renseigner votre adresse email.');
      return;
    }
    if (!isValidEmail(accountEmail)) {
      setError("Le format de votre adresse email est invalide (ex: exemple@gmail.com).");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res: any = await StudyCloudAPI.initForgotPassword(accountEmail.trim());
      if (res.success) {
        setQuestion1(res.question1 || 'Quelle est votre ville de naissance ?');
        setQuestion2(res.question2 || 'Quel est le prénom de votre mère ?');
        setTargetEmail(res.email || accountEmail.trim());
        setAttemptsToday(res.attemptsToday || 0);
        setStep('questions');
      } else {
        if (res.isBlocked && res.blockedUntil) {
          setBlockedUntil(res.blockedUntil);
          localStorage.setItem(`sc_pw_reset_blocked_${accountEmail.toLowerCase().trim()}`, res.blockedUntil);
        }
        setError(res.error || 'Impossible de lancer la réinitialisation.');
      }
    } catch (err: any) {
      setError(err.message || 'Erreur de connexion au serveur.');
    } finally {
      setIsLoading(false);
    }
  };

  // Étape 2 : Vérifier les réponses aux questions de sécurité
  const handleVerifyAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!answer1.trim()) {
      setError('Veuillez répondre à la question de sécurité.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res: any = await StudyCloudAPI.verifySecurityAnswers({
        email: accountEmail.trim(),
        answer1: answer1.trim(),
        answer2: answer2.trim(),
      });

      if (res.success && res.verified) {
        setResetSessionToken(res.resetSessionToken);
        setStep('target-email');
      } else {
        setError(res.error || 'Réponse(s) de sécurité incorrecte(s).');
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la validation.');
    } finally {
      setIsLoading(false);
    }
  };

  // Étape 3 : Envoyer le code à l'adresse email du compte
  const handleSendCode = async () => {
    const finalEmail = accountEmail.trim();
    if (!finalEmail) {
      setError("Adresse email du compte manquante.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res: any = await StudyCloudAPI.sendPasswordResetCode({
        email: finalEmail,
        targetEmail: finalEmail,
        resetSessionToken,
      });

      if (res.success) {
        onCodeSent(finalEmail);
      } else {
        if (res.isBlocked && res.blockedUntil) {
          setBlockedUntil(res.blockedUntil);
          localStorage.setItem(`sc_pw_reset_blocked_${accountEmail.toLowerCase().trim()}`, res.blockedUntil);
        }
        setError(res.error || "Échec lors de l'envoi du code.");
      }
    } catch (err: any) {
      setError(err.message || "Erreur lors de l'envoi.");
    } finally {
      setIsLoading(false);
    }
  };

  // Étape 4 (optionnelle) : Saisir le code et changer le mot de passe
  const handleFinalReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetCode.trim() || !newPassword.trim()) {
      setError('Code et nouveau mot de passe requis.');
      return;
    }
    const pwdRules = validatePasswordRules(newPassword);
    if (!pwdRules.isValid) {
      setError(pwdRules.message || 'Le mot de passe doit comporter au moins 6 caractères et contenir des lettres, des chiffres et des caractères spéciaux (ex: @, #, $, !, etc.).');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res: any = await StudyCloudAPI.resetPassword({
        email: accountEmail.trim(),
        code: resetCode.trim(),
        newPassword,
      });

      if (res.success) {
        onPasswordResetSuccess();
      } else {
        setError(res.error || 'Code invalide ou expiré.');
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la réinitialisation.');
    } finally {
      setIsLoading(false);
    }
  };

  const stepOrder: { id: Step; num: string; title: string; desc: string }[] = [
    { id: 'email', num: '01', title: 'Adresse du compte', desc: 'Identification de votre espace' },
    { id: 'questions', num: '02', title: 'Questions de sécurité', desc: 'Vérification de votre identité' },
    { id: 'target-email', num: '03', title: 'Envoi du code', desc: 'Réception par email sécurisé' },
    { id: 'reset-code', num: '04', title: 'Nouveau mot de passe', desc: 'Mise à jour de vos accès' },
  ];
  const currentStepIdx = stepOrder.findIndex((s) => s.id === step);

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
        <div className="relative z-10 w-full max-w-5xl bg-[#12163b]/65 backdrop-blur-md border border-white/15 rounded-[4px] overflow-hidden shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-12">
            {/* Colonne gauche : Étapes de récupération */}
            <aside className="md:col-span-4 bg-[#0e1233]/70 border-b md:border-b-0 md:border-r border-white/12 p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-center justify-between gap-3 pb-5 mb-5 border-b border-white/10 notranslate select-none">
                  <div className="flex items-center gap-2.5">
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
                  <span className="md:hidden text-[11px] font-mono font-bold text-orange-400">
                    {currentStepIdx + 1}/4
                  </span>
                </div>

                <div className="hidden md:block divide-y divide-white/10 border-t border-b border-white/10">
                  {stepOrder.map((item, idx) => {
                    const isDone = idx < currentStepIdx;
                    const isCurrent = idx === currentStepIdx;
                    return (
                      <div
                        key={item.id}
                        className={`py-3 flex items-start gap-3 ${!isDone && !isCurrent ? 'opacity-45' : ''}`}
                      >
                        <span
                          className={`w-6 h-6 rounded-[3px] text-[11px] font-mono font-bold flex items-center justify-center shrink-0 border ${
                            isDone
                              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-400'
                              : isCurrent
                                ? 'bg-[#EA580C] border-orange-400/50 text-white'
                                : 'bg-white/[0.08] border-white/25 text-white/70'
                          }`}
                        >
                          {isDone ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : item.num}
                        </span>
                        <div className="min-w-0">
                          <p className={`text-xs font-bold ${isCurrent ? 'text-white' : 'text-white/80'}`}>
                            {item.title}
                          </p>
                          <p className="text-[11px] text-white/45 mt-0.5 leading-relaxed">{item.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="hidden md:block text-[11px] text-white/40 leading-relaxed">
                Récupération sécurisée par vérification d’identité et code temporaire.
              </p>
            </aside>

            {/* Colonne droite : Formulaires */}
            <div className="md:col-span-8 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
              {/* Blocage Quota 24h Banner */}
              {isBlocked && (
                <div className="mb-5 p-4 rounded-[4px] bg-amber-500/10 border border-amber-500/35 text-amber-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-xs text-amber-300">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Quota de réclamations atteint (4/4 par jour)</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-200/80">
                    Par mesure de protection de votre compte, vous devez attendre 24 heures avant de formuler une nouvelle demande de réinitialisation.
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-amber-500/20 text-xs">
                    <span className="font-semibold text-amber-300">Temps d’attente restant :</span>
                    <span className="font-mono font-bold text-white bg-amber-500/20 px-2.5 py-0.5 rounded-[3px] border border-amber-500/35">
                      {formatBlockedTime()}
                    </span>
                  </div>
                </div>
              )}

              {/* ── STEP 1 : EMAIL DE RÉCUPÉRATION ── */}
              {step === 'email' && (
                <div>
                  <div className="pb-4 mb-6 border-b border-white/10">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                      Étape 1 sur 4 · Récupération
                    </p>
                    <h2 className="text-2xl font-bold text-white tracking-tight">Mot de passe oublié</h2>
                    <p className="text-xs sm:text-sm text-white/55 mt-1 leading-relaxed">
                      Indiquez l’adresse email de votre compte pour accéder à vos questions de sécurité.
                    </p>
                  </div>

                  <form onSubmit={handleStartRecovery} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-white/80 block">
                          Adresse email du compte <span className="text-orange-400">*</span>
                        </label>
                        {accountEmail.trim().length > 0 && isValidEmail(accountEmail) && (
                          <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Format valide
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type="email"
                          value={accountEmail}
                          onChange={(e) => setAccountEmail(e.target.value)}
                          onBlur={() => setAccountEmailTouched(true)}
                          placeholder="exemple@gmail.com"
                          required
                          disabled={isBlocked || isLoading}
                          className={`w-full h-11 pl-3.5 pr-10 rounded-[4px] text-sm font-medium text-white placeholder-white/50 outline-none transition-colors bg-white/[0.10] ${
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
                        <p className="text-[11px] text-red-400 font-medium mt-1">
                          Format invalide (ex : nom@gmail.com)
                        </p>
                      )}
                    </div>

                    {error && (
                      <div className="p-3 rounded-[4px] flex items-start gap-2 bg-red-500/12 border border-red-500/35 text-red-200 text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                        <span>{error}</span>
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
                          <span>Vérification...</span>
                        </>
                      ) : (
                        <span>Vérifier mes questions secrètes</span>
                      )}
                    </button>
                  </form>

                  <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between gap-3 text-xs">
                    <button
                      type="button"
                      onClick={onCancel}
                      className="text-white/65 hover:text-white inline-flex items-center gap-1.5 font-semibold transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Retour à la connexion</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStep('reset-code')}
                      className="text-orange-400 hover:text-orange-300 font-semibold transition-colors cursor-pointer"
                    >
                      J’ai déjà un code
                    </button>
                  </div>
                </div>
              )}

              {/* ── STEP 2 : QUESTIONS DE SÉCURITÉ ── */}
              {step === 'questions' && (
                <div>
                  <div className="pb-4 mb-6 border-b border-white/10">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                      Étape 2 sur 4 · Identité
                    </p>
                    <h2 className="text-2xl font-bold text-white tracking-tight">Vérification de sécurité</h2>
                    <p className="text-xs sm:text-sm text-white/55 mt-1 leading-relaxed">
                      Répondez à vos questions secrètes pour confirmer que vous êtes bien le propriétaire du compte.
                    </p>
                  </div>

                  <form onSubmit={handleVerifyAnswers} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Question 1 */}
                      <div className="p-4 rounded-[4px] bg-white/[0.07] border border-white/20 flex flex-col justify-between gap-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <label className="text-xs font-semibold text-white/90 leading-snug">
                            <span className="text-orange-400 font-bold">Q1 · </span>
                            {question1}
                          </label>
                          <span className={`text-[10px] font-mono font-semibold shrink-0 tabular-nums ${answer1.length >= 30 ? 'text-amber-300' : 'text-white/55'}`}>
                            {answer1.length}/30
                          </span>
                        </div>
                        <input
                          type="text"
                          value={answer1}
                          onChange={(e) => setAnswer1(e.target.value.slice(0, 30))}
                          maxLength={30}
                          placeholder="Votre réponse secrète (max 30 car.) *"
                          required
                          autoFocus
                          className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                        />
                      </div>

                      {/* Question 2 */}
                      {question2 && (
                        <div className="p-4 rounded-[4px] bg-white/[0.07] border border-white/20 flex flex-col justify-between gap-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <label className="text-xs font-semibold text-white/90 leading-snug">
                              <span className="text-orange-400 font-bold">Q2 · </span>
                              {question2}
                            </label>
                            <span className={`text-[10px] font-mono font-semibold shrink-0 tabular-nums ${answer2.length >= 30 ? 'text-amber-300' : 'text-white/55'}`}>
                              {answer2.length}/30
                            </span>
                          </div>
                          <input
                            type="text"
                            value={answer2}
                            onChange={(e) => setAnswer2(e.target.value.slice(0, 30))}
                            maxLength={30}
                            placeholder="Votre réponse secrète (max 30 car.) *"
                            className="w-full h-10 px-3 rounded-[4px] text-xs font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                          />
                        </div>
                      )}
                    </div>

                    {error && (
                      <div className="p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-400/45 text-red-100 text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setStep('email')}
                        className="h-11 px-4 rounded-[4px] font-semibold text-xs text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Changer d’email</span>
                      </button>

                      <button
                        type="submit"
                        disabled={isLoading}
                        className="flex-1 sm:flex-none h-11 px-6 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isLoading ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Validation...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Valider mes réponses</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* ── STEP 3 : CONFIRMATION ET ENVOI DU CODE SUR L'EMAIL DU COMPTE ── */}
              {step === 'target-email' && (
                <div>
                  <div className="pb-4 mb-6 border-b border-white/12">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-400 mb-1">
                      Étape 3 sur 4 · Identité confirmée
                    </p>
                    <h2 className="text-2xl font-bold text-white tracking-tight">Envoi du code de réinitialisation</h2>
                    <p className="text-xs sm:text-sm text-white/65 mt-1 leading-relaxed">
                      Vos réponses sont validées. Le code à 6 chiffres sera envoyé à l’adresse associée à votre compte.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-white/90 block">
                          Email de votre compte
                        </label>
                        <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Compte vérifié
                        </span>
                      </div>
                      <div className="h-11 px-3.5 rounded-[4px] bg-white/[0.08] border border-emerald-400/50 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                            <GmailBrandLogo size={15} />
                          </span>
                          <span className="text-sm font-mono font-semibold text-white truncate select-none">
                            {accountEmail}
                          </span>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs px-3.5 py-2.5 rounded-[4px] bg-white/[0.07] border border-white/18">
                      <span className="text-white/65">Réclamations effectuées aujourd’hui :</span>
                      <span className="font-mono font-bold text-orange-400">{attemptsToday} / 4</span>
                    </div>

                    {error && (
                      <div className="p-3 rounded-[4px] flex items-start gap-2 bg-red-500/15 border border-red-400/45 text-red-100 text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/12">
                      <button
                        type="button"
                        onClick={onCancel}
                        disabled={isLoading}
                        className="h-11 px-4 rounded-[4px] font-semibold text-sm text-white/85 bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors text-center cursor-pointer disabled:opacity-50"
                      >
                        Annuler
                      </button>

                      <button
                        type="button"
                        onClick={handleSendCode}
                        disabled={isLoading || isBlocked}
                        className="h-11 px-4 rounded-[4px] font-bold text-sm text-white bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isLoading ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Envoi...</span>
                          </>
                        ) : (
                          <span>Envoyer le code</span>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── STEP 4 : SAISIE DU CODE ET NOUVEAU MOT DE PASSE ── */}
              {step === 'reset-code' && (
                <div>
                  <div className="pb-4 mb-6 border-b border-white/12">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-400 mb-1">
                      Étape 4 sur 4 · Finalisation
                    </p>
                    <h2 className="text-2xl font-bold text-white tracking-tight">Nouveau mot de passe</h2>
                    <p className="text-xs sm:text-sm text-white/65 mt-1 leading-relaxed">
                      Saisissez le code à 6 chiffres reçu par email et choisissez votre nouveau mot de passe.
                    </p>
                  </div>

                  <form onSubmit={handleFinalReset} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-white/90 block">
                          Adresse email du compte
                        </label>
                        <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Compte certifié
                        </span>
                      </div>
                      <div className="h-11 px-3.5 rounded-[4px] bg-white/[0.08] border border-emerald-400/50 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-[3px] bg-white flex items-center justify-center shrink-0">
                            <GmailBrandLogo size={15} />
                          </span>
                          <span className="text-sm font-mono font-semibold text-white truncate select-none">
                            {accountEmail}
                          </span>
                        </div>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-semibold text-white/90 mb-1.5 block">
                          Code à 6 chiffres <span className="text-orange-400">*</span>
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="482910"
                          required
                          autoFocus
                          className="w-full h-11 px-3.5 rounded-[4px] text-center text-base font-mono font-bold tracking-[0.28em] text-orange-300 placeholder-white/40 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-white/90 mb-1.5 block">
                          Nouveau mot de passe <span className="text-orange-400">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            required
                            className="w-full h-11 pl-3.5 pr-10 rounded-[4px] text-sm font-medium text-white placeholder-white/50 bg-white/[0.10] border border-white/25 hover:border-white/40 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/40 outline-none transition-colors"
                            autoComplete="off"
                            data-lpignore="true"
                            data-1p-ignore="true"
                            data-form-type="other"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Exigences mot de passe pleine largeur (aligné, sans trou vide) */}
                    <div className="px-3.5 py-2.5 rounded-[4px] bg-white/[0.07] border border-white/18 space-y-1.5">
                      <p className="text-[11px] font-semibold text-white/75">Le mot de passe doit comporter :</p>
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
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={onCancel}
                        className="h-11 px-4 rounded-[4px] font-semibold text-xs text-white/85 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/22 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Annuler</span>
                      </button>

                      <button
                        type="submit"
                        disabled={isLoading}
                        className="flex-1 sm:flex-none h-11 px-6 rounded-[4px] font-bold text-white text-sm flex items-center justify-center gap-2 bg-[#EA580C] hover:bg-[#D94E07] border border-orange-400/35 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isLoading ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Mise à jour...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Enregistrer mon mot de passe</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
