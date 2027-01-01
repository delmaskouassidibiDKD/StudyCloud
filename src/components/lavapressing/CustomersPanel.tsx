import React, { useEffect, useState } from 'react';
import {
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
  UserX,
  X,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { buildWhatsAppDirectUrl, formatDateFr, formatFCFA } from './assets';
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
    exportRowsToSpreadsheet(
      customers.map((c) => ({
        Code: c.customer_code,
        Nom: `${c.first_name} ${c.last_name}`.trim(),
        Telephone: c.phone,
        Email: c.email || '',
        Commune: c.commune || '',
        Commandes: c.orders_count || 0,
        Total_Depense_FCFA: c.total_spent_xof || 0,
        Solde_Restant_FCFA: c.debt_xof || 0,
        Statut: c.status === 'active' ? 'Actif' : 'Désactivé',
        Compte_Portail: c.account_status === 'active' ? 'Activé' : 'En attente activation',
      })),
      `clients-${tenant.slug}`,
      'csv'
    );
  };

  return (
    <div className="space-y-5">
      {/* En-tête + Lien Public Autonome (Lien Type 2) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Gestion des clients</h1>
          <p className="text-sm text-slate-500">
            Inscription assistée par lien unique ou inscription autonome via votre portail public.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPublicPortalQr(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <QrCode className="w-4 h-4 text-[#F97316]" />
            QR Code comptoir
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-orange-600 shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            Nouveau client
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="p-1 text-red-600 hover:text-red-900">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bandeau Portail public d'inscription client */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-orange-50 text-[#EA580C] flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900">Portail public d’inscription client</div>
            <div className="text-xs font-mono text-[#EA580C] break-all mt-0.5">{publicPortalUrl}</div>
            <p className="text-xs text-slate-500 mt-0.5">
              Partagez ce lien ou affichez son QR Code au comptoir : vos clients créent leur compte et suivent leurs vêtements directement.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => copyText(publicPortalUrl, 'portal')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {copiedKey === 'portal' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'portal' ? 'Copié' : 'Copier le lien'}
          </button>
          <a
            href={publicPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Ouvrir
          </a>
        </div>
      </div>

      {/* Filtres */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, téléphone, code client..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white"
        >
          <option value="">Tous les statuts</option>
          <option value="active">Actifs</option>
          <option value="inactive">Désactivés</option>
        </select>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={debtOnly}
            onChange={(e) => setDebtOnly(e.target.checked)}
            className="rounded border-slate-300 text-[#F97316]"
          />
          Clients avec dettes uniquement
        </label>
        <button
          type="button"
          onClick={load}
          className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
          title="Actualiser"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Tableau des clients */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Téléphone</th>
                <th className="py-3 px-4">Commandes</th>
                <th className="py-3 px-4">Total dépensé</th>
                <th className="py-3 px-4">Solde restant</th>
                <th className="py-3 px-4">Espace client</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    {loading ? 'Chargement des clients...' : 'Aucun client enregistré pour le moment.'}
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openFiche(c.id)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#111827] text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {(c.first_name[0] || 'C').toUpperCase()}
                          {(c.last_name?.[0] || '').toUpperCase()}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900 group-hover:text-[#F97316]">
                            {c.first_name} {c.last_name}
                          </div>
                          <div className="text-xs text-slate-400 font-mono">{c.customer_code}</div>
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{c.phone}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{c.orders_count || 0}</td>
                    <td className="py-3 px-4 font-medium text-slate-800">
                      {formatFCFA(c.total_spent_xof || 0, tenant.currency)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold ${
                          Number(c.debt_xof || 0) > 0 ? 'text-red-600' : 'text-emerald-600'
                        }`}
                      >
                        {formatFCFA(c.debt_xof || 0, tenant.currency)}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          c.account_status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {c.account_status === 'active' ? 'Activé' : 'En attente'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCreateOrderForCustomer(c)}
                          className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-xs font-semibold text-[#F97316] hover:bg-orange-100"
                        >
                          + Dépôt
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenActivation(c)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          title="Générer un lien d'activation unique"
                        >
                          Lien
                        </button>
                        <button
                          type="button"
                          onClick={() => openFiche(c.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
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
      </div>

      {/* Modal Création Client */}
      {showCreate && (
        <div
          className="fixed inset-0 z-[9990] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCreate(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#111827] px-5 py-4 flex items-center justify-between text-white">
              <div>
                <h3 className="text-base font-bold">Inscrire un nouveau client</h3>
                <p className="text-xs text-slate-400">
                  Un identifiant, un QR Code opaque et un lien d’activation sécurisé seront générés automatiquement.
                </p>
              </div>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Prénom *</label>
                  <input
                    required
                    type="text"
                    value={form.first_name}
                    onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="Ex : Kouassi"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nom</label>
                  <input
                    type="text"
                    value={form.last_name}
                    onChange={(e) => setForm({ ...form, last_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="Ex : Yao"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Téléphone *</label>
                  <input
                    required
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="Ex : 07 01 02 03 04"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail (facultatif)</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="client@email.com"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Commune</label>
                  <input
                    type="text"
                    value={form.commune}
                    onChange={(e) => setForm({ ...form, commune: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="Ex : Cocody"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Quartier</label>
                  <input
                    type="text"
                    value={form.quartier}
                    onChange={(e) => setForm({ ...form, quartier: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    placeholder="Ex : Angré 8e tranche"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Adresse complète</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes internes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  placeholder="Préférences de repassage, allergies, horaires..."
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={form.notification_consent}
                  onChange={(e) => setForm({ ...form, notification_consent: e.target.checked })}
                />
                Le client accepte les notifications (e-mail / WhatsApp) lorsque ses vêtements sont prêts.
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#F97316] px-5 py-2 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {saving ? 'Enregistrement...' : 'Créer le compte & générer le lien'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Lien d'activation unique généré (LIEN TYPE 1) */}
      {createdLinkModal && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCreatedLinkModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  Lien d’activation personnel (usage unique • 72h)
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  {createdLinkModal.customer.first_name} {createdLinkModal.customer.last_name}
                </h3>
                <p className="text-xs text-slate-500">
                  En ouvrant ce lien, le client n’a qu’à définir son mot de passe personnel : ses informations sont déjà enregistrées.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreatedLinkModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs font-mono break-all text-slate-800">
              {createdLinkModal.activation_link}
            </div>

            <div className="flex justify-center py-1">
              <QrCodeDisplay
                value={createdLinkModal.activation_link}
                label="Scanner pour activer l’espace client"
                sublabel={`${createdLinkModal.customer.customer_code} • Valable 72h`}
                size={150}
                fileName={`activation-${createdLinkModal.customer.customer_code}.png`}
              />
            </div>

            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => copyText(createdLinkModal.activation_link, 'act')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white"
              >
                {copiedKey === 'act' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copiedKey === 'act' ? 'Lien copié' : 'Copier le lien'}
              </button>
              {createdLinkModal.whatsapp_url && (
                <a
                  href={createdLinkModal.whatsapp_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="w-4 h-4" />
                  Envoyer par WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  const cust = createdLinkModal.customer;
                  setCreatedLinkModal(null);
                  onCreateOrderForCustomer(cust);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white"
              >
                <Plus className="w-4 h-4" />
                Créer une commande
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal QR Code Comptoir (Lien public autonome) */}
      {showPublicPortalQr && (
        <div
          className="fixed inset-0 z-[9995] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowPublicPortalQr(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-slate-900">QR Code d’accueil comptoir</h3>
            <p className="text-xs text-slate-500">
              Imprimez et placez ce QR Code à votre comptoir : vos clients le scannent pour créer leur compte ou suivre leurs vêtements.
            </p>
            <QrCodeDisplay
              value={publicPortalUrl}
              label={tenant.name}
              sublabel={publicPortalUrl}
              size={200}
              fileName={`qr-comptoir-${tenant.slug}.png`}
            />
            <button
              type="button"
              onClick={() => setShowPublicPortalQr(false)}
              className="w-full rounded-xl bg-slate-100 py-2.5 text-xs font-semibold text-slate-700"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Drawer Fiche Client Complète */}
      {(selectedDetail || loadingDetail) && (
        <div
          className="fixed inset-0 z-[9990] bg-slate-950/55 backdrop-blur-sm flex justify-end"
          onClick={() => setSelectedDetail(null)}
        >
          <div
            className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {loadingDetail ? (
              <div className="py-20 text-center text-sm text-slate-500">Chargement de la fiche client...</div>
            ) : (
              selectedDetail && (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#F97316]">
                        {selectedDetail.customer.customer_code}
                      </span>
                      <h2 className="text-xl font-bold text-slate-900">
                        {selectedDetail.customer.first_name} {selectedDetail.customer.last_name}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {selectedDetail.customer.phone}
                        {selectedDetail.customer.email ? ` • ${selectedDetail.customer.email}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedDetail(null)}
                      className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Résumé financier client */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      <div className="text-xs text-slate-500">Commandes</div>
                      <div className="text-lg font-bold text-slate-900">{selectedDetail.summary.orders_count}</div>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                      <div className="text-xs text-slate-500">Total dépensé</div>
                      <div className="text-lg font-bold text-slate-900">
                        {formatFCFA(selectedDetail.summary.total_spent_xof, tenant.currency)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-red-50/70 border border-red-200 p-3.5">
                      <div className="text-xs text-red-600">Dettes</div>
                      <div className="text-lg font-bold text-red-700">
                        {formatFCFA(selectedDetail.summary.debt_xof, tenant.currency)}
                      </div>
                    </div>
                  </div>

                  {/* Actions fiche client */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const c = selectedDetail.customer;
                        setSelectedDetail(null);
                        onCreateOrderForCustomer(c);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Nouvelle commande
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenActivation(selectedDetail.customer)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Générer lien d’activation
                    </button>
                    <a
                      href={buildWhatsAppDirectUrl(
                        selectedDetail.customer.phone_normalized || selectedDetail.customer.phone,
                        `Bonjour ${selectedDetail.customer.first_name}, ici ${tenant.name}.`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(selectedDetail.customer)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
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

                  {/* QR Code personnel opaque */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row items-center gap-5">
                    <QrCodeDisplay
                      value={selectedDetail.customer.qr_token || ''}
                      label={selectedDetail.customer.customer_code}
                      sublabel="QR Code opaque sécurisé"
                      size={130}
                      fileName={`qr-${selectedDetail.customer.customer_code}.png`}
                    />
                    <div className="space-y-2 text-xs text-slate-600">
                      <p className="font-semibold text-slate-900 text-sm">QR Code d’identification rapide</p>
                      <p>
                        Ce QR Code ne contient aucune donnée personnelle en clair. Scannez-le au comptoir pour retrouver immédiatement les commandes de ce client.
                      </p>
                      {confirmRegenQrId === selectedDetail.customer.id ? (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 space-y-2">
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
                              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Annuler
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRegenQrId(selectedDetail.customer.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Régénérer un nouveau QR Code
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Historique des commandes */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Historique des commandes ({selectedDetail.orders.length})
                    </h3>
                    {selectedDetail.orders.length === 0 ? (
                      <p className="text-xs text-slate-500">Aucune commande enregistrée.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedDetail.orders.map((o: any) => (
                          <div
                            key={o.id}
                            className="rounded-lg border border-slate-200 p-3 flex items-center justify-between text-xs"
                          >
                            <div>
                              <div className="font-bold text-slate-900">{o.order_ref}</div>
                              <div className="text-slate-500">
                                {formatDateFr(o.deposited_at, true)} • {o.items_count} pcs
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-slate-900">{formatFCFA(o.total_xof, tenant.currency)}</div>
                              {o.balance_xof > 0 && (
                                <div className="text-red-600 font-semibold">
                                  Reste {formatFCFA(o.balance_xof, tenant.currency)}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};
