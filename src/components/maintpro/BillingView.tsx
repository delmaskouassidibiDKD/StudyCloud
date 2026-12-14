import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  FileDown,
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

  // Champs éditeur Devis / Facture
  const [docType, setDocType] = useState<BillingDocType>('DEVIS');
  const [docStatus, setDocStatus] = useState<BillingDocStatus>('BROUILLON');
  const [docDate, setDocDate] = useState(todayIso);
  const [validUntil, setValidUntil] = useState(addDaysIso(todayIso, 15));
  const [clientOrService, setClientOrService] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [assetName, setAssetName] = useState(state.assets[0]?.name || '');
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
    () =>
      state.billingDocs
        .filter((d) => d.type === 'DEVIS')
        .reduce((s, d) => s + computeBillingTotals(d).totalTtc, 0),
    [state.billingDocs]
  );

  const totalFactures = useMemo(
    () =>
      state.billingDocs
        .filter((d) => d.type === 'FACTURE')
        .reduce((s, d) => s + computeBillingTotals(d).totalTtc, 0),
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
      const number = `${prefix}-${new Date().getFullYear()}-${String(count + 8).padStart(3, '0')}`;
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
      onToast(`${number} créé et classé.`);
    }
    setIsEditorOpen(false);
  };

  const handleConvertDevisToInvoice = (devis: BillingDocument) => {
    const count = state.billingDocs.filter((d) => d.type === 'FACTURE').length + 1;
    const number = `FAC-${new Date().getFullYear()}-${String(count + 4).padStart(3, '0')}`;
    onAddDoc({
      ...devis,
      number,
      type: 'FACTURE',
      status: 'ENVOYE',
      date: todayIso,
      validUntil: undefined,
    });
    onUpdateDoc(devis.id, { status: 'VALIDE' });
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
      {/* Résumé chiffré + actions */}
      <div className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0b1120] border border-slate-200 dark:border-slate-700">
            {[
              { id: 'ALL' as const, label: `Tous (${state.billingDocs.length})` },
              { id: 'DEVIS' as const, label: `Devis (${state.billingDocs.filter((d) => d.type === 'DEVIS').length})` },
              { id: 'FACTURE' as const, label: `Factures (${state.billingDocs.filter((d) => d.type === 'FACTURE').length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterType(t.id)}
                className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  filterType === t.id
                    ? 'bg-[#0051c3] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums hidden md:block">
            Devis : <strong className="text-slate-900 dark:text-white">{formatFcfa(totalDevis, state.settings.currency)}</strong> · Factures :{' '}
            <strong className="text-slate-900 dark:text-white">{formatFcfa(totalFactures, state.settings.currency)}</strong>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openNewEditor('DEVIS')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau devis</span>
          </button>
          <button
            type="button"
            onClick={() => openNewEditor('FACTURE')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouvelle facture</span>
          </button>
        </div>
      </div>

      {/* Éditeur Devis / Facture prêt à imprimer en PDF */}
      {isEditorOpen && (
        <form
          onSubmit={handleSave}
          className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 space-y-4"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingId
                ? `Modifier ${docType === 'DEVIS' ? 'le devis' : 'la facture'}`
                : docType === 'DEVIS'
                ? 'Créer un nouveau devis'
                : 'Créer une nouvelle facture'}
            </h3>
            <button type="button" onClick={() => setIsEditorOpen(false)} className="text-slate-500 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Type de document</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as BillingDocType)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              >
                <option value="DEVIS">Devis</option>
                <option value="FACTURE">Facture</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Destinataire / Service / Client</label>
              <input
                type="text"
                value={clientOrService}
                onChange={(e) => setClientOrService(e.target.value)}
                required
                placeholder="Ex : Direction Production, Client externe..."
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Machine concernée</label>
              <input
                type="text"
                list="maintpro-asset-list"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              />
              <datalist id="maintpro-asset-list">
                {state.assets.map((a) => (
                  <option key={a.id} value={a.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Date</label>
              <input
                type="date"
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Objet des travaux</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                placeholder="Ex : Réparation circuit hydraulique et vidange complète"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Contact / Téléphone</label>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Statut</label>
              <select
                value={docStatus}
                onChange={(e) => setDocStatus(e.target.value as BillingDocStatus)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              >
                {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Tableau des lignes du devis / facture */}
          <div className="border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold">
                  <th className="py-2 px-2.5">Désignation</th>
                  <th className="py-2 px-2.5 w-32">Type</th>
                  <th className="py-2 px-2.5 w-20 text-right">Qté</th>
                  <th className="py-2 px-2.5 w-32 text-right">P.U. ({state.settings.currency})</th>
                  <th className="py-2 px-2.5 w-32 text-right">Total</th>
                  <th className="py-2 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {lines.map((ln, idx) => (
                  <tr key={ln.id}>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={ln.description}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                          )
                        }
                        placeholder="Pièce ou prestation..."
                        className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs"
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={ln.kind}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, kind: e.target.value as BillingLine['kind'] } : item))
                          )
                        }
                        className="w-full h-8 px-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs"
                      >
                        <option value="PIECE">Pièce</option>
                        <option value="MAIN_DOEUVRE">Main-d’œuvre</option>
                        <option value="AUTRE">Autre</option>
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={1}
                        value={ln.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, quantity: Number(e.target.value) || 0 } : item))
                          )
                        }
                        className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs text-right tabular-nums"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={0}
                        value={ln.unitPriceFcfa}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, unitPriceFcfa: Number(e.target.value) || 0 } : item))
                          )
                        }
                        className="w-full h-8 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs text-right tabular-nums"
                      />
                    </td>
                    <td className="p-1.5 text-right font-semibold tabular-nums">
                      {formatFcfa(ln.quantity * ln.unitPriceFcfa, '')}
                    </td>
                    <td className="p-1.5 text-center">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="p-2 bg-slate-50 dark:bg-[#0b1120] border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { id: `ln-${Date.now()}`, description: '', kind: 'MAIN_DOEUVRE', quantity: 1, unitPriceFcfa: 0 },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#111827] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter une ligne</span>
              </button>

              <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyVat}
                    onChange={(e) => setApplyVat(e.target.checked)}
                    className="accent-[#0051c3]"
                  />
                  <span>TVA ({vatRate}%)</span>
                </label>
                <span>HT : <strong>{formatFcfa(previewTotals.subtotalHt, state.settings.currency)}</strong></span>
                <span className="text-[#0051c3] dark:text-blue-400 font-bold">
                  TTC : {formatFcfa(previewTotals.totalTtc, state.settings.currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observations / conditions imprimées en bas de page..."
              className="flex-1 min-w-[240px] h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tableau classé des Devis & Factures */}
      <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">N° Document</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Destinataire & objet</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">Date</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-right whitespace-nowrap">Total TTC</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Statut</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
              {filteredDocs.map((doc) => {
                const { totalTtc } = computeBillingTotals(doc);
                return (
                  <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900 dark:text-white">{doc.number}</div>
                      <div className="text-[11px] font-semibold text-[#0051c3] dark:text-blue-400">
                        {doc.type === 'DEVIS' ? 'Devis' : 'Facture'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-900 dark:text-white">{doc.clientOrService}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {doc.subject}{doc.assetName ? ` · ${doc.assetName}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 tabular-nums whitespace-nowrap">
                      {formatFrDate(doc.date)}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-right font-bold tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                      {formatFcfa(totalTtc, state.settings.currency)}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <select
                        value={doc.status}
                        onChange={(e) => onUpdateDoc(doc.id, { status: e.target.value as BillingDocStatus })}
                        className="h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs font-semibold"
                      >
                        {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>{lbl}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {doc.type === 'DEVIS' && (
                          <button
                            type="button"
                            onClick={() => handleConvertDevisToInvoice(doc)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-600 hover:border-[#0051c3] text-[11px] font-semibold cursor-pointer"
                            title="Transformer ce devis en facture"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                            <span>Facturer</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await exportBillingDocPdf(doc, state.settings);
                            onToast(`PDF ${doc.number} prêt à imprimer.`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0051c3] hover:bg-[#00409c] text-white text-[11px] font-semibold cursor-pointer"
                          title="Télécharger / Tirer en PDF"
                        >
                          <FileDown className="w-3 h-3" />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(doc)}
                          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDoc(doc.id)}
                          className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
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
      </div>
    </div>
  );
};
