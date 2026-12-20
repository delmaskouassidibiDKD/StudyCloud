import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  FileDown,
  FileSpreadsheet,
  Lock,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  BillingDocStatus,
  BillingDocType,
  BillingDocument,
  BillingLine,
  MaintProState,
  addDaysIso,
  computeBillingTotals,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
} from './types';
import { exportBillingDocPdf } from '../../utils/maintproExport';

interface BillingViewProps {
  state: MaintProState;
  onAddDoc: (doc: Omit<BillingDocument, 'id'>) => void;
  onUpdateDoc: (id: string, patch: Partial<BillingDocument>) => void;
  onDeleteDoc: (id: string) => void;
  onToast: (msg: string) => void;
}

const STATUS_LABELS: Record<BillingDocStatus, string> = {
  BROUILLON: 'Brouillon',
  ENVOYE: 'Envoyé',
  VALIDE: 'Validé',
  PAYE: 'Payé',
};

export const BillingView: React.FC<BillingViewProps> = ({
  state,
  onAddDoc,
  onUpdateDoc,
  onDeleteDoc,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [filterType, setFilterType] = useState<'ALL' | BillingDocType>('ALL');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [docType, setDocType] = useState<BillingDocType>('DEVIS');
  const [docStatus, setDocStatus] = useState<BillingDocStatus>('BROUILLON');
  const [docDate, setDocDate] = useState(todayIso);
  const [validUntil, setValidUntil] = useState(addDaysIso(todayIso, 15));
  const [clientOrService, setClientOrService] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [assetName, setAssetName] = useState('');
  const [subject, setSubject] = useState('');
  const [applyVat, setApplyVat] = useState(true);
  const [vatRate, setVatRate] = useState(state.settings.defaultVatRate || 18);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<BillingLine[]>([
    { id: 'ln-1', description: '', kind: 'PIECE', quantity: 1, unitPriceFcfa: 0 },
  ]);

  const filteredDocs = useMemo(() => {
    return state.billingDocs.filter((d) => (filterType === 'ALL' ? true : d.type === filterType));
  }, [state.billingDocs, filterType]);

  const totalDevis = useMemo(
    () => state.billingDocs.filter((d) => d.type === 'DEVIS').reduce((s, d) => s + computeBillingTotals(d).totalTtc, 0),
    [state.billingDocs]
  );

  const totalFactures = useMemo(
    () => state.billingDocs.filter((d) => d.type === 'FACTURE').reduce((s, d) => s + computeBillingTotals(d).totalTtc, 0),
    [state.billingDocs]
  );

  const openNewEditor = (type: BillingDocType) => {
    setEditingId(null);
    setDocType(type);
    setDocStatus('BROUILLON');
    setDocDate(todayIso);
    setValidUntil(addDaysIso(todayIso, 15));
    setClientOrService('');
    setContactPhone('');
    setAssetName(state.assets[0]?.name || '');
    setSubject('');
    setApplyVat(true);
    setVatRate(state.settings.defaultVatRate || 18);
    setNotes('');
    setLines([{ id: `ln-${Date.now()}`, description: '', kind: 'PIECE', quantity: 1, unitPriceFcfa: 0 }]);
    setIsEditorOpen(true);
  };

  const openEdit = (doc: BillingDocument) => {
    if (doc.status === 'VALIDE' || doc.status === 'PAYE') {
      onToast('Document verrouillé comptablement : un document validé ou payé ne peut plus être modifié.');
      return;
    }
    setEditingId(doc.id);
    setDocType(doc.type);
    setDocStatus(doc.status);
    setDocDate(doc.date);
    setValidUntil(doc.validUntil || addDaysIso(doc.date, 15));
    setClientOrService(doc.clientOrService);
    setContactPhone(doc.contactPhone || '');
    setAssetName(doc.assetName || '');
    setSubject(doc.subject);
    setApplyVat(doc.applyVat);
    setVatRate(doc.vatRate);
    setNotes(doc.notes || '');
    setLines(doc.lines.length > 0 ? doc.lines : [{ id: `ln-${Date.now()}`, description: '', kind: 'PIECE', quantity: 1, unitPriceFcfa: 0 }]);
    setIsEditorOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.description.trim());
    if (!clientOrService.trim() || !subject.trim() || validLines.length === 0) {
      onToast('Renseignez le destinataire, l’objet et au moins une ligne.');
      return;
    }

    if (editingId) {
      onUpdateDoc(editingId, {
        type: docType,
        status: docStatus,
        date: docDate,
        validUntil: docType === 'DEVIS' ? validUntil : undefined,
        clientOrService: clientOrService.trim(),
        contactPhone: contactPhone.trim(),
        assetName: assetName.trim(),
        subject: subject.trim(),
        applyVat,
        vatRate: Number(vatRate) || 0,
        lines: validLines,
        notes: notes.trim(),
      });
      onToast(`${docType === 'DEVIS' ? 'Devis' : 'Facture'} mis à jour.`);
    } else {
      const prefix = docType === 'DEVIS' ? 'DEV' : 'FAC';
      const count = state.billingDocs.filter((d) => d.type === docType).length + 1;
      const number = `${prefix}-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
      onAddDoc({
        number,
        type: docType,
        status: docStatus,
        date: docDate,
        validUntil: docType === 'DEVIS' ? validUntil : undefined,
        clientOrService: clientOrService.trim(),
        contactPhone: contactPhone.trim(),
        assetName: assetName.trim(),
        subject: subject.trim(),
        applyVat,
        vatRate: Number(vatRate) || 0,
        lines: validLines,
        notes: notes.trim(),
      });
      onToast(`${number} créé.`);
    }
    setIsEditorOpen(false);
  };

  const handleConvertDevisToInvoice = (devis: BillingDocument) => {
    const count = state.billingDocs.filter((d) => d.type === 'FACTURE').length + 1;
    const number = `FAC-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
    onAddDoc({
      ...devis,
      number,
      type: 'FACTURE',
      status: 'ENVOYE',
      date: todayIso,
      validUntil: undefined,
    });
    if (devis.status !== 'VALIDE' && devis.status !== 'PAYE') {
      onUpdateDoc(devis.id, { status: 'VALIDE' });
    }
    onToast(`Devis ${devis.number} converti en facture ${number}.`);
  };

  const previewTotals = useMemo(
    () =>
      computeBillingTotals({
        id: 'preview',
        number: 'PREVIEW',
        type: docType,
        status: docStatus,
        date: docDate,
        clientOrService,
        subject,
        applyVat,
        vatRate,
        lines,
      }),
    [docType, docStatus, docDate, clientOrService, subject, applyVat, vatRate, lines]
  );

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746]">
            {[
              { id: 'ALL' as const, label: `Tous (${state.billingDocs.length})` },
              { id: 'DEVIS' as const, label: `Devis (${state.billingDocs.filter((d) => d.type === 'DEVIS').length})` },
              { id: 'FACTURE' as const, label: `Factures (${state.billingDocs.filter((d) => d.type === 'FACTURE').length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterType(t.id)}
                className={`px-3 h-7 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  filterType === t.id ? 'bg-[#2457D6] text-white' : 'text-slate-600 dark:text-[#9AAAB6]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="text-xs text-slate-500 dark:text-[#9AAAB6] tabular-nums hidden md:block">
            Devis : <strong className="text-slate-900 dark:text-white">{formatFcfa(totalDevis, state.settings.currency)}</strong> · Factures :{' '}
            <strong className="text-slate-900 dark:text-white">{formatFcfa(totalFactures, state.settings.currency)}</strong>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => openNewEditor('DEVIS')} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau devis</span>
          </button>
          <button type="button" onClick={() => openNewEditor('FACTURE')} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>Nouvelle facture</span>
          </button>
        </div>
      </div>

      {isEditorOpen && (
        <form onSubmit={handleSave} className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#293746]">
            <h3 className="text-xs font-bold uppercase tracking-wide">
              {editingId ? `Modifier ${docType === 'DEVIS' ? 'le devis' : 'la facture'}` : docType === 'DEVIS' ? 'Nouveau devis' : 'Nouvelle facture'}
            </h3>
            <button type="button" onClick={() => setIsEditorOpen(false)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Type</label>
              <select value={docType} onChange={(e) => setDocType(e.target.value as BillingDocType)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option value="DEVIS">Devis</option>
                <option value="FACTURE">Facture</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Destinataire / Service *</label>
              <input type="text" value={clientOrService} onChange={(e) => setClientOrService(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Équipement</label>
              <input type="text" list="maintpro-asset-list" value={assetName} onChange={(e) => setAssetName(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              <datalist id="maintpro-asset-list">
                {state.assets.map((a) => (<option key={a.id} value={a.name} />))}
              </datalist>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Date d’émission</label>
              <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Objet des travaux *</label>
              <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">{docType === 'DEVIS' ? 'Valable jusqu’au' : 'Contact / Téléphone'}</label>
              {docType === 'DEVIS' ? (
                <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              ) : (
                <input type="text" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              )}
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Statut</label>
              <select value={docStatus} onChange={(e) => setDocStatus(e.target.value as BillingDocStatus)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                {Object.entries(STATUS_LABELS).map(([k, lbl]) => (<option key={k} value={k}>{lbl}</option>))}
              </select>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-[#293746] rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold">
                  <th className="py-2 px-2.5">Désignation</th>
                  <th className="py-2 px-2.5 w-32">Type</th>
                  <th className="py-2 px-2.5 w-20 text-right">Qté</th>
                  <th className="py-2 px-2.5 w-32 text-right">P.U. ({state.settings.currency})</th>
                  <th className="py-2 px-2.5 w-28 text-right">Total</th>
                  <th className="py-2 px-2 w-9"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                {lines.map((ln, idx) => (
                  <tr key={ln.id}>
                    <td className="p-1.5">
                      <input type="text" value={ln.description} onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, description: e.target.value } : it)))} placeholder="Pièce ou prestation..." className="w-full h-8 px-2 rounded border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                    </td>
                    <td className="p-1.5">
                      <select value={ln.kind} onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, kind: e.target.value as BillingLine['kind'] } : it)))} className="w-full h-8 px-1.5 rounded border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                        <option value="PIECE">Pièce</option>
                        <option value="MAIN_DOEUVRE">Main-d’œuvre</option>
                        <option value="AUTRE">Autre</option>
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input type="number" min={1} value={ln.quantity} onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, quantity: Number(e.target.value) || 0 } : it)))} className="w-full h-8 px-2 rounded border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs text-right tabular-nums" />
                    </td>
                    <td className="p-1.5">
                      <input type="number" min={0} value={ln.unitPriceFcfa} onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, unitPriceFcfa: Number(e.target.value) || 0 } : it)))} className="w-full h-8 px-2 rounded border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs text-right tabular-nums" />
                    </td>
                    <td className="p-1.5 text-right font-semibold tabular-nums">{formatFcfa(ln.quantity * ln.unitPriceFcfa, '')}</td>
                    <td className="p-1.5 text-center">
                      {lines.length > 1 && (
                        <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="p-1 text-red-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-2 bg-slate-50 dark:bg-[#18222D] border-t border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLines((p) => [...p, { id: `ln-${Date.now()}`, description: '', kind: 'MAIN_DOEUVRE', quantity: 1, unitPriceFcfa: 0 }])}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter une ligne</span>
              </button>
              <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} className="accent-[#2457D6]" />
                  <span>TVA ({vatRate}%)</span>
                </label>
                <span>HT : <strong>{formatFcfa(previewTotals.subtotalHt, state.settings.currency)}</strong></span>
                <span className="text-[#2457D6] dark:text-blue-400 font-bold">TTC : {formatFcfa(previewTotals.totalTtc, state.settings.currency)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observations / conditions..." className="flex-1 min-w-[220px] h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setIsEditorOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
              <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">Enregistrer</button>
            </div>
          </div>
        </form>
      )}

      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
        {filteredDocs.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <FileSpreadsheet className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-xs font-semibold">Aucun devis ou facture enregistré</div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Créez un devis, convertissez-le en facture et exportez des PDF prêts à imprimer. Les documents validés/payés sont protégés contre la modification.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                  <th className="py-2.5 px-3">N° Document</th>
                  <th className="py-2.5 px-3">Destinataire & objet</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-right">Total TTC</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                {filteredDocs.map((doc) => {
                  const { totalTtc } = computeBillingTotals(doc);
                  const isLocked = doc.status === 'VALIDE' || doc.status === 'PAYE';
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-[11px] flex items-center gap-1">
                          <span>{doc.number}</span>
                          {isLocked && (
                            <span title="Document verrouillé comptablement" className="inline-flex">
                              <Lock className="w-3 h-3 text-slate-400" />
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] font-semibold text-[#2457D6] dark:text-blue-400">
                          {doc.type === 'DEVIS' ? 'Devis' : 'Facture'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{doc.clientOrService}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                          {doc.subject}{doc.assetName ? ` · ${doc.assetName}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">{formatFrDate(doc.date)}</td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatFcfa(totalTtc, state.settings.currency)}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={doc.status}
                          disabled={doc.status === 'PAYE'}
                          onChange={(e) => onUpdateDoc(doc.id, { status: e.target.value as BillingDocStatus })}
                          className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-semibold disabled:opacity-65"
                        >
                          {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                            <option
                              key={k}
                              value={k}
                              disabled={doc.status === 'VALIDE' && k !== 'VALIDE' && k !== 'PAYE'}
                            >
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {doc.type === 'DEVIS' && (
                            <button
                              type="button"
                              onClick={() => handleConvertDevisToInvoice(doc)}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-300 dark:border-[#354857] hover:border-[#2457D6] text-[11px] font-semibold cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Facturer</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await exportBillingDocPdf(doc, state.settings);
                              onToast(`PDF ${doc.number} téléchargé.`);
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                          {!isLocked && (
                            <>
                              <button type="button" onClick={() => openEdit(doc)} className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeleteId === doc.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteDoc(doc.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Confirmer
                                </button>
                              ) : (
                                <button type="button" onClick={() => setConfirmDeleteId(doc.id)} className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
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
    </div>
  );
};
