import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  HelpCircle,
  Palette,
  Phone,
  Save,
  Shield,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { LP_ASSETS, LP_COVER_PRESETS, ROLE_LABELS, formatDateFr } from './assets';
import { QrCodeDisplay } from './QrCodeDisplay';
import { LpEmployee, LpTenant } from './types';

interface EmployeesSettingsPanelProps {
  tenant: LpTenant;
  publicPortalUrl: string;
  mode: 'employees' | 'settings' | 'support';
  onTenantUpdated: (tenant: LpTenant, newPublicUrl: string) => void;
}

export const EmployeesSettingsPanel: React.FC<EmployeesSettingsPanelProps> = ({
  tenant,
  publicPortalUrl,
  mode,
  onTenantUpdated,
}) => {
  const [employees, setEmployees] = useState<LpEmployee[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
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

  // Formulaire Paramètres & Personnalisation LIVE du portail client
  const [cfg, setCfg] = useState({
    name: tenant.name,
    slug: tenant.slug,
    tagline: tenant.tagline,
    description: tenant.description,
    logo_url: tenant.logo_url,
    cover_url: tenant.cover_url || LP_ASSETS.dashboardHero,
    primary_color: tenant.primary_color || '#F97316',
    secondary_color: tenant.secondary_color || '#111827',
    accent_color: tenant.accent_color || '#FB923C',
    client_bg_color: tenant.client_bg_color || '#F8FAFC',
    phone: tenant.phone,
    whatsapp: tenant.whatsapp,
    email: tenant.email,
    address: tenant.address,
    commune: tenant.commune,
    opening_hours: tenant.opening_hours,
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
      primary_color: tenant.primary_color || '#F97316',
      secondary_color: tenant.secondary_color || '#111827',
      accent_color: tenant.accent_color || '#FB923C',
      client_bg_color: tenant.client_bg_color || '#F8FAFC',
      phone: tenant.phone,
      whatsapp: tenant.whatsapp,
      email: tenant.email,
      address: tenant.address,
      commune: tenant.commune,
      opening_hours: tenant.opening_hours,
      order_prefix: tenant.order_prefix,
      default_turnaround_hours: tenant.default_turnaround_hours,
      receipt_footer: tenant.receipt_footer,
      settings: { ...tenant.settings },
    });
  }, [tenant]);

  useEffect(() => {
    if (mode === 'employees') {
      Promise.all([
        lavaPressingApi.listEmployees().catch(() => ({ employees: [] })),
        lavaPressingApi.getActivityLogs(60).catch(() => ({ logs: [] })),
      ]).then(([eRes, lRes]) => {
        setEmployees(eRes.employees || []);
        setLogs(lRes.logs || []);
      });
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
      const res = await lavaPressingApi.updateTenant(cfg);
      onTenantUpdated(res.tenant, res.public_portal_url);
      setSavedMsg('Modifications enregistrées et publiées sur votre site client.');
      window.setTimeout(() => setSavedMsg(''), 3500);
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la sauvegarde des paramètres.');
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'support') {
    return (
      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Assistance & guide rapide</h1>
          <p className="text-sm text-slate-500">
            Tout ce qu’il faut pour exploiter Lava Pressing efficacement au quotidien.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              title: '1. Inscrire un client & partager son lien',
              text: 'Créez un client dans « Clients » : un lien d’activation unique (72h) et un QR Code sont générés. Envoyez-le par WhatsApp. Ou affichez le QR Code comptoir pour l’inscription autonome.',
            },
            {
              title: '2. Enregistrer un dépôt & imprimer les étiquettes',
              text: 'Dans « Commandes », sélectionnez le client, ajoutez ses vêtements et services. Le montant en FCFA est calculé automatiquement. Imprimez immédiatement le ticket 80mm et les étiquettes QR.',
            },
            {
              title: '3. Suivre le traitement & prévenir le client',
              text: 'Faites glisser ou avancer la commande dans « Suivi du traitement ». Validez le contrôle qualité pour la passer à « Prêt » : le client reçoit une alerte espace client + e-mail + lien WhatsApp.',
            },
            {
              title: '4. Clôturer la caisse en fin de journée',
              text: 'Ouvrez une session de caisse le matin. En fin de journée, comptez uniquement les espèces physiques : le système sépare automatiquement Mobile Money / Carte et calcule tout écart.',
            },
          ].map((item) => (
            <div key={item.title} className="rounded-xl bg-white border border-slate-200 p-5 space-y-2">
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#F97316]" />
                {item.title}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.text}</p>
            </div>
          ))}
        </div>
        <div className="rounded-xl bg-[#111827] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold">Support technique DKD Technologies / StudyCloud</div>
            <p className="text-xs text-slate-300 mt-0.5">
              Besoin d’aide pour configurer votre imprimante thermique ou vos tarifs ? Notre équipe vous accompagne.
            </p>
          </div>
          <a
            href="mailto:support@dkd-technologies.com?subject=Support%20Lava%20Pressing"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-semibold text-white shrink-0"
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
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Employés, rôles & journal d’activité</h1>
          <p className="text-sm text-slate-500">
            Chaque rôle dispose de permissions strictes vérifiées côté serveur (Administrateur, Réceptionniste, Opérateur, Caissier, Livreur).
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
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
              const res = await lavaPressingApi.listEmployees();
              setEmployees(res.employees || []);
            }}
            className="rounded-xl bg-white border border-slate-200 p-5 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#F97316]" />
              Ajouter un employé
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                type="text"
                value={empForm.first_name}
                onChange={(e) => setEmpForm({ ...empForm, first_name: e.target.value })}
                placeholder="Prénom *"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={empForm.last_name}
                onChange={(e) => setEmpForm({ ...empForm, last_name: e.target.value })}
                placeholder="Nom"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <select
              value={empForm.role}
              onChange={(e) => setEmpForm({ ...empForm, role: e.target.value as any })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white font-semibold"
            >
              <option value="admin">Administrateur (Gestion complète)</option>
              <option value="receptionist">Réceptionniste (Clients, dépôts, retraits)</option>
              <option value="technician">Opérateur traitement (Lavage, repassage, qualité)</option>
              <option value="cashier">Caissier (Paiements, caisse, boutique)</option>
              <option value="driver">Livreur (Uniquement ses livraisons assignées)</option>
            </select>
            <input
              required
              type="text"
              value={empForm.login_identifier}
              onChange={(e) => setEmpForm({ ...empForm, login_identifier: e.target.value })}
              placeholder="Identifiant de connexion (e-mail ou login) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              type="password"
              minLength={6}
              value={empForm.password}
              onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
              placeholder="Mot de passe initial (min. 6 caractères) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="tel"
              value={empForm.phone}
              onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
              placeholder="Téléphone"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button type="submit" className="w-full rounded-xl bg-[#F97316] py-2.5 text-xs font-semibold text-white">
              Créer le compte employé
            </button>
            <p className="text-[11px] text-slate-400">
              L’employé se connecte depuis votre portail <span className="font-mono">/pressing/{tenant.slug}</span> (onglet « Accès Équipe »).
            </p>
          </form>

          <div className="lg:col-span-2 space-y-5">
            <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#F97316]" />
                Équipe du pressing ({employees.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                    <th className="py-2.5 px-4">Employé</th>
                    <th className="py-2.5 px-4">Rôle</th>
                    <th className="py-2.5 px-4">Identifiant</th>
                    <th className="py-2.5 px-4">Statut</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Aucun employé ajouté. Vous travaillez actuellement avec votre compte Propriétaire.
                      </td>
                    </tr>
                  ) : (
                    employees.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {e.first_name} {e.last_name}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                            {ROLE_LABELS[e.role] || e.role}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{e.login_identifier}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`rounded-full px-2 py-0.5 font-bold ${
                              e.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {e.status === 'active' ? 'Actif' : 'Suspendu'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await lavaPressingApi.updateEmployee(e.id, {
                                status: e.status === 'active' ? 'suspended' : 'active',
                              });
                              const res = await lavaPressingApi.listEmployees();
                              setEmployees(res.employees || []);
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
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

            <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2.5">
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#F97316]" />
                Journal d’audit récent
              </div>
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {logs.map((l: any) => (
                  <div key={l.id} className="text-xs py-2">
                    <span className="font-semibold text-slate-800">{l.summary}</span>
                    <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      {l.actor_name} ({l.actor_type}) · {formatDateFr(l.created_at, true)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // MODE PARAMÈTRES & PERSONNALISATION DU SITE CLIENT AVEC APERÇU EN DIRECT
  const portalBase = publicPortalUrl.includes('/pressing/')
    ? publicPortalUrl.slice(0, publicPortalUrl.indexOf('/pressing/'))
    : window.location.origin;
  const previewUrl = `${portalBase}/pressing/${cfg.slug || tenant.slug}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Site client et réglages</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Modifiez vos informations, couleurs et modules, puis publiez instantanément sur votre portail client.
          </p>
        </div>
        {savedMsg && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-700">
            <Check className="w-4 h-4" />
            {savedMsg}
          </div>
        )}
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="text-red-600 hover:text-red-900 font-bold px-1">
            ×
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Colonne gauche : Formulaire complet */}
        <form onSubmit={handleSaveSettings} className="xl:col-span-7 space-y-5">
          {/* Identité & Coordonnées */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Identité & coordonnées du pressing</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nom commercial</label>
                <input
                  type="text"
                  required
                  value={cfg.name}
                  onChange={(e) => setCfg({ ...cfg, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lien public personnalisé (slug)</label>
                <div className="flex items-center rounded-lg border border-slate-300 overflow-hidden">
                  <span className="bg-slate-50 px-2.5 py-2 text-xs text-slate-500 border-r border-slate-200">/pressing/</span>
                  <input
                    type="text"
                    value={cfg.slug}
                    onChange={(e) => setCfg({ ...cfg, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                    className="flex-1 px-2.5 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Slogan</label>
                <input
                  type="text"
                  value={cfg.tagline}
                  onChange={(e) => setCfg({ ...cfg, tagline: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Horaires d’ouverture</label>
                <input
                  type="text"
                  value={cfg.opening_hours}
                  onChange={(e) => setCfg({ ...cfg, opening_hours: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={cfg.phone}
                  onChange={(e) => setCfg({ ...cfg, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={cfg.whatsapp}
                  onChange={(e) => setCfg({ ...cfg, whatsapp: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Adresse physique</label>
                <input
                  type="text"
                  value={cfg.address}
                  onChange={(e) => setCfg({ ...cfg, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description affichée aux clients</label>
                <textarea
                  rows={2}
                  value={cfg.description}
                  onChange={(e) => setCfg({ ...cfg, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Palette de couleurs & Visuels */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#F97316]" />
              Apparence & couleurs du portail client
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { key: 'primary_color', label: 'Couleur principale' },
                { key: 'secondary_color', label: 'En-tête / Sombre' },
                { key: 'accent_color', label: 'Accent' },
                { key: 'client_bg_color', label: 'Fond espace client' },
              ].map((c) => (
                <div key={c.key} className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-600">{c.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={(cfg as any)[c.key]}
                      onChange={(e) => setCfg({ ...cfg, [c.key]: e.target.value })}
                      className="w-8 h-8 rounded cursor-pointer border-0"
                    />
                    <span className="text-[11px] font-mono text-slate-600">{(cfg as any)[c.key]}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Logo & Image de couverture */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">Logo personnalisé</label>
                <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 py-3 text-xs font-semibold text-slate-700 cursor-pointer hover:border-[#F97316]">
                  <Upload className="w-4 h-4 text-[#F97316]" />
                  {uploading === 'logo' ? 'Téléversement...' : 'Importer mon logo (PNG/JPG/WebP)'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadMedia(e.target.files?.[0], 'logo')}
                  />
                </label>
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">Photo de couverture</label>
                <select
                  value={cfg.cover_url}
                  onChange={(e) => setCfg({ ...cfg, cover_url: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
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

          {/* Règles d'exploitation & reçus */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Règles métier & pied de ticket</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Préfixe commandes</label>
                <input
                  type="text"
                  maxLength={6}
                  value={cfg.order_prefix}
                  onChange={(e) => setCfg({ ...cfg, order_prefix: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Délai standard (heures)</label>
                <input
                  type="number"
                  min={4}
                  max={360}
                  value={cfg.default_turnaround_hours}
                  onChange={(e) => setCfg({ ...cfg, default_turnaround_hours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mentions en pied de ticket / facture</label>
              <textarea
                rows={2}
                value={cfg.receipt_footer}
                onChange={(e) => setCfg({ ...cfg, receipt_footer: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700">
              {[
                { k: 'allow_partial_payments', l: 'Autoriser les paiements partiels' },
                { k: 'allow_deferred_payments', l: 'Autoriser le paiement ultérieur (au retrait)' },
                { k: 'allow_partial_pickups', l: 'Autoriser le retrait partiel des vêtements' },
                { k: 'enable_delivery', l: 'Activer le module Livraison' },
                { k: 'enable_boutique', l: 'Activer le module Boutique' },
                { k: 'enable_email_notifications', l: 'Notifications automatiques par e-mail' },
              ].map((opt) => (
                <label key={opt.k} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean((cfg.settings as any)[opt.k])}
                    onChange={(e) =>
                      setCfg({ ...cfg, settings: { ...cfg.settings, [opt.k]: e.target.checked } })
                    }
                  />
                  <span>{opt.l}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#F97316] px-6 py-3 text-sm font-bold text-white hover:bg-orange-600 shadow-sm disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Enregistrement...' : 'Enregistrer et publier sur mon site client'}
          </button>
        </form>

        {/* Colonne droite : APERÇU EN DIRECT DU SITE CLIENT */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-sm sticky top-4">
            <div className="bg-slate-100 border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Eye className="w-4 h-4 text-[#F97316]" />
                <span>Aperçu en direct du site client</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(publicPortalUrl);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
                <a
                  href={publicPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#111827] px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  <ExternalLink className="w-3 h-3" />
                  Voir en réel
                </a>
              </div>
            </div>

            {/* Simulation visuelle instantanée du portail /pressing/:slug */}
            <div className="p-4" style={{ backgroundColor: cfg.client_bg_color }}>
              <div className="rounded-2xl overflow-hidden border border-slate-200/80 shadow-md bg-white">
                <div
                  className="relative p-5 text-white"
                  style={{ backgroundColor: cfg.secondary_color }}
                >
                  <img
                    src={cfg.cover_url || LP_ASSETS.dashboardHero}
                    alt={cfg.name}
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                  />
                  <div className="relative space-y-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={cfg.logo_url || LP_ASSETS.logoCompact}
                        alt={cfg.name}
                        className="w-9 h-9 rounded-lg object-contain bg-white/10 p-1"
                      />
                      <div>
                        <div className="text-base font-extrabold leading-tight">{cfg.name || 'Mon Pressing'}</div>
                        <div className="text-[11px]" style={{ color: cfg.accent_color }}>
                          {cfg.tagline}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-white/85 line-clamp-2">{cfg.description}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <span
                        className="rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm"
                        style={{ backgroundColor: cfg.primary_color }}
                      >
                        Créer mon compte client
                      </span>
                      <span className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white">
                        Se connecter
                      </span>
                    </div>
                  </div>
                </div>
                <div className="p-4 space-y-2 text-xs text-slate-600">
                  <div className="font-bold text-slate-900">Informations pratiques</div>
                  <div>Horaires : {cfg.opening_hours || '—'}</div>
                  <div>Adresse : {cfg.address || 'À renseigner'}</div>
                  <div>Téléphone : {cfg.phone || 'À renseigner'}</div>
                  <div className="pt-2 border-t border-slate-100 text-[11px] font-mono text-slate-400 truncate">
                    {previewUrl}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 flex justify-center">
              <QrCodeDisplay
                value={publicPortalUrl}
                label="QR Code du site client"
                sublabel="Scannez pour tester depuis un téléphone"
                size={125}
                fileName={`qr-site-${tenant.slug}.png`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
