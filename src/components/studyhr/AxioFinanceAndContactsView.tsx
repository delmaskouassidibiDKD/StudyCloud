import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Mail,
  Paperclip,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import {
  EmptyState,
  Field,
  HrModal,
  KpiCard,
  Panel,
  SectionHeader,
  StatusBadge,
  btnPrimary,
  btnSecondary,
  fileToBase64DataUrl,
  formatCurrency,
  formatDateFr,
  inputCls,
  buildPrintHeaderHtml,
  escapeHtml,
  openPrintHtml,
} from './StudyHrUi';
import type {
  AxioBusinessContact,
  AxioCommercialDeal,
  AxioFinanceEntry,
  StudyHrDocument,
  StudyHrWorkspacePayload,
} from './types';

const EXPENSE_CATEGORIES = [
  'Loyer & Charges',
  'Électricité / Eau / Internet',
  'Fournitures & Matériel',
  'Achats / Stock',
  'Salaires',
  'Déplacements & Carburant',
  'Impôts & Taxes',
  'Prestation / Maintenance',
  'Autre dépense',
];

const INCOME_CATEGORIES = [
  'Vente / Prestation',
  'Encaissement client',
  'Apport / Financement',
  'Remboursement',
  'Autre entrée',
];

const PAYMENT_METHODS = ['Espèces', 'Virement bancaire', 'Mobile Money', 'Chèque', 'Carte bancaire'];

// ============================================================================
// 1. CAISSE, DÉPENSES & REÇUS
// ============================================================================

interface AxioCashflowViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onPreviewDocument: (doc: StudyHrDocument) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioCashflowView: React.FC<AxioCashflowViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onPreviewDocument,
  onNotify,
}) => {
  const currency = workspace.organization.currency || 'XOF';
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);

  const [monthFilter, setMonthFilter] = useState(todayStr.slice(0, 7));
  const [kindFilter, setKindFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AxioFinanceEntry | null>(null);
  const [saving, setSaving] = useState(false);

  const [kind, setKind] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState(todayStr);
  const [paymentMethod, setPaymentMethod] = useState('Espèces');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const entries = workspace.financeEntries || [];
  const docById = useMemo(() => new Map(workspace.documents.map((d) => [d.id, d])), [workspace.documents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (monthFilter && !String(e.entryDate || '').startsWith(monthFilter)) return false;
      if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
      if (!q) return true;
      return `${e.title} ${e.category} ${e.paymentMethod} ${e.notes}`.toLowerCase().includes(q);
    });
  }, [entries, monthFilter, kindFilter, search]);

  const stats = useMemo(() => {
    const monthIn = filtered.filter((e) => e.kind === 'income').reduce((s, e) => s + Number(e.amount || 0), 0);
    const monthOut = filtered.filter((e) => e.kind === 'expense').reduce((s, e) => s + Number(e.amount || 0), 0);
    const globalIn = entries.filter((e) => e.kind === 'income').reduce((s, e) => s + Number(e.amount || 0), 0);
    const globalOut = entries.filter((e) => e.kind === 'expense').reduce((s, e) => s + Number(e.amount || 0), 0);
    return { monthIn, monthOut, monthNet: monthIn - monthOut, globalBalance: globalIn - globalOut };
  }, [filtered, entries]);

  const openCreate = (defaultKind: 'income' | 'expense') => {
    setEditing(null);
    setKind(defaultKind);
    setCategory(defaultKind === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setTitle('');
    setAmount('');
    setEntryDate(todayStr);
    setPaymentMethod('Espèces');
    setNotes('');
    setReceiptFile(null);
    setModalOpen(true);
  };

  const openEdit = (entry: AxioFinanceEntry) => {
    setEditing(entry);
    setKind(entry.kind);
    setCategory(entry.category);
    setTitle(entry.title);
    setAmount(String(entry.amount));
    setEntryDate(entry.entryDate);
    setPaymentMethod(entry.paymentMethod || 'Espèces');
    setNotes(entry.notes || '');
    setReceiptFile(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Number(amount);
    if (!title.trim() || !Number.isFinite(numAmount) || numAmount <= 0) {
      onNotify('Libellé et montant positif obligatoires.', 'error');
      return;
    }
    setSaving(true);
    try {
      let documentId: string | null = editing?.documentId || null;
      if (receiptFile) {
        const dataUrl = await fileToBase64DataUrl(receiptFile);
        const uploaded = await studyHrApi.uploadDocument(tenantId, {
          employeeId: null,
          title: `Reçu — ${title.trim()} (${entryDate})`,
          category: 'Reçus & Factures',
          classification: 'standard',
          fileName: receiptFile.name,
          mimeType: receiptFile.type || 'application/octet-stream',
          dataUrl,
        });
        documentId = uploaded.id;
      }

      const payload = {
        kind,
        category,
        title: title.trim(),
        amount: numAmount,
        currency,
        entryDate,
        paymentMethod,
        documentId,
        notes: notes.trim(),
      };
      if (editing) {
        await studyHrApi.updateFinanceEntry(tenantId, editing.id, payload);
        onNotify('Écriture mise à jour.');
      } else {
        await studyHrApi.createFinanceEntry(tenantId, payload);
        onNotify(receiptFile ? 'Mouvement et reçu enregistrés.' : 'Mouvement enregistré en caisse.');
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de l’enregistrement.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const printCashReport = () => {
    const html = `
      ${buildPrintHeaderHtml(
        workspace.organization,
        `Journal de Caisse — ${monthFilter || 'Toutes périodes'}`,
        `${workspace.organization.name} · ${filtered.length} mouvement(s) · Solde global: ${formatCurrency(stats.globalBalance, currency)}`
      )}
      <table>
        <thead><tr><th>Date</th><th>Type</th><th>Catégorie</th><th>Libellé</th><th>Mode</th><th class="num">Montant</th></tr></thead>
        <tbody>
          ${filtered
            .map(
              (f) =>
                `<tr><td>${escapeHtml(formatDateFr(f.entryDate))}</td><td>${f.kind === 'income' ? 'Entrée' : 'Sortie'}</td><td>${escapeHtml(f.category)}</td><td>${escapeHtml(f.title)}</td><td>${escapeHtml(f.paymentMethod)}</td><td class="num">${f.kind === 'income' ? '+' : '-'} ${escapeHtml(formatCurrency(f.amount, f.currency || currency))}</td></tr>`
            )
            .join('')}
          <tr class="total"><td colspan="5">SOLDE DE LA PÉRIODE (Entrées ${escapeHtml(formatCurrency(stats.monthIn, currency))} / Sorties ${escapeHtml(formatCurrency(stats.monthOut, currency))})</td><td class="num">${escapeHtml(formatCurrency(stats.monthNet, currency))}</td></tr>
        </tbody>
      </table>
    `;
    openPrintHtml(`Caisse_${monthFilter || 'global'}`, html);
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Caisse, Dépenses & Reçus"
        subtitle="Suivez les entrées et sorties de la société et archivez directement vos reçus et factures"
        actions={
          <>
            <button type="button" onClick={printCashReport} disabled={filtered.length === 0} className={btnSecondary}>
              <Printer className="w-3.5 h-3.5" />
              Imprimer le journal
            </button>
            <button type="button" onClick={() => openCreate('income')} className={btnSecondary}>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#15803D]" />
              Nouvelle entrée
            </button>
            <button type="button" onClick={() => openCreate('expense')} className={btnPrimary}>
              <ArrowDownRight className="w-3.5 h-3.5" />
              Nouvelle dépense
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <KpiCard label="Solde global caisse" value={formatCurrency(stats.globalBalance, currency)} tone={stats.globalBalance < 0 ? 'error' : 'success'} icon={<Wallet className="w-4 h-4" />} />
        <KpiCard label={`Entrées (${monthFilter || 'tout'})`} value={formatCurrency(stats.monthIn, currency)} tone="success" />
        <KpiCard label={`Sorties (${monthFilter || 'tout'})`} value={formatCurrency(stats.monthOut, currency)} tone="gold" />
        <KpiCard label="Résultat période" value={formatCurrency(stats.monthNet, currency)} tone={stats.monthNet < 0 ? 'error' : 'default'} />
      </div>

      <Panel noPadding>
        <div className="p-3.5 border-b border-[#EFECE4] dark:border-[#1E2B38] flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#8B95A1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer par libellé, catégorie, note..."
              className={`${inputCls} pl-8`}
            />
          </div>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className={`${inputCls} w-40`}
          />
          {monthFilter && (
            <button type="button" onClick={() => setMonthFilter('')} className={btnSecondary}>
              Toutes dates
            </button>
          )}
          <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as any)} className={`${inputCls} w-36`}>
            <option value="all">Tous flux</option>
            <option value="income">Entrées</option>
            <option value="expense">Sorties</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Wallet className="w-6 h-6" />}
            title="Aucune écriture sur cette période"
            description="Enregistrez une dépense ou un encaissement et joignez le reçu correspondant en un clic."
            action={
              <button type="button" onClick={() => openCreate('expense')} className={btnPrimary}>
                Ajouter une dépense
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.05em] border-b border-[#EFECE4] dark:border-[#1E2B38]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Libellé & Catégorie</th>
                  <th className="px-4 py-3 font-semibold">Mode</th>
                  <th className="px-4 py-3 font-semibold">Reçu</th>
                  <th className="px-4 py-3 font-semibold text-right">Montant</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                {filtered.map((f) => {
                  const linkedDoc = f.documentId ? docById.get(f.documentId) : null;
                  return (
                    <tr key={f.id} className="hover:bg-[#FAF9F5] dark:hover:bg-[#192532]/60">
                      <td className="px-4 py-3 tabular-nums text-[#6E7781] dark:text-[#8B9BB0] whitespace-nowrap">
                        {formatDateFr(f.entryDate)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#14181F] dark:text-[#F2F5F8]">{f.title}</div>
                        <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                          {f.category}
                          {f.notes ? ` · ${f.notes}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#6E7781] dark:text-[#8B9BB0] whitespace-nowrap">
                        {f.paymentMethod}
                      </td>
                      <td className="px-4 py-3">
                        {linkedDoc ? (
                          <button
                            type="button"
                            onClick={() => onPreviewDocument(linkedDoc)}
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16242E] dark:text-[#D6A75E] hover:underline whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Voir le reçu
                          </button>
                        ) : (
                          <span className="text-[12px] text-[#9CA3AF] dark:text-[#5D6E80]">—</span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold tabular-nums whitespace-nowrap ${
                          f.kind === 'income'
                            ? 'text-[#15803D] dark:text-[#34D399]'
                            : 'text-[#14181F] dark:text-[#F2F5F8]'
                        }`}
                      >
                        {f.kind === 'income' ? '+' : '-'}
                        {formatCurrency(f.amount, f.currency || currency)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(f)}
                            className="p-1.5 rounded-lg text-[#6E7781] hover:bg-[#F4F3EE] dark:hover:bg-[#1E2B38]"
                            title="Modifier"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await studyHrApi.deleteFinanceEntry(tenantId, f.id);
                              await onRefresh();
                              onNotify('Écriture supprimée.');
                            }}
                            className="p-1.5 rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1619]"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <HrModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Modifier le mouvement' : kind === 'income' ? 'Nouvelle entrée en caisse' : 'Nouvelle dépense'}
        subtitle="Archivez la dépense et joignez la photo ou le PDF du reçu"
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#F4F3EE] dark:bg-[#0F1720]">
            <button
              type="button"
              onClick={() => {
                setKind('expense');
                setCategory(EXPENSE_CATEGORIES[0]);
              }}
              className={`py-2 rounded-md text-[12.5px] font-semibold transition-colors ${
                kind === 'expense'
                  ? 'bg-white dark:bg-[#192532] text-[#14181F] dark:text-[#F2F5F8] shadow-xs'
                  : 'text-[#6E7781] dark:text-[#8B9BB0]'
              }`}
            >
              Sortie / Dépense
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('income');
                setCategory(INCOME_CATEGORIES[0]);
              }}
              className={`py-2 rounded-md text-[12.5px] font-semibold transition-colors ${
                kind === 'income'
                  ? 'bg-white dark:bg-[#192532] text-[#15803D] dark:text-[#34D399] shadow-xs'
                  : 'text-[#6E7781] dark:text-[#8B9BB0]'
              }`}
            >
              Entrée / Encaissement
            </button>
          </div>

          <Field label="Libellé" required>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Facture CIE, Loyer bureau, Achat fournitures..." required className={inputCls} />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={`Montant (${currency})`} required>
              <input type="number" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Date" required>
              <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Catégorie">
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {(kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Mode de règlement">
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Joindre un reçu / justificatif (Photo ou PDF)" hint="Le reçu sera automatiquement archivé dans le Coffre-fort Documents">
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-[#D5D1C5] dark:border-[#2C3E52] bg-[#FAF9F5] dark:bg-[#0F1720] cursor-pointer text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0] hover:border-[#16242E] dark:hover:border-[#D6A75E]">
              <Paperclip className="w-4 h-4 shrink-0" />
              <span className="truncate">{receiptFile ? receiptFile.name : 'Sélectionner une image ou un PDF...'}</span>
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                className="hidden"
                onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
              />
            </label>
          </Field>

          <Field label="Notes (optionnel)">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};

// ============================================================================
// 2. CLIENTS, FOURNISSEURS & SUIVI COMMERCIAL
// ============================================================================

interface AxioContactsViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioContactsView: React.FC<AxioContactsViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onNotify,
}) => {
  const currency = workspace.organization.currency || 'XOF';
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);

  const [tab, setTab] = useState<'client' | 'supplier'>('client');
  const [search, setSearch] = useState('');
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<AxioBusinessContact | null>(null);
  const [savingContact, setSavingContact] = useState(false);

  const [cName, setCName] = useState('');
  const [cCompany, setCCompany] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cCategory, setCCategory] = useState('');
  const [cNotes, setCNotes] = useState('');

  const [dealModalOpen, setDealModalOpen] = useState(false);
  const [savingDeal, setSavingDeal] = useState(false);
  const [dKind, setDKind] = useState<'invoice' | 'quote' | 'order'>('invoice');
  const [dRef, setDRef] = useState('');
  const [dTitle, setDTitle] = useState('');
  const [dTotal, setDTotal] = useState('');
  const [dPaid, setDPaid] = useState('0');
  const [dDue, setDDue] = useState('');

  const contacts = workspace.businessContacts || [];
  const deals = workspace.commercialDeals || [];

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (c.kind !== tab) return false;
      if (!q) return true;
      return `${c.name} ${c.companyName} ${c.phone} ${c.email} ${c.category}`.toLowerCase().includes(q);
    });
  }, [contacts, tab, search]);

  const activeContact = useMemo(() => {
    if (selectedContactId) {
      const f = filteredContacts.find((c) => c.id === selectedContactId);
      if (f) return f;
    }
    return filteredContacts[0] || null;
  }, [filteredContacts, selectedContactId]);

  const contactDeals = useMemo(
    () => (activeContact ? deals.filter((d) => d.contactId === activeContact.id) : []),
    [deals, activeContact]
  );

  const receivableTotal = useMemo(
    () =>
      deals
        .filter((d) => {
          const c = contacts.find((x) => x.id === d.contactId);
          return c?.kind === 'client' && d.status !== 'paid';
        })
        .reduce((s, d) => s + Math.max(0, d.totalAmount - d.paidAmount), 0),
    [deals, contacts]
  );

  const payableTotal = useMemo(
    () =>
      deals
        .filter((d) => {
          const c = contacts.find((x) => x.id === d.contactId);
          return c?.kind === 'supplier' && d.status !== 'paid';
        })
        .reduce((s, d) => s + Math.max(0, d.totalAmount - d.paidAmount), 0),
    [deals, contacts]
  );

  const openCreateContact = () => {
    setEditingContact(null);
    setCName('');
    setCCompany('');
    setCPhone('');
    setCEmail('');
    setCAddress('');
    setCCategory('');
    setCNotes('');
    setContactModalOpen(true);
  };

  const openEditContact = (c: AxioBusinessContact) => {
    setEditingContact(c);
    setCName(c.name);
    setCCompany(c.companyName);
    setCPhone(c.phone);
    setCEmail(c.email);
    setCAddress(c.address);
    setCCategory(c.category);
    setCNotes(c.notes);
    setContactModalOpen(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;
    setSavingContact(true);
    try {
      const payload = {
        kind: editingContact ? editingContact.kind : tab,
        name: cName.trim(),
        companyName: cCompany.trim(),
        phone: cPhone.trim(),
        email: cEmail.trim(),
        address: cAddress.trim(),
        category: cCategory.trim(),
        notes: cNotes.trim(),
      };
      if (editingContact) {
        await studyHrApi.updateBusinessContact(tenantId, editingContact.id, payload);
        onNotify('Contact mis à jour.');
      } else {
        const res = await studyHrApi.createBusinessContact(tenantId, payload);
        setSelectedContactId(res.id);
        onNotify(tab === 'client' ? 'Client ajouté.' : 'Fournisseur ajouté.');
      }
      setContactModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Erreur enregistrement.', 'error');
    } finally {
      setSavingContact(false);
    }
  };

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !dTitle.trim()) return;
    setSavingDeal(true);
    try {
      await studyHrApi.createCommercialDeal(tenantId, {
        contactId: activeContact.id,
        kind: dKind,
        reference: dRef.trim(),
        title: dTitle.trim(),
        totalAmount: Number(dTotal) || 0,
        paidAmount: Number(dPaid) || 0,
        currency,
        issueDate: todayStr,
        dueDate: dDue,
      });
      setDealModalOpen(false);
      setDRef('');
      setDTitle('');
      setDTotal('');
      setDPaid('0');
      setDDue('');
      await onRefresh();
      onNotify('Opération enregistrée.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur création opération.', 'error');
    } finally {
      setSavingDeal(false);
    }
  };

  const handleSettleDealInCashflow = async (deal: AxioCommercialDeal) => {
    if (!activeContact) return;
    const remaining = Math.max(0, deal.totalAmount - deal.paidAmount);
    if (remaining <= 0) return;
    try {
      await studyHrApi.updateCommercialDeal(tenantId, deal.id, {
        paidAmount: deal.totalAmount,
        status: 'paid',
      });
      await studyHrApi.createFinanceEntry(tenantId, {
        kind: activeContact.kind === 'client' ? 'income' : 'expense',
        category: activeContact.kind === 'client' ? 'Encaissement client' : 'Achats / Stock',
        title: `${activeContact.kind === 'client' ? 'Règlement' : 'Paiement'} ${deal.title} — ${activeContact.name}`,
        amount: remaining,
        currency: deal.currency || currency,
        entryDate: todayStr,
        paymentMethod: 'Virement / Espèces',
        contactId: activeContact.id,
      });
      await onRefresh();
      onNotify(
        activeContact.kind === 'client'
          ? 'Facture soldée et encaissée en caisse.'
          : 'Facture fournisseur réglée et enregistrée en caisse.'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors du règlement.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Clients & Fournisseurs"
        subtitle="Répertoire commercial interne, factures, devis et règlements liés à votre caisse"
        actions={
          <button type="button" onClick={openCreateContact} className={btnPrimary}>
            <Plus className="w-3.5 h-3.5" />
            {tab === 'client' ? 'Nouveau client' : 'Nouveau fournisseur'}
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <KpiCard
          label="Répertoire"
          value={`${contacts.filter((c) => c.kind === 'client').length} / ${contacts.filter((c) => c.kind === 'supplier').length}`}
          hint="Clients / Fournisseurs"
          icon={<Building2 className="w-4 h-4" />}
        />
        <KpiCard label="À encaisser (Clients)" value={formatCurrency(receivableTotal, currency)} tone="success" />
        <KpiCard label="À régler (Fournisseurs)" value={formatCurrency(payableTotal, currency)} tone={payableTotal > 0 ? 'warning' : 'default'} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Panel className="lg:col-span-4" noPadding>
          <div className="p-3.5 border-b border-[#EFECE4] dark:border-[#1E2B38] space-y-2.5">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F3EE] dark:bg-[#0F1720]">
              <button
                type="button"
                onClick={() => {
                  setTab('client');
                  setSelectedContactId(null);
                }}
                className={`py-1.5 rounded-md text-[12px] font-semibold transition-colors ${
                  tab === 'client'
                    ? 'bg-white dark:bg-[#192532] text-[#14181F] dark:text-[#F2F5F8] shadow-xs'
                    : 'text-[#6E7781] dark:text-[#8B9BB0]'
                }`}
              >
                Clients ({contacts.filter((c) => c.kind === 'client').length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('supplier');
                  setSelectedContactId(null);
                }}
                className={`py-1.5 rounded-md text-[12px] font-semibold transition-colors ${
                  tab === 'supplier'
                    ? 'bg-white dark:bg-[#192532] text-[#14181F] dark:text-[#F2F5F8] shadow-xs'
                    : 'text-[#6E7781] dark:text-[#8B9BB0]'
                }`}
              >
                Fournisseurs ({contacts.filter((c) => c.kind === 'supplier').length})
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8B95A1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher..."
                className={`${inputCls} pl-8`}
              />
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
            {filteredContacts.length === 0 ? (
              <EmptyState
                icon={<Building2 className="w-5 h-5" />}
                title={tab === 'client' ? 'Aucun client' : 'Aucun fournisseur'}
                action={
                  <button type="button" onClick={openCreateContact} className={btnPrimary}>
                    Ajouter
                  </button>
                }
              />
            ) : (
              filteredContacts.map((c) => {
                const isSel = activeContact?.id === c.id;
                const dueAmt = deals
                  .filter((d) => d.contactId === c.id && d.status !== 'paid')
                  .reduce((s, d) => s + Math.max(0, d.totalAmount - d.paidAmount), 0);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedContactId(c.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      isSel ? 'bg-[#F4F3EE] dark:bg-[#1B2A38]' : 'hover:bg-[#FAF9F5] dark:hover:bg-[#182430]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
                        {c.name}
                      </span>
                      {dueAmt > 0 && (
                        <span className="text-[11.5px] font-semibold tabular-nums text-[#B45309] dark:text-[#FBBF24] shrink-0">
                          {formatCurrency(dueAmt, currency)}
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] truncate mt-0.5">
                      {c.companyName || c.category || c.phone || 'Contact'}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Panel>

        <div className="lg:col-span-8">
          {!activeContact ? (
            <Panel>
              <EmptyState
                icon={<Building2 className="w-6 h-6" />}
                title="Sélectionnez un contact"
                description="Consultez ses coordonnées et gérez ses devis, factures et commandes."
              />
            </Panel>
          ) : (
            <Panel noPadding>
              <div className="p-5 border-b border-[#EFECE4] dark:border-[#1E2B38] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[18px] font-bold text-[#14181F] dark:text-[#F2F5F8] truncate">
                      {activeContact.name}
                    </h2>
                    <StatusBadge label={activeContact.kind === 'client' ? 'Client' : 'Fournisseur'} tone={activeContact.kind === 'client' ? 'info' : 'violet'} />
                  </div>
                  {activeContact.companyName && (
                    <div className="text-[13px] text-[#6E7781] dark:text-[#8B9BB0]">{activeContact.companyName}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-2">
                    {activeContact.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" />
                        {activeContact.phone}
                      </span>
                    )}
                    {activeContact.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3.5 h-3.5" />
                        {activeContact.email}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={() => setDealModalOpen(true)} className={btnPrimary}>
                    <Plus className="w-3.5 h-3.5" />
                    Nouvelle facture / devis
                  </button>
                  <button type="button" onClick={() => openEditContact(activeContact)} className={btnSecondary}>
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await studyHrApi.deleteBusinessContact(tenantId, activeContact.id);
                      setSelectedContactId(null);
                      await onRefresh();
                      onNotify('Contact supprimé.');
                    }}
                    className="p-2 rounded-lg text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1619]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-5">
                {contactDeals.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="w-5 h-5" />}
                    title="Aucune opération enregistrée"
                    description="Ajoutez une facture, un devis ou une commande pour suivre les paiements."
                    action={
                      <button type="button" onClick={() => setDealModalOpen(true)} className={btnSecondary}>
                        Ajouter une opération
                      </button>
                    }
                  />
                ) : (
                  <div className="overflow-x-auto border border-[#EFECE4] dark:border-[#1E2B38] rounded-lg">
                    <table className="w-full text-left text-[12.5px]">
                      <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.04em]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Opération</th>
                          <th className="px-3.5 py-2.5 font-semibold">Échéance</th>
                          <th className="px-3.5 py-2.5 font-semibold text-right">Total</th>
                          <th className="px-3.5 py-2.5 font-semibold text-right">Reste</th>
                          <th className="px-3.5 py-2.5 font-semibold">Statut</th>
                          <th className="px-3.5 py-2.5 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                        {contactDeals.map((d) => {
                          const rem = Math.max(0, d.totalAmount - d.paidAmount);
                          const isOverdue = d.status !== 'paid' && d.dueDate && d.dueDate < todayStr;
                          return (
                            <tr key={d.id}>
                              <td className="px-3.5 py-2.5">
                                <div className="font-semibold text-[#14181F] dark:text-[#F2F5F8]">{d.title}</div>
                                <div className="text-[11px] text-[#6E7781] dark:text-[#8B9BB0]">
                                  {d.kind === 'quote' ? 'Devis' : d.kind === 'order' ? 'Commande' : 'Facture'}
                                  {d.reference ? ` · ${d.reference}` : ''}
                                </div>
                              </td>
                              <td className="px-3.5 py-2.5 tabular-nums text-[#6E7781] dark:text-[#8B9BB0]">
                                {formatDateFr(d.dueDate || d.issueDate)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums font-medium text-[#14181F] dark:text-[#F2F5F8]">
                                {formatCurrency(d.totalAmount, d.currency || currency)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                                {formatCurrency(rem, d.currency || currency)}
                              </td>
                              <td className="px-3.5 py-2.5">
                                <StatusBadge
                                  label={d.status === 'paid' ? 'Payé' : isOverdue ? 'En retard' : d.status === 'partial' ? 'Partiel' : 'En attente'}
                                  tone={d.status === 'paid' ? 'success' : isOverdue ? 'error' : 'warning'}
                                />
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {d.status !== 'paid' && (
                                    <button
                                      type="button"
                                      onClick={() => handleSettleDealInCashflow(d)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EAF5EE] dark:bg-[#153324] text-[#15803D] dark:text-[#34D399] text-[11.5px] font-semibold whitespace-nowrap"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {activeContact.kind === 'client' ? 'Encaisser' : 'Payer'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await studyHrApi.deleteCommercialDeal(tenantId, d.id);
                                      await onRefresh();
                                      onNotify('Opération supprimée.');
                                    }}
                                    className="p-1 text-[#B91C1C] dark:text-[#FCA5A5] hover:underline"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>

      {/* Contact Modal */}
      <HrModal
        open={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        title={editingContact ? 'Modifier le contact' : tab === 'client' ? 'Nouveau client' : 'Nouveau fournisseur'}
        size="md"
      >
        <form onSubmit={handleSaveContact} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nom / Interlocuteur" required>
              <input value={cName} onChange={(e) => setCName(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Société / Raison sociale">
              <input value={cCompany} onChange={(e) => setCCompany(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Téléphone">
              <input value={cPhone} onChange={(e) => setCPhone(e.target.value)} className={inputCls} />
            </Field>
            <Field label="E-mail">
              <input type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Catégorie / Secteur">
            <input value={cCategory} onChange={(e) => setCCategory(e.target.value)} placeholder="Ex: Matériaux, Informatique, B2B..." className={inputCls} />
          </Field>
          <Field label="Adresse">
            <input value={cAddress} onChange={(e) => setCAddress(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Notes">
            <textarea rows={2} value={cNotes} onChange={(e) => setCNotes(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setContactModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={savingContact} className={btnPrimary}>
              {savingContact ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>

      {/* Commercial Deal Modal */}
      <HrModal
        open={dealModalOpen}
        onClose={() => setDealModalOpen(false)}
        title="Nouvelle opération commerciale"
        subtitle={activeContact ? activeContact.name : undefined}
        size="md"
      >
        <form onSubmit={handleCreateDeal} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select value={dKind} onChange={(e) => setDKind(e.target.value as any)} className={inputCls}>
                <option value="invoice">Facture</option>
                <option value="quote">Devis</option>
                <option value="order">Commande</option>
              </select>
            </Field>
            <Field label="Référence (optionnel)">
              <input value={dRef} onChange={(e) => setDRef(e.target.value)} placeholder="FAC-2026-01" className={inputCls} />
            </Field>
          </div>
          <Field label="Intitulé" required>
            <input value={dTitle} onChange={(e) => setDTitle(e.target.value)} required placeholder="Ex: Livraison matériel bureau" className={inputCls} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label={`Total (${currency})`} required>
              <input type="number" min="0" value={dTotal} onChange={(e) => setDTotal(e.target.value)} required className={inputCls} />
            </Field>
            <Field label={`Déjà payé (${currency})`}>
              <input type="number" min="0" value={dPaid} onChange={(e) => setDPaid(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Échéance">
              <input type="date" value={dDue} onChange={(e) => setDDue(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDealModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={savingDeal} className={btnPrimary}>
              {savingDeal ? 'Enregistrement...' : 'Créer'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
