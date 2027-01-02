import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { buildWhatsAppDirectUrl, formatDateFr, formatFCFA, getOrderDepositPhotos } from './assets';
import { LpDrawer, LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LpBanner,
  LpEmptyState,
  LpPageHeader,
} from './LpUi';
import { exportRowsToSpreadsheet } from './printDocuments';
import { QrCodeDisplay } from './QrCodeDisplay';
import { LpCustomer, LpTenant } from './types';

interface CustomersPanelProps {
  tenant: LpTenant;
  publicPortalUrl: string;
  initialOpenNew?: boolean;
  onCreateOrderForCustomer: (customer: LpCustomer) => void;
}

export const CustomersPanel: React.FC<CustomersPanelProps> = ({
  tenant,
  publicPortalUrl,
  initialOpenNew = false,
  onCreateOrderForCustomer,
}) => {
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [debtOnly, setDebtOnly] = useState(false);

  const [showCreate, setShowCreate] = useState(initialOpenNew);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdLinkModal, setCreatedLinkModal] = useState<{
    customer: LpCustomer;
    activation_link: string;
    whatsapp_url: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  const [selectedDetail, setSelectedDetail] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showPublicPortalQr, setShowPublicPortalQr] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmRegenQrId, setConfirmRegenQrId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);

  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    secondary_phone: '',
    email: '',
    commune: '',
    quartier: '',
    address: '',
    notes: '',
    notification_consent: true,
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await lavaPressingApi.listCustomers({
        q: search || undefined,
        status: statusFilter || undefined,
        debt_only: debtOnly,
      });
      setCustomers(res.customers || []);
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(load, 180);
    return () => window.clearTimeout(t);
  }, [search, statusFilter, debtOnly]);

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 2000);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const res = await lavaPressingApi.createCustomer(form);
      setShowCreate(false);
      setForm({
        first_name: '',
        last_name: '',
        phone: '',
        secondary_phone: '',
        email: '',
        commune: '',
        quartier: '',
        address: '',
        notes: '',
        notification_consent: true,
      });
      setCreatedLinkModal({
        customer: res.customer,
        activation_link: res.activation_link,
        whatsapp_url: res.whatsapp_activation_url,
      });
      load();
    } catch (err: any) {
      setFormError(err?.message || 'Erreur lors de la création du client.');
    } finally {
      setSaving(false);
    }
  };

  const openFiche = async (id: string) => {
    setLoadingDetail(true);
    try {
      const res = await lavaPressingApi.getCustomerDetail(id);
      setSelectedDetail(res);
    } catch {
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleRegenActivation = async (cust: LpCustomer) => {
    setActionError('');
    try {
      const res = await lavaPressingApi.createActivationLink(cust.id);
      setCreatedLinkModal({
        customer: cust,
        activation_link: res.activation_link,
        whatsapp_url: res.whatsapp_url,
      });
    } catch (err: any) {
      setActionError(err?.message || 'Impossible de générer le lien d’activation.');
    }
  };

  const handleRegenQr = async (custId: string) => {
    setActionError('');
    try {
      await lavaPressingApi.regenerateCustomerQr(custId);
      setConfirmRegenQrId(null);
      openFiche(custId);
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la régénération du QR Code.');
    }
  };

  const handleToggleStatus = async (cust: LpCustomer) => {
    const next = cust.status === 'active' ? 'inactive' : 'active';
    await lavaPressingApi.setCustomerStatus(cust.id, next);
    if (selectedDetail?.customer?.id === cust.id) openFiche(cust.id);
    load();
  };

  const handleExportCsv = () => {
    const curKey = (tenant.currency || 'Devise').replace(/[^A-Za-z0-9€$£]/g, '_') || 'Devise';
    exportRowsToSpreadsheet(
      customers.map((c) => ({
        Code: c.customer_code,
        Nom: `${c.first_name} ${c.last_name}`.trim(),
        Telephone: c.phone,
        Email: c.email || '',
        Commune: c.commune || '',
        Commandes: c.orders_count || 0,
        [`Total_Depense_${curKey}`]: c.total_spent_xof || 0,
        [`Solde_Restant_${curKey}`]: c.debt_xof || 0,
        Statut: c.status === 'active' ? 'Actif' : 'Désactivé',
        Compte_Portail: c.account_status === 'active' ? 'Activé' : 'En attente activation',
      })),
      `clients-${tenant.slug}`,
      'csv'
    );
  };

  return (
    <div className="space-y-5">
      <LpPageHeader
        title="Clients"
        subtitle="Gérez votre fichier clients, envoyez un lien d’activation ou affichez le QR Code d’inscription au comptoir."
        actions={
          <>
            <button type="button" onClick={() => setShowPublicPortalQr(true)} className={LP_BTN_SECONDARY}>
              <QrCode className="w-4 h-4 text-[#EA580C]" />
              QR & lien comptoir
            </button>
            <button type="button" onClick={handleExportCsv} className={LP_BTN_SECONDARY}>
              <Download className="w-4 h-4" />
              Export CSV
            </button>
            <button type="button" onClick={() => setShowCreate(true)} className={LP_BTN_PRIMARY}>
              <UserPlus className="w-4 h-4" />
              Nouveau client
            </button>
          </>
        }
      />

      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      {/* Filtres */}
      <div className={`${LP_CARD} p-3.5 flex flex-wrap items-center gap-2.5`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, téléphone ou code client..."
            className="w-full rounded-md border border-slate-300 bg-slate-50 pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#EA580C] focus:outline-none transition-colors"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#EA580C] focus:outline-none"
        >
          <option value="">Tous les statuts</option>
          <option value="active">Actifs</option>
          <option value="inactive">Désactivés</option>
        </select>
        <label className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={debtOnly}
            onChange={(e) => setDebtOnly(e.target.checked)}
            className="rounded border-slate-300 accent-[#EA580C]"
          />
          Avec dettes uniquement
        </label>
        <button type="button" onClick={load} className={LP_BTN_SECONDARY} title="Actualiser">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Tableau des clients */}
      <div className={`${LP_CARD} overflow-hidden`}>
        {customers.length === 0 && !loading ? (
          <LpEmptyState
            icon={<Users className="w-5 h-5" />}
            title="Aucun client enregistré"
            description="Ajoutez un premier client pour lui créer automatiquement un code QR et son espace de suivi."
            action={
              <button type="button" onClick={() => setShowCreate(true)} className={LP_BTN_PRIMARY}>
                <UserPlus className="w-4 h-4" />
                Ajouter un client
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Téléphone</th>
                  <th className="py-3 px-4 text-center">Commandes</th>
                  <th className="py-3 px-4 text-right">Total dépensé</th>
                  <th className="py-3 px-4 text-right">Solde restant</th>
                  <th className="py-3 px-4">Espace client</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {loading && customers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-slate-500">
                      Chargement des clients...
                    </td>
                  </tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => openFiche(c.id)}
                          className="flex items-center gap-3 text-left group"
                        >
                          <div className="w-9 h-9 rounded-md bg-[#13293D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                            {(c.first_name[0] || 'C').toUpperCase()}
                            {(c.last_name?.[0] || '').toUpperCase()}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 group-hover:text-[#EA580C] transition-colors">
                              {c.first_name} {c.last_name}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">{c.customer_code}</div>
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 tabular-nums">{c.phone}</td>
                      <td className="py-3.5 px-4 text-center font-semibold text-slate-800 tabular-nums">
                        {c.orders_count || 0}
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium text-slate-800 tabular-nums">
                        {formatFCFA(c.total_spent_xof || 0, tenant.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums">
                        <span
                          className={`font-bold ${
                            Number(c.debt_xof || 0) > 0 ? 'text-red-600' : 'text-emerald-600'
                          }`}
                        >
                          {formatFCFA(c.debt_xof || 0, tenant.currency)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold ${
                            c.account_status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {c.account_status === 'active' ? 'Activé' : 'En attente'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onCreateOrderForCustomer(c)}
                            className="rounded-md bg-orange-50 px-3 py-1.5 text-xs font-semibold text-[#EA580C] hover:bg-orange-100 transition-colors"
                          >
                            + Dépôt
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenActivation(c)}
                            className={LP_BTN_SECONDARY}
                            title="Générer un lien d'activation unique"
                          >
                            Lien
                          </button>
                          <button type="button" onClick={() => openFiche(c.id)} className={LP_BTN_SECONDARY}>
                            Fiche
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Création Client */}
      <LpModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Inscrire un nouveau client"
        subtitle="Un identifiant, un QR Code sécurisé et un lien d’activation seront générés automatiquement."
        icon={<UserPlus className="w-5 h-5" />}
        maxWidth="xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className={LP_LABEL}>Prénom *</label>
              <input
                required
                type="text"
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                className={LP_INPUT}
                placeholder="Ex : Kouassi"
              />
            </div>
            <div>
              <label className={LP_LABEL}>Nom</label>
              <input
                type="text"
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                className={LP_INPUT}
                placeholder="Ex : Yao"
              />
            </div>
            <div>
              <label className={LP_LABEL}>Téléphone *</label>
              <input
                required
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={LP_INPUT}
                placeholder="Ex : 07 01 02 03 04"
              />
            </div>
            <div>
              <label className={LP_LABEL}>E-mail (facultatif)</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={LP_INPUT}
                placeholder="client@email.com"
              />
            </div>
            <div>
              <label className={LP_LABEL}>Commune</label>
              <input
                type="text"
                value={form.commune}
                onChange={(e) => setForm({ ...form, commune: e.target.value })}
                className={LP_INPUT}
                placeholder="Ex : Cocody"
              />
            </div>
            <div>
              <label className={LP_LABEL}>Quartier</label>
              <input
                type="text"
                value={form.quartier}
                onChange={(e) => setForm({ ...form, quartier: e.target.value })}
                className={LP_INPUT}
                placeholder="Ex : Angré 8e tranche"
              />
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Adresse complète</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={LP_INPUT}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Notes internes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={LP_INPUT}
              placeholder="Préférences de repassage, allergies, horaires..."
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.notification_consent}
              onChange={(e) => setForm({ ...form, notification_consent: e.target.checked })}
              className="rounded border-slate-300 accent-[#EA580C]"
            />
            Le client accepte les notifications (e-mail / WhatsApp) lorsque ses vêtements sont prêts.
          </label>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-300">
            <button type="button" onClick={() => setShowCreate(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={LP_BTN_PRIMARY}>
              {saving ? 'Enregistrement...' : 'Créer le client & générer le lien'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modal Lien d'activation unique généré */}
      <LpModal
        open={Boolean(createdLinkModal)}
        onClose={() => setCreatedLinkModal(null)}
        title={
          createdLinkModal
            ? `${createdLinkModal.customer.first_name} ${createdLinkModal.customer.last_name}`.trim()
            : ''
        }
        subtitle="Lien d’activation personnel à usage unique (valable 72h)"
        icon={<Link2 className="w-5 h-5" />}
        maxWidth="lg"
      >
        {createdLinkModal && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              En ouvrant ce lien, le client n’a qu’à définir son mot de passe personnel : ses informations sont déjà pré-enregistrées.
            </p>
            <div className="rounded-md bg-slate-50 border border-slate-300 p-3 text-xs font-mono break-all text-slate-800">
              {createdLinkModal.activation_link}
            </div>
            <div className="flex justify-center py-1">
              <QrCodeDisplay
                value={createdLinkModal.activation_link}
                label="Scanner pour activer l’espace client"
                sublabel={`${createdLinkModal.customer.customer_code} · Valable 72h`}
                size={150}
                fileName={`activation-${createdLinkModal.customer.customer_code}.png`}
              />
            </div>
            <div className="flex flex-wrap gap-2 justify-end pt-3 border-t border-slate-300">
              <button
                type="button"
                onClick={() => copyText(createdLinkModal.activation_link, 'act')}
                className={LP_BTN_DARK}
              >
                {copiedKey === 'act' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copiedKey === 'act' ? 'Lien copié' : 'Copier le lien'}
              </button>
              {createdLinkModal.whatsapp_url && (
                <a
                  href={createdLinkModal.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  const cust = createdLinkModal.customer;
                  setCreatedLinkModal(null);
                  onCreateOrderForCustomer(cust);
                }}
                className={LP_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                Créer une commande
              </button>
            </div>
          </div>
        )}
      </LpModal>

      {/* Modal QR & Lien Comptoir (Portail public autonome) */}
      <LpModal
        open={showPublicPortalQr}
        onClose={() => setShowPublicPortalQr(false)}
        title="Portail public & QR Code comptoir"
        subtitle="Partagez ce lien ou affichez ce QR Code au comptoir pour que vos clients créent leur compte."
        icon={<QrCode className="w-5 h-5" />}
        maxWidth="md"
        footer={
          <button type="button" onClick={() => setShowPublicPortalQr(false)} className={LP_BTN_SECONDARY}>
            Fermer
          </button>
        }
      >
        <div className="space-y-4">
          <div className="rounded-md bg-slate-50 border border-slate-300 p-3 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-[#EA580C] break-all">{publicPortalUrl}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => copyText(publicPortalUrl, 'portal')}
                className={LP_BTN_DARK}
              >
                {copiedKey === 'portal' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'portal' ? 'Copié' : 'Copier'}
              </button>
              <a
                href={publicPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={LP_BTN_SECONDARY}
                title="Ouvrir le site client"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
          <div className="flex justify-center py-2">
            <QrCodeDisplay
              value={publicPortalUrl}
              label={tenant.name}
              sublabel="Scannez pour accéder au portail client"
              size={190}
              fileName={`qr-comptoir-${tenant.slug}.png`}
            />
          </div>
        </div>
      </LpModal>

      {/* Drawer Fiche Client Complète */}
      <LpDrawer
        open={Boolean(selectedDetail || loadingDetail)}
        onClose={() => setSelectedDetail(null)}
        eyebrow={selectedDetail?.customer?.customer_code}
        title={
          loadingDetail
            ? 'Chargement de la fiche...'
            : selectedDetail
            ? `${selectedDetail.customer.first_name} ${selectedDetail.customer.last_name}`.trim()
            : ''
        }
        subtitle={
          selectedDetail
            ? `${selectedDetail.customer.phone}${selectedDetail.customer.email ? ` · ${selectedDetail.customer.email}` : ''}`
            : ''
        }
      >
        {loadingDetail ? (
          <div className="py-16 text-center text-sm text-slate-500">Chargement de la fiche client...</div>
        ) : (
          selectedDetail && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-md bg-slate-50 border border-slate-300 p-3.5">
                  <div className="text-xs text-slate-500">Commandes</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {selectedDetail.summary.orders_count}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 border border-slate-300 p-3.5">
                  <div className="text-xs text-slate-500">Total dépensé</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatFCFA(selectedDetail.summary.total_spent_xof, tenant.currency)}
                  </div>
                </div>
                <div className="rounded-md bg-red-50 border border-red-200 p-3.5">
                  <div className="text-xs text-red-600">Dettes</div>
                  <div className="text-lg font-bold text-red-700 tabular-nums mt-0.5">
                    {formatFCFA(selectedDetail.summary.debt_xof, tenant.currency)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const c = selectedDetail.customer;
                    setSelectedDetail(null);
                    onCreateOrderForCustomer(c);
                  }}
                  className={LP_BTN_PRIMARY}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nouvelle commande
                </button>
                <button
                  type="button"
                  onClick={() => handleRegenActivation(selectedDetail.customer)}
                  className={LP_BTN_DARK}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Lien d’activation
                </button>
                <a
                  href={buildWhatsAppDirectUrl(
                    selectedDetail.customer.phone_normalized || selectedDetail.customer.phone,
                    `Bonjour ${selectedDetail.customer.first_name}, ici ${tenant.name}.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => handleToggleStatus(selectedDetail.customer)}
                  className={LP_BTN_SECONDARY}
                >
                  {selectedDetail.customer.status === 'active' ? (
                    <>
                      <UserX className="w-3.5 h-3.5 text-red-600" />
                      Désactiver
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Réactiver
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-md border border-slate-300 bg-slate-50/70 p-4 flex flex-col sm:flex-row items-center gap-5">
                <QrCodeDisplay
                  value={selectedDetail.customer.qr_token || ''}
                  label={selectedDetail.customer.customer_code}
                  sublabel="QR Code opaque sécurisé"
                  size={125}
                  fileName={`qr-${selectedDetail.customer.customer_code}.png`}
                />
                <div className="space-y-2 text-xs text-slate-600">
                  <p className="font-semibold text-slate-900 text-sm">QR Code d’identification rapide</p>
                  <p className="leading-relaxed">
                    Scannez ce code au comptoir pour retrouver immédiatement les commandes de ce client.
                  </p>
                  {confirmRegenQrId === selectedDetail.customer.id ? (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <div className="text-xs font-semibold text-amber-900">
                        Révoquer l’ancien QR Code et en générer un nouveau ?
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRegenQr(selectedDetail.customer.id)}
                          className="rounded-md bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRegenQrId(null)}
                          className={LP_BTN_SECONDARY}
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRegenQrId(selectedDetail.customer.id)}
                      className={LP_BTN_SECONDARY}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Régénérer le QR Code
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Historique des commandes ({selectedDetail.orders.length})
                </h3>
                {selectedDetail.orders.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune commande enregistrée.</p>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDetail.orders.map((o: any) => {
                      const photos = getOrderDepositPhotos(o, tenant);
                      return (
                        <div
                          key={o.id}
                          className="rounded-md border border-slate-300 p-3.5 space-y-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="font-bold font-mono text-slate-900">{o.order_ref}</div>
                              <div className="text-slate-500 mt-0.5 tabular-nums">
                                {formatDateFr(o.deposited_at, true)} · {o.items_count} pcs
                              </div>
                            </div>
                            <div className="text-right tabular-nums">
                              <div className="font-bold text-slate-900">{formatFCFA(o.total_xof, tenant.currency)}</div>
                              {o.balance_xof > 0 && (
                                <div className="text-red-600 font-semibold">
                                  Reste {formatFCFA(o.balance_xof, tenant.currency)}
                                </div>
                              )}
                            </div>
                          </div>
                          {photos.length > 0 && (
                            <div className="flex items-center gap-2 pt-2 border-t border-slate-200 flex-wrap">
                              <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                                <Camera className="w-3 h-3 text-[#EA580C]" />
                                Photos ({photos.length}) :
                              </span>
                              {photos.map((url, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setLightboxPhoto(url)}
                                  className="w-11 h-11 rounded-md overflow-hidden border border-slate-300 hover:border-[#EA580C] transition-colors shrink-0"
                                  title="Voir la photo du dépôt"
                                >
                                  <img src={url} alt={`Dépôt ${idx + 1}`} className="w-full h-full object-cover" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )
        )}
      </LpDrawer>

      {/* Lightbox photo dépôt */}
      <LpModal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title="Photo des vêtements déposés"
        subtitle="Identification visuelle du dépôt client"
        icon={<Camera className="w-5 h-5 text-[#EA580C]" />}
        maxWidth="2xl"
      >
        {lightboxPhoto && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={lightboxPhoto}
              alt="Photo du dépôt"
              className="max-h-[70vh] w-auto rounded-md border border-slate-300 object-contain"
            />
            <div className="flex justify-end w-full">
              <button type="button" onClick={() => setLightboxPhoto(null)} className={LP_BTN_SECONDARY}>
                Fermer
              </button>
            </div>
          </div>
        )}
      </LpModal>
    </div>
  );
};
