import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  HelpCircle,
  Home,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import {
  getLpClientToken,
  getLpStaffToken,
  lavaPressingApi,
  setLpClientToken,
  setLpStaffToken,
} from '../../services/lavaPressingApi';
import {
  LP_ASSETS,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  buildWhatsAppDirectUrl,
  formatDateFr,
  formatFCFA,
} from './assets';
import { LavaPressingApp } from './LavaPressingApp';
import { printOrderDocument } from './printDocuments';
import { QrCodeDisplay } from './QrCodeDisplay';

interface LavaPressingClientPortalProps {
  slug: string;
  activationToken?: string;
}

const PROGRESS_STEPS = [
  { key: 'received', label: 'Reçu' },
  { key: 'washing', label: 'Lavage' },
  { key: 'drying', label: 'Séchage' },
  { key: 'ironing', label: 'Repassage' },
  { key: 'quality_check', label: 'Qualité' },
  { key: 'ready', label: 'Prêt' },
  { key: 'picked_up', label: 'Retiré' },
];

export const LavaPressingClientPortal: React.FC<LavaPressingClientPortalProps> = ({
  slug,
  activationToken = '',
}) => {
  const [publicData, setPublicData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState('');

  // Mode employé connecté depuis /pressing/:slug
  const [staffLoggedIn, setStaffLoggedIn] = useState(Boolean(getLpStaffToken()));

  // Mode client connecté
  const [clientSession, setClientSession] = useState<any>(null);
  const [clientTab, setClientTab] = useState<'home' | 'orders' | 'payments' | 'qr' | 'notifications' | 'profile'>('home');
  const [orders, setOrders] = useState<any[]>([]);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<any>(null);
  const [paymentsData, setPaymentsData] = useState<{ payments: any[]; invoices: any[] }>({ payments: [], invoices: [] });
  const [notifications, setNotifications] = useState<any[]>([]);

  // Mode non connecté : activation (Lien Type 1) | login | register (Lien Type 2) | staff
  const [authView, setAuthView] = useState<'login' | 'register' | 'activate' | 'staff'>(
    activationToken ? 'activate' : 'login'
  );
  const [activationInfo, setActivationInfo] = useState<any>(null);
  const [activationError, setActivationError] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [loginForm, setLoginForm] = useState({ identifier: '', password: '' });
  const [regForm, setRegForm] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    email: '',
    commune: '',
    password: '',
  });
  const [actPassword, setActPassword] = useState('');
  const [actPasswordConfirm, setActPasswordConfirm] = useState('');
  const [staffForm, setStaffForm] = useState({ identifier: '', password: '' });

  // Profil & Assistance client
  const [profileForm, setProfileForm] = useState({ first_name: '', last_name: '', email: '', address: '', notification_consent: true });
  const [supportForm, setSupportForm] = useState({ subject: '', message: '' });
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const loadPublic = async () => {
    setLoading(true);
    setFatalError('');
    try {
      const pub = await lavaPressingApi.getPublicPressing(slug);
      setPublicData(pub);
      document.title = `${pub.tenant.name} — Espace Client`;

      if (activationToken) {
        try {
          const act = await lavaPressingApi.inspectActivationToken(slug, activationToken);
          setActivationInfo(act);
          setAuthView('activate');
        } catch (err: any) {
          setActivationError(err?.message || 'Ce lien d’activation est invalide ou expiré.');
          setAuthView('activate');
        }
      } else if (getLpClientToken(slug)) {
        await loadClientSpace();
      }
    } catch (err: any) {
      setFatalError(err?.message || 'Ce pressing est introuvable ou temporairement indisponible.');
    } finally {
      setLoading(false);
    }
  };

  const loadClientSpace = async () => {
    try {
      const [me, ordRes, payRes, notRes] = await Promise.all([
        lavaPressingApi.clientGetMe(slug),
        lavaPressingApi.clientListOrders(slug),
        lavaPressingApi.clientGetPayments(slug),
        lavaPressingApi.clientGetNotifications(slug),
      ]);
      setClientSession(me);
      setOrders(ordRes.orders || []);
      setPaymentsData(payRes);
      setNotifications(notRes.notifications || []);
      setProfileForm({
        first_name: me.customer.first_name || '',
        last_name: me.customer.last_name || '',
        email: me.customer.email || '',
        address: me.customer.address || '',
        notification_consent: Number(me.customer.notification_consent ?? 1) === 1,
      });
    } catch {
      setLpClientToken(slug, null);
      setClientSession(null);
    }
  };

  useEffect(() => {
    loadPublic();
  }, [slug, activationToken]);

  if (staffLoggedIn) {
    return (
      <div className="fixed inset-0 z-50">
        <LavaPressingApp
          standaloneStaffMode
          onStaffLogout={() => {
            setLpStaffToken(null);
            setStaffLoggedIn(false);
          }}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 p-6">
        <img src={LP_ASSETS.logoCompact} alt="Lava Pressing" className="w-14 h-14 animate-pulse" />
        <div className="text-sm font-semibold text-slate-600">Chargement de votre espace pressing...</div>
      </div>
    );
  }

  if (fatalError || !publicData?.tenant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 text-center space-y-3 shadow-sm">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Portail introuvable</h1>
          <p className="text-sm text-slate-500">{fatalError}</p>
        </div>
      </div>
    );
  }

  const tenant = clientSession?.tenant || publicData.tenant;
  const primary = tenant.primary_color || '#F97316';
  const secondary = tenant.secondary_color || '#111827';
  const accent = tenant.accent_color || '#FB923C';
  const bgColor = tenant.client_bg_color || '#F8FAFC';

  // ============================================================================
  // VUE NON CONNECTÉE : LIEN TYPE 1 (ACTIVATION) | LIEN TYPE 2 (AUTONOME) | LOGIN
  // ============================================================================
  if (!clientSession) {
    return (
      <div className="min-h-screen flex flex-col" style={{ backgroundColor: bgColor }}>
        {/* Hero public aux couleurs du pressing */}
        <div className="relative overflow-hidden text-white" style={{ backgroundColor: secondary }}>
          <img
            src={tenant.cover_url || LP_ASSETS.loginBg}
            alt={tenant.name}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = LP_ASSETS.loginBg;
            }}
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
          <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src={tenant.logo_url || LP_ASSETS.logoCompact}
                alt={tenant.name}
                className="w-12 h-12 rounded-xl object-contain bg-white/10 p-1.5 backdrop-blur-sm"
              />
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{tenant.name}</h1>
                <p className="text-xs sm:text-sm font-medium" style={{ color: accent }}>
                  {tenant.tagline}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {tenant.phone && (
                <a
                  href={`tel:${tenant.phone}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 hover:bg-white/20"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {tenant.phone}
                </a>
              )}
              {(tenant.whatsapp || tenant.phone) && (
                <a
                  href={buildWhatsAppDirectUrl(
                    tenant.whatsapp || tenant.phone,
                    `Bonjour ${tenant.name}, je souhaite un renseignement.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2 font-semibold text-white"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Carte d'authentification / activation */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {authView !== 'activate' && (
              <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthView('login');
                    setAuthError('');
                  }}
                  className={`py-3.5 transition ${
                    authView === 'login' ? 'bg-white text-slate-900 border-b-2' : 'text-slate-500'
                  }`}
                  style={authView === 'login' ? { borderColor: primary } : undefined}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthView('register');
                    setAuthError('');
                  }}
                  className={`py-3.5 transition ${
                    authView === 'register' ? 'bg-white text-slate-900 border-b-2' : 'text-slate-500'
                  }`}
                  style={authView === 'register' ? { borderColor: primary } : undefined}
                >
                  Créer mon compte
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthView('staff');
                    setAuthError('');
                  }}
                  className={`py-3.5 transition ${
                    authView === 'staff' ? 'bg-white text-slate-900 border-b-2' : 'text-slate-500'
                  }`}
                  style={authView === 'staff' ? { borderColor: primary } : undefined}
                >
                  Accès Équipe
                </button>
              </div>
            )}

            <div className="p-6 space-y-4">
              {authError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}

              {/* LIEN TYPE 1 : Activation assistée -> le client met uniquement son mot de passe ! */}
              {authView === 'activate' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-10 h-10 rounded-xl text-white flex items-center justify-center"
                      style={{ backgroundColor: primary }}
                    >
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">Activer votre espace client</h2>
                      <p className="text-xs text-slate-500">Lien personnel sécurisé à usage unique</p>
                    </div>
                  </div>

                  {activationError ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                        {activationError}
                      </div>
                      <button
                        type="button"
                        onClick={() => setAuthView('login')}
                        className="w-full rounded-xl py-2.5 text-xs font-bold text-white"
                        style={{ backgroundColor: secondary }}
                      >
                        Aller à la connexion
                      </button>
                    </div>
                  ) : activationInfo ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (actPassword.length < 6) {
                          setAuthError('Choisissez au moins 6 caractères.');
                          return;
                        }
                        if (actPassword !== actPasswordConfirm) {
                          setAuthError('Les deux mots de passe ne correspondent pas.');
                          return;
                        }
                        setAuthBusy(true);
                        setAuthError('');
                        try {
                          const res = await lavaPressingApi.completeActivation(slug, activationToken, actPassword);
                          setLpClientToken(slug, res.token);
                          window.history.replaceState({}, '', `/pressing/${slug}`);
                          await loadClientSpace();
                        } catch (err: any) {
                          setAuthError(err?.message || 'Activation impossible.');
                        } finally {
                          setAuthBusy(false);
                        }
                      }}
                      className="space-y-3.5"
                    >
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900">
                        <div className="font-bold">
                          Bienvenue {activationInfo.customer.first_name} {activationInfo.customer.last_name} !
                        </div>
                        <div className="mt-0.5 text-emerald-700">
                          Compte {activationInfo.customer.customer_code} ({activationInfo.customer.phone_masked}) déjà prêt.
                          Définissez simplement votre mot de passe personnel pour accéder au suivi de vos vêtements.
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Choisissez votre mot de passe *
                        </label>
                        <input
                          required
                          type="password"
                          minLength={6}
                          value={actPassword}
                          onChange={(e) => setActPassword(e.target.value)}
                          placeholder="Minimum 6 caractères"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Confirmez votre mot de passe *
                        </label>
                        <input
                          required
                          type="password"
                          minLength={6}
                          value={actPasswordConfirm}
                          onChange={(e) => setActPasswordConfirm(e.target.value)}
                          placeholder="Répétez le mot de passe"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full rounded-xl py-3 text-sm font-bold text-white shadow-sm"
                        style={{ backgroundColor: primary }}
                      >
                        {authBusy ? 'Activation...' : 'Activer et accéder à mon espace'}
                      </button>
                    </form>
                  ) : null}
                </div>
              )}

              {/* CONNEXION CLIENT */}
              {authView === 'login' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setAuthBusy(true);
                    setAuthError('');
                    try {
                      const res = await lavaPressingApi.loginClient(slug, loginForm.identifier, loginForm.password);
                      setLpClientToken(slug, res.token);
                      await loadClientSpace();
                    } catch (err: any) {
                      setAuthError(err?.message || 'Identifiants incorrects.');
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Connexion espace client</h2>
                    <p className="text-xs text-slate-500">Suivez vos vêtements en temps réel, vos factures et votre QR Code.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Téléphone, e-mail ou code client
                    </label>
                    <input
                      required
                      type="text"
                      value={loginForm.identifier}
                      onChange={(e) => setLoginForm({ ...loginForm, identifier: e.target.value })}
                      placeholder="Ex : 07 01 02 03 04"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Mot de passe</label>
                    <input
                      required
                      type="password"
                      value={loginForm.password}
                      onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full rounded-xl py-3 text-sm font-bold text-white shadow-sm"
                    style={{ backgroundColor: primary }}
                  >
                    {authBusy ? 'Connexion...' : 'Me connecter'}
                  </button>
                </form>
              )}

              {/* LIEN TYPE 2 : INSCRIPTION AUTONOME CLIENT */}
              {authView === 'register' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setAuthBusy(true);
                    setAuthError('');
                    try {
                      const res = await lavaPressingApi.registerClientAutonomous(slug, regForm);
                      setLpClientToken(slug, res.token);
                      await loadClientSpace();
                    } catch (err: any) {
                      setAuthError(err?.message || 'Inscription impossible.');
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  className="space-y-3.5"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <UserPlus className="w-5 h-5" style={{ color: primary }} />
                      Créer mon compte client
                    </h2>
                    <p className="text-xs text-slate-500">
                      Inscription directe chez {tenant.name} — aucun compte StudyCloud nécessaire.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      required
                      type="text"
                      value={regForm.first_name}
                      onChange={(e) => setRegForm({ ...regForm, first_name: e.target.value })}
                      placeholder="Prénom *"
                      className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                    <input
                      type="text"
                      value={regForm.last_name}
                      onChange={(e) => setRegForm({ ...regForm, last_name: e.target.value })}
                      placeholder="Nom"
                      className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                  </div>
                  <input
                    required
                    type="tel"
                    value={regForm.phone}
                    onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                    placeholder="Numéro de téléphone *"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="email"
                      value={regForm.email}
                      onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                      placeholder="E-mail (facultatif)"
                      className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                    <input
                      type="text"
                      value={regForm.commune}
                      onChange={(e) => setRegForm({ ...regForm, commune: e.target.value })}
                      placeholder="Quartier / Commune"
                      className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                  </div>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={regForm.password}
                    onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                    placeholder="Choisissez un mot de passe (min. 6 car.) *"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full rounded-xl py-3 text-sm font-bold text-white shadow-sm"
                    style={{ backgroundColor: primary }}
                  >
                    {authBusy ? 'Création...' : 'Créer mon compte & obtenir mon QR Code'}
                  </button>
                </form>
              )}

              {/* ACCÈS EMPLOYÉ DU PRESSING */}
              {authView === 'staff' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setAuthBusy(true);
                    setAuthError('');
                    try {
                      const res = await lavaPressingApi.loginStaff(slug, staffForm.identifier, staffForm.password);
                      setLpStaffToken(res.token);
                      setStaffLoggedIn(true);
                    } catch (err: any) {
                      setAuthError(err?.message || 'Identifiants employé invalides.');
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Lock className="w-5 h-5" style={{ color: primary }} />
                      Connexion employé pressing
                    </h2>
                    <p className="text-xs text-slate-500">
                      Réservé au personnel autorisé (accueil, atelier, caisse, livreur).
                    </p>
                  </div>
                  <input
                    required
                    type="text"
                    value={staffForm.identifier}
                    onChange={(e) => setStaffForm({ ...staffForm, identifier: e.target.value })}
                    placeholder="Identifiant employé"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    required
                    type="password"
                    value={staffForm.password}
                    onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                    placeholder="Mot de passe"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full rounded-xl py-3 text-sm font-bold text-white"
                    style={{ backgroundColor: secondary }}
                  >
                    {authBusy ? 'Connexion...' : 'Accéder à mon poste'}
                  </button>
                </form>
              )}

              <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Accès chiffré et isolé exclusivement pour les clients de {tenant.name}.</span>
              </div>
            </div>
          </div>

          {/* Vitrine services & infos pratiques du pressing */}
          <div className="lg:col-span-6 space-y-5">
            <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-sm">
              <img
                src={LP_ASSETS.foldedClothes}
                alt="Prestations pressing"
                className="w-full h-44 object-cover"
              />
              <div className="p-5 space-y-2.5">
                <h2 className="text-base font-bold text-slate-900">À propos de {tenant.name}</h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{tenant.description}</p>
                <div className="pt-2 flex flex-wrap gap-4 text-xs text-slate-500">
                  {tenant.opening_hours && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4" style={{ color: primary }} />
                      {tenant.opening_hours}
                    </span>
                  )}
                  {tenant.address && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4" style={{ color: primary }} />
                      {tenant.address}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {(publicData.services || []).length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 shadow-sm">
                <h3 className="text-sm font-bold text-slate-900">Nos prestations & tarifs indicatifs</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {publicData.services.slice(0, 6).map((s: any) => (
                    <div key={s.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-xs font-bold text-slate-900">{s.name}</span>
                        <span className="text-xs font-extrabold shrink-0" style={{ color: primary }}>
                          {formatFCFA(s.default_price_xof, tenant.currency)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{s.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // ESPACE CLIENT CONNECTÉ (MOBILE-FIRST + DESKTOP)
  // ============================================================================
  const customer = clientSession.customer;
  const summary = clientSession.summary || {};

  return (
    <div className="min-h-screen flex flex-col pb-20 sm:pb-8" style={{ backgroundColor: bgColor }}>
      {/* En-tête client */}
      <header className="sticky top-0 z-30 text-white shadow-sm" style={{ backgroundColor: secondary }}>
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={tenant.logo_url || LP_ASSETS.logoCompact}
              alt={tenant.name}
              className="w-8 h-8 rounded-lg object-contain bg-white/10 p-1 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{tenant.name}</div>
              <div className="text-[11px] text-white/75 truncate">
                {customer.first_name} {customer.last_name} • {customer.customer_code}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadClientSpace}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              title="Actualiser"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={async () => {
                await lavaPressingApi.logoutSession('client', slug).catch(() => {});
                setLpClientToken(slug, null);
                setClientSession(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>

        {/* Navigation desktop */}
        <div className="hidden sm:block border-t border-white/10">
          <div className="max-w-5xl mx-auto px-4 flex gap-1 py-1.5 overflow-x-auto">
            {[
              { id: 'home', label: 'Accueil', icon: Home },
              { id: 'orders', label: 'Mes commandes', icon: Package },
              { id: 'payments', label: 'Paiements & Factures', icon: CreditCard },
              { id: 'qr', label: 'Mon QR Code', icon: QrCode },
              { id: 'notifications', label: `Notifications (${summary.unread_notifications || 0})`, icon: Bell },
              { id: 'profile', label: 'Profil & Assistance', icon: User },
            ].map((t) => {
              const Icon = t.icon;
              const active = clientTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setClientTab(t.id as any);
                    if (t.id === 'notifications') lavaPressingApi.clientMarkNotificationsRead(slug).catch(() => {});
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    active ? 'text-white' : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                  style={active ? { backgroundColor: primary } : undefined}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Contenu principal client */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-5">
        {clientTab === 'home' && (
          <>
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-3">
              <div className="md:col-span-2 p-6 space-y-3">
                <span
                  className="inline-flex rounded-full px-3 py-1 text-xs font-bold text-white"
                  style={{ backgroundColor: primary }}
                >
                  Espace Client Personnel
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                  Bonjour, {customer.first_name}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500">
                  Retrouvez l’état de vos vêtements en direct, vos factures et présentez votre QR Code personnel au comptoir.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setClientTab('qr')}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
                    style={{ backgroundColor: primary }}
                  >
                    <QrCode className="w-4 h-4" />
                    Afficher mon QR Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientTab('orders')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700"
                  >
                    <Package className="w-4 h-4" />
                    Suivre mes commandes
                  </button>
                </div>
              </div>
              <div className="hidden md:block">
                <img
                  src={summary.ready_orders_count > 0 ? LP_ASSETS.readyPickup : LP_ASSETS.orderTracking}
                  alt="Suivi vêtements"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl bg-white border border-slate-200 p-4">
                <div className="text-xs text-slate-500">En cours</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.active_orders_count || 0}</div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                <div className="text-xs text-emerald-700 font-semibold">Prêtes à retirer</div>
                <div className="text-2xl font-extrabold text-emerald-700 mt-1">{summary.ready_orders_count || 0}</div>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Total dépôts</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">{summary.total_orders_count || 0}</div>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Solde à payer</div>
                <div
                  className={`text-xl font-extrabold mt-1 ${
                    Number(summary.balance_xof || 0) > 0 ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  {formatFCFA(summary.balance_xof || 0, tenant.currency)}
                </div>
              </div>
            </div>

            {summary.latest_order && (
              <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-slate-500">Dernière commande</div>
                    <div className="text-base font-bold font-mono text-slate-900">{summary.latest_order.order_ref}</div>
                  </div>
                  <span
                    className="rounded-full px-3 py-1 text-xs font-bold"
                    style={{
                      backgroundColor: ORDER_STATUS_META[summary.latest_order.status]?.bg,
                      color: ORDER_STATUS_META[summary.latest_order.status]?.text,
                    }}
                  >
                    {ORDER_STATUS_META[summary.latest_order.status]?.label || summary.latest_order.status}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>{summary.latest_order.items_count} vêtement(s)</span>
                  <span>Retrait prévu : {formatDateFr(summary.latest_order.expected_ready_at)}</span>
                </div>
              </div>
            )}
          </>
        )}

        {clientTab === 'orders' && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">Mes commandes & suivi temps réel</h2>
            {orders.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
                Vous n’avez pas encore de commande enregistrée chez {tenant.name}.
              </div>
            ) : (
              orders.map((o) => {
                const meta = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.received;
                const activeIdx = meta.stepIndex;
                return (
                  <div key={o.id} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-extrabold text-slate-900">{o.order_ref}</span>
                        <div className="text-xs text-slate-500">
                          Déposé le {formatDateFr(o.deposited_at, true)} • {o.items_count} pièce(s)
                        </div>
                      </div>
                      <span
                        className="rounded-full px-3 py-1 text-xs font-bold"
                        style={{ backgroundColor: meta.bg, color: meta.text }}
                      >
                        {meta.label}
                      </span>
                    </div>

                    {/* Barre de progression visuelle */}
                    {o.status !== 'cancelled' && (
                      <div className="grid grid-cols-7 gap-1 pt-1">
                        {PROGRESS_STEPS.map((st, idx) => {
                          const done = activeIdx >= idx;
                          return (
                            <div key={st.key} className="text-center space-y-1">
                              <div
                                className="h-2 rounded-full transition"
                                style={{ backgroundColor: done ? primary : '#E2E8F0' }}
                              />
                              <div className={`text-[10px] font-semibold truncate ${done ? 'text-slate-900' : 'text-slate-400'}`}>
                                {st.label}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                      <div className="space-x-3">
                        <span>
                          Total : <strong>{formatFCFA(o.total_xof, tenant.currency)}</strong>
                        </span>
                        <span className="text-emerald-700 font-semibold">
                          Payé : {formatFCFA(o.paid_xof, tenant.currency)}
                        </span>
                        {o.balance_xof > 0 && (
                          <span className="text-red-600 font-bold">
                            Reste : {formatFCFA(o.balance_xof, tenant.currency)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const det = await lavaPressingApi.clientGetOrderDetail(slug, o.id);
                          setSelectedOrderDetail(det);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Détails & Facture
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {selectedOrderDetail && (
              <div className="rounded-2xl bg-white border-2 border-orange-200 p-5 space-y-4 shadow-md">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">
                    Détail de la commande {selectedOrderDetail.order.order_ref}
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      printOrderDocument({
                        tenant,
                        order: {
                          ...selectedOrderDetail.order,
                          customer_first_name: customer.first_name,
                          customer_last_name: customer.last_name,
                          customer_phone: customer.phone,
                          customer_code: customer.customer_code,
                        },
                        items: selectedOrderDetail.items,
                        invoiceNumber: selectedOrderDetail.invoice?.invoice_number,
                        format: 'a4',
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white"
                    style={{ backgroundColor: primary }}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Télécharger / Imprimer Facture
                  </button>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {selectedOrderDetail.items.map((it: any) => (
                    <div key={it.id} className="py-2 flex justify-between">
                      <div>
                        <span className="font-bold text-slate-900">
                          {it.garment_name} ×{it.quantity}
                        </span>
                        <span className="text-slate-500"> — {it.service_name}</span>
                      </div>
                      <span className="font-bold">{formatFCFA(it.line_total_xof, tenant.currency)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {clientTab === 'payments' && (
          <div className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">Mes paiements & factures</h2>
            <div className="rounded-2xl bg-white border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Commande</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4">Montant</th>
                    <th className="py-3 px-4">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paymentsData.payments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-500">
                        Aucun paiement enregistré.
                      </td>
                    </tr>
                  ) : (
                    paymentsData.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-mono font-bold">{p.payment_ref}</td>
                        <td className="py-3 px-4">{p.order_ref || 'Boutique'}</td>
                        <td className="py-3 px-4">{PAYMENT_METHOD_LABELS[p.method] || p.method}</td>
                        <td className="py-3 px-4 font-bold text-emerald-700">
                          {formatFCFA(p.amount_xof, tenant.currency)}
                        </td>
                        <td className="py-3 px-4 text-slate-500">{formatDateFr(p.created_at, true)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {clientTab === 'qr' && (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center max-w-md mx-auto space-y-4 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">Mon QR Code personnel</h2>
            <p className="text-xs text-slate-500">
              Présentez ce QR Code au comptoir de {tenant.name} lors de vos dépôts et retraits pour être identifié en 1 seconde.
            </p>
            <QrCodeDisplay
              value={customer.qr_token || ''}
              label={`${customer.first_name} ${customer.last_name}`.trim()}
              sublabel={`${customer.customer_code} • ${tenant.name}`}
              size={220}
              fileName={`mon-qr-${customer.customer_code}.png`}
            />
          </div>
        )}

        {clientTab === 'notifications' && (
          <div className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Mes notifications</h2>
            <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">Aucune notification pour le moment.</div>
              ) : (
                notifications.map((n: any) => (
                  <div key={n.id} className="p-4 space-y-1">
                    <div className="text-sm font-bold text-slate-900">{n.title}</div>
                    <p className="text-xs text-slate-600">{n.message}</p>
                    <div className="text-[11px] text-slate-400">{formatDateFr(n.created_at, true)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {clientTab === 'profile' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await lavaPressingApi.clientUpdateProfile(slug, profileForm);
                setFeedbackMsg('Profil mis à jour avec succès.');
                loadClientSpace();
              }}
              className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <h3 className="text-base font-bold text-slate-900">Mon profil</h3>
              {feedbackMsg && (
                <div className="rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold p-2.5 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {feedbackMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={profileForm.first_name}
                  onChange={(e) => setProfileForm({ ...profileForm, first_name: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  placeholder="Prénom"
                />
                <input
                  type="text"
                  value={profileForm.last_name}
                  onChange={(e) => setProfileForm({ ...profileForm, last_name: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  placeholder="Nom"
                />
              </div>
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                placeholder="Adresse e-mail"
              />
              <input
                type="text"
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                placeholder="Adresse de livraison"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={profileForm.notification_consent}
                  onChange={(e) => setProfileForm({ ...profileForm, notification_consent: e.target.checked })}
                />
                Recevoir les notifications quand mes vêtements sont prêts
              </label>
              <button
                type="submit"
                className="w-full rounded-xl py-2.5 text-xs font-bold text-white"
                style={{ backgroundColor: primary }}
              >
                Enregistrer mon profil
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await lavaPressingApi.clientSendSupport(slug, supportForm.subject, supportForm.message);
                setSupportForm({ subject: '', message: '' });
                setFeedbackMsg('Votre message d’assistance a été transmis au pressing.');
              }}
              className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3"
            >
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <HelpCircle className="w-4 h-4" style={{ color: primary }} />
                Contacter {tenant.name}
              </h3>
              <input
                required
                type="text"
                value={supportForm.subject}
                onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                placeholder="Sujet (ex : Horaires, commande, livraison)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <textarea
                required
                rows={3}
                value={supportForm.message}
                onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                placeholder="Votre message au pressing..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-xl py-2.5 text-xs font-bold text-white"
                style={{ backgroundColor: secondary }}
              >
                Envoyer ma demande
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Barre de navigation inférieure mobile */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 py-1.5 px-1 shadow-lg">
        {[
          { id: 'home', label: 'Accueil', icon: Home },
          { id: 'orders', label: 'Commandes', icon: Package },
          { id: 'qr', label: 'QR Code', icon: QrCode },
          { id: 'payments', label: 'Factures', icon: CreditCard },
          { id: 'profile', label: 'Profil', icon: User },
        ].map((t) => {
          const Icon = t.icon;
          const active = clientTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setClientTab(t.id as any)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-semibold"
              style={{ color: active ? primary : '#64748B' }}
            >
              <Icon className="w-5 h-5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
