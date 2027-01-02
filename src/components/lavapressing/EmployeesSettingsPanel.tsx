import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  HelpCircle,
  Palette,
  Phone,
  QrCode,
  Save,
  Shield,
  Store,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  buildPressingPortalUrl,
  lavaPressingApi,
  openOwnerClientPortalPreview,
} from '../../services/lavaPressingApi';
import { LP_ASSETS, LP_COVER_PRESETS, ROLE_LABELS, formatDateFr } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpCurrencySelector,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
import { QrCodeDisplay } from './QrCodeDisplay';
import { LpEmployee, LpTenant } from './types';

interface EmployeesSettingsPanelProps {
  tenant: LpTenant;
  publicPortalUrl: string;
  mode: 'employees' | 'storefront' | 'settings' | 'support';
  isOwner?: boolean;
  onOpenStorefront?: () => void;
  onTenantUpdated: (tenant: LpTenant, newPublicUrl: string) => void;
}

export const EmployeesSettingsPanel: React.FC<EmployeesSettingsPanelProps> = ({
  tenant,
  publicPortalUrl,
  mode,
  isOwner = false,
  onOpenStorefront,
  onTenantUpdated,
}) => {
  const [employees, setEmployees] = useState<LpEmployee[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [empTab, setEmpTab] = useState<'team' | 'audit'>('team');
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [submittingEmp, setSubmittingEmp] = useState(false);

  const [storefrontTab, setStorefrontTab] = useState<'identity' | 'appearance'>('identity');
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  const [empForm, setEmpForm] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    email: '',
    job_title: '',
    role: 'receptionist' as LpEmployee['role'],
    login_identifier: '',
    password: '',
  });

  const [cfg, setCfg] = useState({
    name: tenant.name,
    slug: tenant.slug,
    tagline: tenant.tagline,
    description: tenant.description,
    logo_url: tenant.logo_url,
    cover_url: tenant.cover_url || LP_ASSETS.dashboardHero,
    primary_color: tenant.primary_color || '#EA580C',
    secondary_color: tenant.secondary_color || '#0F172A',
    accent_color: tenant.accent_color || '#FB923C',
    client_bg_color: tenant.client_bg_color || '#F8FAFC',
    phone: tenant.phone,
    whatsapp: tenant.whatsapp,
    email: tenant.email,
    address: tenant.address,
    commune: tenant.commune,
    opening_hours: tenant.opening_hours,
    currency: tenant.currency || 'FCFA',
    order_prefix: tenant.order_prefix,
    default_turnaround_hours: tenant.default_turnaround_hours,
    receipt_footer: tenant.receipt_footer,
    settings: { ...tenant.settings },
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCfg({
      name: tenant.name,
      slug: tenant.slug,
      tagline: tenant.tagline,
      description: tenant.description,
      logo_url: tenant.logo_url,
      cover_url: tenant.cover_url || LP_ASSETS.dashboardHero,
      primary_color: tenant.primary_color || '#EA580C',
      secondary_color: tenant.secondary_color || '#0F172A',
      accent_color: tenant.accent_color || '#FB923C',
      client_bg_color: tenant.client_bg_color || '#F8FAFC',
      phone: tenant.phone,
      whatsapp: tenant.whatsapp,
      email: tenant.email,
      address: tenant.address,
      commune: tenant.commune,
      opening_hours: tenant.opening_hours,
      currency: tenant.currency || 'FCFA',
      order_prefix: tenant.order_prefix,
      default_turnaround_hours: tenant.default_turnaround_hours,
      receipt_footer: tenant.receipt_footer,
      settings: { ...tenant.settings },
    });
  }, [tenant]);

  const loadEmployees = async () => {
    const [eRes, lRes] = await Promise.all([
      lavaPressingApi.listEmployees().catch(() => ({ employees: [] })),
      lavaPressingApi.getActivityLogs(60).catch(() => ({ logs: [] })),
    ]);
    setEmployees(eRes.employees || []);
    setLogs(lRes.logs || []);
  };

  useEffect(() => {
    if (mode === 'employees') {
      loadEmployees();
    }
  }, [mode]);

  const handleUploadMedia = async (file: File | undefined, slot: 'logo' | 'cover') => {
    if (!file) return;
    setUploading(slot);
    setActionError('');
    try {
      const res = await lavaPressingApi.uploadMedia(file, slot);
      if (slot === 'logo') setCfg((prev) => ({ ...prev, logo_url: res.url }));
      else setCfg((prev) => ({ ...prev, cover_url: res.url }));
    } catch (err: any) {
      setActionError(err?.message || 'Échec du téléversement de l’image.');
    } finally {
      setUploading('');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setActionError('');
    try {
      const nextCurrency = String(cfg.currency || 'FCFA').trim().slice(0, 12) || 'FCFA';
      const payload = {
        ...cfg,
        currency: nextCurrency,
        settings: {
          ...cfg.settings,
          currency: nextCurrency,
        },
      };
      const res = await lavaPressingApi.updateTenant(payload);
      onTenantUpdated(res.tenant, buildPressingPortalUrl(res.tenant.slug));
      setSavedMsg(
        mode === 'storefront'
          ? 'Vitrine mise à jour et publiée sur votre site client.'
          : 'Paramètres internes enregistrés avec succès.'
      );
      window.setTimeout(() => setSavedMsg(''), 3500);
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la sauvegarde des paramètres.');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'support') {
    return (
      <div className="w-full space-y-6">
        <LpPageHeader
          title="Assistance & guide rapide"
          subtitle="Les 4 étapes clés pour exploiter votre pressing efficacement au quotidien."
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              step: '01',
              title: 'Inscrire un client & partager son accès',
              text: 'Créez un client dans « Clients » : un lien d’activation unique (72h) et un QR Code sont générés. Vous pouvez aussi afficher le QR Code comptoir pour l’inscription autonome.',
            },
            {
              step: '02',
              title: 'Enregistrer un dépôt & imprimer les étiquettes',
              text: 'Dans « Commandes », sélectionnez le client et ajoutez ses vêtements et services. Le montant est calculé automatiquement. Imprimez immédiatement le ticket 80mm et les étiquettes QR.',
            },
            {
              step: '03',
              title: 'Suivre le traitement & prévenir le client',
              text: 'Faites avancer la commande dans « Suivi du traitement ». Validez le contrôle qualité pour la passer à « Prêt » : le client reçoit une alerte espace client, e-mail et lien WhatsApp.',
            },
            {
              step: '04',
              title: 'Clôturer la caisse en fin de journée',
              text: 'Ouvrez une session de caisse le matin. Le soir, comptez uniquement les espèces physiques : le système sépare automatiquement Mobile Money et Carte puis calcule tout écart.',
            },
          ].map((item) => (
            <div key={item.step} className={`${LP_CARD} p-5 space-y-2.5`}>
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-md bg-orange-50 text-[#EA580C] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                  {item.step}
                </span>
                <h2 className="text-sm font-bold text-slate-900">{item.title}</h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.text}</p>
            </div>
          ))}
        </div>

        <div className="rounded-md bg-[#13293D] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#FB923C]" />
              Support technique DKD Technologies / StudyCloud
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Besoin d’aide pour configurer votre imprimante thermique, votre domaine ou vos tarifs ? Notre équipe vous accompagne.
            </p>
          </div>
          <a
            href="mailto:support@dkd-technologies.com?subject=Support%20Lava%20Pressing"
            className={LP_BTN_PRIMARY}
          >
            <Phone className="w-4 h-4" />
            Contacter le support
          </a>
        </div>
      </div>
    );
  }

  if (mode === 'employees') {
    return (
      <div className="space-y-6">
        <LpPageHeader
          title="Équipe, rôles & journal d’activité"
          subtitle="Chaque rôle dispose de permissions strictes vérifiées côté serveur (Administrateur, Réceptionniste, Opérateur, Caissier, Livreur)."
          actions={
            <button type="button" onClick={() => setEmpModalOpen(true)} className={LP_BTN_PRIMARY}>
              <UserPlus className="w-4 h-4" />
              Ajouter un employé
            </button>
          }
        />

        {savedMsg && <LpBanner tone="success" message={savedMsg} onClose={() => setSavedMsg('')} />}
        {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

        <LpSegmentedTabs
          value={empTab}
          onChange={setEmpTab}
          tabs={[
            { id: 'team', label: 'Équipe du pressing', count: employees.length, icon: Users },
            { id: 'audit', label: 'Journal d’audit', count: logs.length, icon: Shield },
          ]}
        />

        {empTab === 'team' ? (
          <div className={`${LP_CARD} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-slate-500 font-semibold">
                    <th className="py-3 px-5">Employé</th>
                    <th className="py-3 px-5">Rôle</th>
                    <th className="py-3 px-5">Identifiant</th>
                    <th className="py-3 px-5">Statut</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <LpEmptyState
                          icon={<Users className="w-5 h-5" />}
                          title="Aucun employé enregistré"
                          description="Vous travaillez actuellement avec votre compte Propriétaire. Créez des accès dédiés pour votre équipe."
                          action={
                            <button type="button" onClick={() => setEmpModalOpen(true)} className={LP_BTN_PRIMARY}>
                              <UserPlus className="w-4 h-4" />
                              Ajouter un employé
                            </button>
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    employees.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-semibold text-sm text-slate-900">
                          {e.first_name} {e.last_name}
                        </td>
                        <td className="py-3.5 px-5">
                          <span className="rounded-md bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                            {ROLE_LABELS[e.role] || e.role}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 font-mono text-slate-600">{e.login_identifier}</td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`rounded-md px-2.5 py-1 font-semibold ${
                              e.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {e.status === 'active' ? 'Actif' : 'Suspendu'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await lavaPressingApi.updateEmployee(e.id, {
                                status: e.status === 'active' ? 'suspended' : 'active',
                              });
                              loadEmployees();
                            }}
                            className={LP_BTN_SECONDARY}
                          >
                            {e.status === 'active' ? 'Suspendre' : 'Réactiver'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className={`${LP_CARD} overflow-hidden`}>
            {logs.length === 0 ? (
              <LpEmptyState
                icon={<Shield className="w-5 h-5" />}
                title="Aucune activité enregistrée"
                description="Les opérations critiques (encaissements, statuts, créations) sont tracées automatiquement."
              />
            ) : (
              <div className="divide-y divide-slate-200 max-h-[560px] overflow-y-auto">
                {logs.map((l: any) => (
                  <div key={l.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs hover:bg-slate-50/60 transition-colors">
                    <span className="font-semibold text-slate-800">{l.summary}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {l.actor_name} ({l.actor_type}) · {formatDateFr(l.created_at, true)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <LpModal
          open={empModalOpen}
          onClose={() => setEmpModalOpen(false)}
          title="Ajouter un employé"
          subtitle={`Connexion depuis /pressing/${tenant.slug} (onglet Accès Équipe).`}
          icon={<UserPlus className="w-5 h-5" />}
          maxWidth="md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmittingEmp(true);
              setActionError('');
              try {
                await lavaPressingApi.createEmployee(empForm);
                setEmpForm({
                  first_name: '',
                  last_name: '',
                  phone: '',
                  email: '',
                  job_title: '',
                  role: 'receptionist',
                  login_identifier: '',
                  password: '',
                });
                setEmpModalOpen(false);
                setSavedMsg('Compte employé créé.');
                window.setTimeout(() => setSavedMsg(''), 2600);
                await loadEmployees();
              } catch (err: any) {
                setActionError(err?.message || 'Impossible de créer le compte employé.');
              } finally {
                setSubmittingEmp(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={LP_LABEL}>Prénom *</label>
                <input
                  required
                  type="text"
                  value={empForm.first_name}
                  onChange={(e) => setEmpForm({ ...empForm, first_name: e.target.value })}
                  placeholder="Prénom"
                  className={LP_INPUT}
                />
              </div>
              <div>
                <label className={LP_LABEL}>Nom</label>
                <input
                  type="text"
                  value={empForm.last_name}
                  onChange={(e) => setEmpForm({ ...empForm, last_name: e.target.value })}
                  placeholder="Nom"
                  className={LP_INPUT}
                />
              </div>
            </div>
            <div>
              <label className={LP_LABEL}>Rôle & permissions</label>
              <select
                value={empForm.role}
                onChange={(e) => setEmpForm({ ...empForm, role: e.target.value as any })}
                className={LP_SELECT}
              >
                <option value="admin">Administrateur (Gestion complète)</option>
                <option value="receptionist">Réceptionniste (Clients, dépôts, retraits)</option>
                <option value="technician">Opérateur traitement (Lavage, repassage, qualité)</option>
                <option value="cashier">Caissier (Paiements, caisse, boutique)</option>
                <option value="driver">Livreur (Uniquement ses livraisons assignées)</option>
              </select>
            </div>
            <div>
              <label className={LP_LABEL}>Identifiant de connexion *</label>
              <input
                required
                type="text"
                value={empForm.login_identifier}
                onChange={(e) => setEmpForm({ ...empForm, login_identifier: e.target.value })}
                placeholder="E-mail ou nom d’utilisateur"
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Mot de passe initial (min. 6 caractères) *</label>
              <input
                required
                type="password"
                minLength={6}
                value={empForm.password}
                onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                placeholder="••••••••"
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Téléphone</label>
              <input
                type="tel"
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                placeholder="+225..."
                className={LP_INPUT}
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEmpModalOpen(false)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button type="submit" disabled={submittingEmp} className={LP_BTN_PRIMARY}>
                {submittingEmp ? 'Création...' : 'Créer le compte employé'}
              </button>
            </div>
          </form>
        </LpModal>
      </div>
    );
  }

  // MODE PARAMÈTRES & SITE CLIENT
  const portalBase = publicPortalUrl.includes('/pressing/')
    ? publicPortalUrl.slice(0, publicPortalUrl.indexOf('/pressing/'))
    : window.location.origin;
  const previewUrl = `${portalBase}/pressing/${cfg.slug || tenant.slug}`;

  const renderLivePreviewCard = () => (
    <div className={`${LP_CARD} overflow-hidden`}>
      <div className="bg-slate-50 border-b border-slate-300 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <Eye className="w-4 h-4 text-[#EA580C]" />
          <span>Aperçu du portail client</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(publicPortalUrl);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copié' : 'Copier'}
          </button>
          <a
            href={publicPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md bg-[#13293D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
          >
            <ExternalLink className="w-3 h-3" />
            Ouvrir
          </a>
        </div>
      </div>

      <div className="p-4" style={{ backgroundColor: cfg.client_bg_color }}>
        <div className="rounded-md overflow-hidden border border-slate-300 shadow-sm bg-white">
          <div className="relative p-5 text-white" style={{ backgroundColor: cfg.secondary_color }}>
            <img
              src={cfg.cover_url || LP_ASSETS.dashboardHero}
              alt={cfg.name}
              className="absolute inset-0 w-full h-full object-cover opacity-25"
            />
            <div className="relative space-y-2.5">
              <div className="flex items-center gap-2.5">
                <img
                  src={cfg.logo_url || LP_ASSETS.logoCompact}
                  alt={cfg.name}
                  className="w-9 h-9 rounded-md object-contain bg-white/10 p-1"
                />
                <div className="min-w-0">
                  <div className="text-base font-extrabold leading-tight truncate">{cfg.name || 'Mon Pressing'}</div>
                  <div className="text-[11px] truncate" style={{ color: cfg.accent_color }}>
                    {cfg.tagline}
                  </div>
                </div>
              </div>
              <p className="text-xs text-white/85 line-clamp-2">{cfg.description}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <span
                  className="rounded-md px-3 py-1.5 text-xs font-bold text-white"
                  style={{ backgroundColor: cfg.primary_color }}
                >
                  Créer mon compte client
                </span>
                <span className="rounded-md bg-white/15 px-3 py-1.5 text-xs font-semibold text-white">
                  Se connecter
                </span>
              </div>
            </div>
          </div>
          <div className="p-4 space-y-1.5 text-xs text-slate-600">
            <div className="font-bold text-slate-900">Informations pratiques</div>
            <div>Horaires : {cfg.opening_hours || '—'}</div>
            <div>Adresse : {cfg.address || 'À renseigner'}</div>
            <div>Téléphone : {cfg.phone || 'À renseigner'}</div>
            <div className="pt-2 mt-2 border-t border-slate-300 text-[11px] font-mono text-slate-400 truncate">
              {previewUrl}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (mode === 'settings') {
    return (
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <LpPageHeader
          title="Paramètres internes"
          subtitle="Définissez vos règles d’exploitation internes, la numérotation des tickets et les modules actifs."
          actions={
            <>
              {onOpenStorefront && (
                <button type="button" onClick={onOpenStorefront} className={LP_BTN_SECONDARY}>
                  <Globe className="w-3.5 h-3.5 text-[#EA580C]" />
                  Vitrine & site extérieur
                </button>
              )}
              <button type="submit" disabled={saving} className={LP_BTN_PRIMARY}>
                <Save className="w-4 h-4" />
                {saving ? 'Enregistrement...' : 'Enregistrer les paramètres'}
              </button>
            </>
          }
        />

        {savedMsg && <LpBanner tone="success" message={savedMsg} onClose={() => setSavedMsg('')} />}
        {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

        <div className={`${LP_CARD} p-6 space-y-5 w-full`}>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Règles métier, tickets et modules actifs</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adaptez les règles de paiement, de retrait et les fonctionnalités activées pour votre pressing.
            </p>
          </div>
          <div className="pt-1 pb-3 border-b border-slate-200">
            <LpCurrencySelector
              variant="full"
              label="Devise principale du pressing (choix ou saisie libre)"
              value={cfg.currency}
              onChange={(nextCur) =>
                setCfg((prev) => ({
                  ...prev,
                  currency: nextCur,
                  settings: { ...prev.settings, currency: nextCur },
                }))
              }
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LP_LABEL}>Préfixe commandes</label>
              <input
                type="text"
                maxLength={6}
                value={cfg.order_prefix}
                onChange={(e) => setCfg({ ...cfg, order_prefix: e.target.value.toUpperCase() })}
                className={`${LP_INPUT} font-mono`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Délai standard (heures)</label>
              <input
                type="number"
                min={4}
                max={360}
                value={cfg.default_turnaround_hours}
                onChange={(e) => setCfg({ ...cfg, default_turnaround_hours: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Mentions en pied de ticket / facture</label>
            <textarea
              rows={2}
              value={cfg.receipt_footer}
              onChange={(e) => setCfg({ ...cfg, receipt_footer: e.target.value })}
              className={LP_INPUT}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-300">
            {[
              { k: 'allow_partial_payments', l: 'Autoriser les paiements partiels' },
              { k: 'allow_deferred_payments', l: 'Autoriser le paiement ultérieur (au retrait)' },
              { k: 'allow_partial_pickups', l: 'Autoriser le retrait partiel des vêtements' },
              { k: 'enable_delivery', l: 'Activer le module Livraison' },
              { k: 'enable_boutique', l: 'Activer le module Boutique Marketplace' },
              { k: 'enable_email_notifications', l: 'Notifications automatiques par e-mail' },
            ].map((opt) => (
              <label
                key={opt.k}
                className="flex items-center gap-2.5 rounded-md border border-slate-300 bg-slate-50/40 px-3.5 py-2.5 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={Boolean((cfg.settings as any)[opt.k])}
                  onChange={(e) =>
                    setCfg({ ...cfg, settings: { ...cfg.settings, [opt.k]: e.target.checked } })
                  }
                  className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                />
                <span>{opt.l}</span>
              </label>
            ))}
          </div>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleSaveSettings} className="space-y-6">
      <LpPageHeader
        title="Vitrine & infos site"
        subtitle="Personnalisez tout ce que vos clients voient sur votre site public (pressing.dkd-technologies.com)."
        actions={
          <>
            <button type="button" onClick={() => setPreviewModalOpen(true)} className={LP_BTN_SECONDARY}>
              <QrCode className="w-3.5 h-3.5 text-[#EA580C]" />
              Aperçu & QR
            </button>
            <a
              href={publicPortalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (isOwner && publicPortalUrl) {
                  e.preventDefault();
                  openOwnerClientPortalPreview(publicPortalUrl);
                }
              }}
              className={LP_BTN_DARK}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Ouvrir le site
            </a>
            <button type="submit" disabled={saving} className={LP_BTN_PRIMARY}>
              <Save className="w-4 h-4" />
              {saving ? 'Publication...' : 'Enregistrer et publier'}
            </button>
          </>
        }
      />

      {savedMsg && <LpBanner tone="success" message={savedMsg} onClose={() => setSavedMsg('')} />}
      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      <LpSegmentedTabs
        value={storefrontTab}
        onChange={setStorefrontTab}
        tabs={[
          { id: 'identity', label: 'Identité & infos publiques', icon: Store },
          { id: 'appearance', label: 'Apparence & couverture', icon: Palette },
        ]}
      />

      {storefrontTab === 'identity' && (
        <div className={`${LP_CARD} p-6 space-y-5 w-full`}>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Identité et coordonnées affichées sur la vitrine</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ces informations apparaissent sur votre page publique, vos horaires, votre contact WhatsApp et vos factures.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LP_LABEL}>Nom commercial *</label>
              <input
                type="text"
                required
                value={cfg.name}
                onChange={(e) => setCfg({ ...cfg, name: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Lien public personnalisé (slug)</label>
              <div className="flex items-center rounded-md border border-slate-300 bg-white overflow-hidden focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-500/15">
                <span className="bg-slate-50 px-3 py-2.5 text-xs text-slate-500 border-r border-slate-300 shrink-0">
                  pressing.dkd-technologies.com/
                </span>
                <input
                  type="text"
                  value={cfg.slug}
                  onChange={(e) => setCfg({ ...cfg, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                  className="flex-1 min-w-0 px-3 py-2.5 text-sm font-mono text-slate-900 focus:outline-none bg-transparent"
                />
              </div>
            </div>
            <div>
              <label className={LP_LABEL}>Slogan</label>
              <input
                type="text"
                value={cfg.tagline}
                onChange={(e) => setCfg({ ...cfg, tagline: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Horaires d’ouverture</label>
              <input
                type="text"
                value={cfg.opening_hours}
                onChange={(e) => setCfg({ ...cfg, opening_hours: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Téléphone</label>
              <input
                type="tel"
                value={cfg.phone}
                onChange={(e) => setCfg({ ...cfg, phone: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>WhatsApp</label>
              <input
                type="tel"
                value={cfg.whatsapp}
                onChange={(e) => setCfg({ ...cfg, whatsapp: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Commune / Ville (annuaire public)</label>
              <input
                type="text"
                value={cfg.commune}
                onChange={(e) => setCfg({ ...cfg, commune: e.target.value })}
                placeholder="Ex: Cocody, Marcory, Plateau..."
                className={LP_INPUT}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Adresse physique</label>
              <input
                type="text"
                value={cfg.address}
                onChange={(e) => setCfg({ ...cfg, address: e.target.value })}
                className={LP_INPUT}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LP_LABEL}>Description affichée aux clients</label>
              <textarea
                rows={3}
                value={cfg.description}
                onChange={(e) => setCfg({ ...cfg, description: e.target.value })}
                className={LP_INPUT}
              />
            </div>
          </div>
        </div>
      )}

      {storefrontTab === 'appearance' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className={`xl:col-span-7 ${LP_CARD} p-6 space-y-5`}>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Couleurs et visuels du portail client</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ajustez votre charte graphique et visualisez le rendu en direct ci-contre.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3.5">
              {[
                { key: 'primary_color', label: 'Couleur principale' },
                { key: 'secondary_color', label: 'En-tête / Sombre' },
                { key: 'accent_color', label: 'Accent' },
                { key: 'client_bg_color', label: 'Fond espace client' },
              ].map((c) => (
                <div key={c.key} className="rounded-md border border-slate-300 p-3 space-y-2 bg-slate-50/40">
                  <label className="block text-xs font-semibold text-slate-700">{c.label}</label>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="color"
                      value={(cfg as any)[c.key]}
                      onChange={(e) => setCfg({ ...cfg, [c.key]: e.target.value })}
                      className="w-8 h-8 rounded-md cursor-pointer border border-slate-300 bg-white"
                    />
                    <span className="text-xs font-mono text-slate-600">{(cfg as any)[c.key]}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-300">
              <div>
                <label className={LP_LABEL}>Logo personnalisé</label>
                <label className="flex items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 py-3 px-3 text-xs font-semibold text-slate-700 cursor-pointer hover:border-[#EA580C] transition-colors">
                  <Upload className="w-4 h-4 text-[#EA580C] shrink-0" />
                  <span className="truncate">{uploading === 'logo' ? 'Téléversement...' : 'Importer mon logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadMedia(e.target.files?.[0], 'logo')}
                  />
                </label>
              </div>
              <div>
                <label className={LP_LABEL}>Image de couverture</label>
                <select
                  value={cfg.cover_url}
                  onChange={(e) => setCfg({ ...cfg, cover_url: e.target.value })}
                  className={LP_SELECT}
                >
                  {LP_COVER_PRESETS.map((p) => (
                    <option key={p.url} value={p.url}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="xl:col-span-5">{renderLivePreviewCard()}</div>
        </div>
      )}

      <LpModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        title="Portail public & QR Code"
        subtitle="Partagez ce lien ou imprimez le QR Code pour votre comptoir."
        icon={<QrCode className="w-5 h-5" />}
        maxWidth="lg"
      >
        <div className="space-y-5">
          {renderLivePreviewCard()}
          <div className="flex justify-center pt-1">
            <QrCodeDisplay
              value={publicPortalUrl}
              label="QR Code du site client"
              sublabel="Scannez depuis un téléphone pour tester le portail"
              size={145}
              fileName={`qr-site-${tenant.slug}.png`}
            />
          </div>
        </div>
      </LpModal>
    </form>
  );
};
