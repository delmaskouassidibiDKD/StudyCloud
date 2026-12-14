import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileDown,
  Minus,
  PenTool,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  MaintProState,
  MaintVoucher,
  MissingPart,
  MissingPartStatus,
  StockPart,
  TaskPriority,
  VoucherStep,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
} from './types';
import { exportVoucherPdf } from '../../utils/maintproExport';

interface VouchersPartsViewProps {
  state: MaintProState;
  onAddVoucher: (v: Omit<MaintVoucher, 'id'>) => void;
  onUpdateVoucher: (id: string, patch: Partial<MaintVoucher>) => void;
  onDeleteVoucher: (id: string) => void;
  onAddMissingPart: (p: Omit<MissingPart, 'id'>) => void;
  onUpdateMissingPart: (id: string, patch: Partial<MissingPart>) => void;
  onDeleteMissingPart: (id: string) => void;
  onAddStockPart: (s: Omit<StockPart, 'id'>) => void;
  onAdjustStock: (id: string, delta: number) => void;
  onDeleteStockPart: (id: string) => void;
  onToast: (msg: string) => void;
}

const STEP_LABELS: Record<VoucherStep, string> = {
  RECU: 'Reçu opérateur',
  SIGNE: 'Signé maintenancier',
  DEPOSE_CAISSE: 'Déposé à la caisse',
  PIECES_RECUPEREES: 'Pièces récupérées',
};

const MISSING_LABELS: Record<MissingPartStatus, string> = {
  A_ACHETER: 'À acheter',
  COMMANDEE: 'Commandée',
  RECUE: 'Reçue au magasin',
  MONTEE: 'Montée sur machine',
};

export const VouchersPartsView: React.FC<VouchersPartsViewProps> = ({
  state,
  onAddVoucher,
  onUpdateVoucher,
  onDeleteVoucher,
  onAddMissingPart,
  onUpdateMissingPart,
  onDeleteMissingPart,
  onAddStockPart,
  onAdjustStock,
  onDeleteStockPart,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [subTab, setSubTab] = useState<'VOUCHERS' | 'MISSING' | 'STOCK'>('VOUCHERS');

  // Formulaire nouveau bon reçu (Photo papier ou Numérique)
  const [isVoucherFormOpen, setIsVoucherFormOpen] = useState(false);
  const [vMode, setVMode] = useState<'PHOTO_PAPIER' | 'NUMERIQUE'>('PHOTO_PAPIER');
  const [vAssetId, setVAssetId] = useState(state.assets[0]?.id || '');
  const [vOperator, setVOperator] = useState('');
  const [vTech, setVTech] = useState(state.team[0]?.name || '');
  const [vPhotoUrl, setVPhotoUrl] = useState<string>('');
  const [vEnhance, setVEnhance] = useState(true);
  const [vPartDesc, setVPartDesc] = useState('');
  const [vPartRef, setVPartRef] = useState('');
  const [vPartQty, setVPartQty] = useState('1');
  const [vNotes, setVNotes] = useState('');

  // Modale signature tactile maintenancier
  const [signingVoucher, setSigningVoucher] = useState<MaintVoucher | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasDrawnRef = useRef(false);

  // Formulaire pièce manquante
  const [isMissingFormOpen, setIsMissingFormOpen] = useState(false);
  const [mpName, setMpName] = useState('');
  const [mpRef, setMpRef] = useState('');
  const [mpQty, setMpQty] = useState('1');
  const [mpCost, setMpCost] = useState('0');
  const [mpAssetId, setMpAssetId] = useState(state.assets[0]?.id || '');
  const [mpUrgency, setMpUrgency] = useState<TaskPriority>('HAUTE');
  const [mpSupplier, setMpSupplier] = useState('');

  // Formulaire stock rapide
  const [isStockFormOpen, setIsStockFormOpen] = useState(false);
  const [stRef, setStRef] = useState('');
  const [stName, setStName] = useState('');
  const [stCat, setStCat] = useState('Mécanique');
  const [stQty, setStQty] = useState('1');
  const [stMin, setStMin] = useState('2');
  const [stCost, setStCost] = useState('0');
  const [stLoc, setStLoc] = useState('');

  const handlePhotoUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setVPhotoUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleCreateVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    const asset = state.assets.find((a) => a.id === vAssetId);
    const nextNum = `BON-${new Date().getFullYear()}-${String(state.vouchers.length + 16).padStart(3, '0')}`;
    onAddVoucher({
      number: nextNum,
      mode: vMode,
      date: todayIso,
      assetId: asset?.id,
      assetName: asset?.name || 'Machine atelier',
      operatorName: vOperator.trim() || 'Opérateur machine',
      technicianName: vTech.trim() || state.settings.chiefName,
      caisseRecipient: 'Caisse / Magasin Pièces',
      step: 'RECU',
      photoDataUrl: vPhotoUrl || undefined,
      photoEnhanced: vEnhance,
      notes: vNotes.trim(),
      lines: vPartDesc.trim()
        ? [
            {
              id: `vl-${Date.now()}`,
              ref: vPartRef.trim(),
              designation: vPartDesc.trim(),
              quantity: Math.max(1, Number(vPartQty) || 1),
            },
          ]
        : [],
    });
    setIsVoucherFormOpen(false);
    setVOperator('');
    setVPartDesc('');
    setVPartRef('');
    setVPartQty('1');
    setVNotes('');
    setVPhotoUrl('');
    onToast(`Bon ${nextNum} enregistré (prêt à signer).`);
  };

  // Gestion dessin signature tactile (souris + doigt)
  const getCanvasPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasPos(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    isDrawingRef.current = true;
    hasDrawnRef.current = true;
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const endDraw = () => {
    isDrawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasDrawnRef.current = false;
  };

  const confirmSignature = () => {
    if (!signingVoucher || !canvasRef.current) return;
    if (!hasDrawnRef.current) {
      onToast('Veuillez tracer votre signature avant de valider.');
      return;
    }
    const sigDataUrl = canvasRef.current.toDataURL('image/png');
    const stamp = `${todayIso} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    onUpdateVoucher(signingVoucher.id, {
      signatureDataUrl: sigDataUrl,
      signedAt: stamp,
      step: 'SIGNE',
    });
    setSigningVoucher(null);
    hasDrawnRef.current = false;
    onToast(`Bon ${signingVoucher.number} signé. Prêt pour dépôt à la caisse.`);
  };

  const handleCreateMissing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mpName.trim()) return;
    const asset = state.assets.find((a) => a.id === mpAssetId);
    onAddMissingPart({
      name: mpName.trim(),
      reference: mpRef.trim() || 'REF-N/A',
      quantity: Math.max(1, Number(mpQty) || 1),
      unitCostFcfa: Number(mpCost) || 0,
      assetId: asset?.id,
      assetName: asset?.name || 'Atelier',
      urgency: mpUrgency,
      status: 'A_ACHETER',
      requestedDate: todayIso,
      supplier: mpSupplier.trim(),
    });
    setIsMissingFormOpen(false);
    setMpName('');
    setMpRef('');
    setMpSupplier('');
    onToast('Pièce manquante ajoutée à la liste prioritaire.');
  };

  const handleCreateStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stName.trim()) return;
    onAddStockPart({
      reference: stRef.trim() || `STK-${Date.now().toString().slice(-4)}`,
      name: stName.trim(),
      category: stCat,
      quantity: Math.max(0, Number(stQty) || 0),
      minQuantity: Math.max(0, Number(stMin) || 1),
      unitCostFcfa: Number(stCost) || 0,
      location: stLoc.trim() || 'Magasin atelier',
    });
    setIsStockFormOpen(false);
    setStRef('');
    setStName('');
    setStLoc('');
    onToast('Pièce ajoutée au stock atelier.');
  };

  return (
    <div className="space-y-4">
      {/* Barre d'onglets Bons papier / Pièces manquantes / Stock */}
      <div className="p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0b1120] border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setSubTab('VOUCHERS')}
            className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'VOUCHERS'
                ? 'bg-[#0051c3] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Bons papier & Caisse ({state.vouchers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('MISSING')}
            className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'MISSING'
                ? 'bg-[#0051c3] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Pièces manquantes ({state.missingParts.filter((p) => p.status !== 'MONTEE').length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('STOCK')}
            className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
              subTab === 'STOCK'
                ? 'bg-[#0051c3] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Stock atelier ({state.stockParts.length})
          </button>
        </div>

        {subTab === 'VOUCHERS' && (
          <button
            type="button"
            onClick={() => setIsVoucherFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Enregistrer un bon papier reçu</span>
          </button>
        )}
        {subTab === 'MISSING' && (
          <button
            type="button"
            onClick={() => setIsMissingFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter pièce manquante</span>
          </button>
        )}
        {subTab === 'STOCK' && (
          <button
            type="button"
            onClick={() => setIsStockFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouvelle référence stock</span>
          </button>
        )}
      </div>

      {/* ONGLET 1 : BONS PAPIER REÇUS DES OPÉRATEURS → SIGNÉS → DÉPOSÉS À LA CAISSE */}
      {subTab === 'VOUCHERS' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 px-1">
            Circuit réel atelier : les opérateurs apportent le bon papier → le maintenancier le photographie, le signe et le dépose à la caisse pour retirer les pièces.
          </p>

          {isVoucherFormOpen && (
            <form
              onSubmit={handleCreateVoucher}
              className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 space-y-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Archiver un bon reçu d’un opérateur
                </h3>
                <button type="button" onClick={() => setIsVoucherFormOpen(false)} className="text-slate-500 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Type de bon</label>
                  <select
                    value={vMode}
                    onChange={(e) => setVMode(e.target.value as 'PHOTO_PAPIER' | 'NUMERIQUE')}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="PHOTO_PAPIER">Photo bon papier reçu</option>
                    <option value="NUMERIQUE">Bon numérique</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Machine concernée</label>
                  <select
                    value={vAssetId}
                    onChange={(e) => setVAssetId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                  >
                    {state.assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Opérateur (remettant)</label>
                  <input
                    type="text"
                    value={vOperator}
                    onChange={(e) => setVOperator(e.target.value)}
                    placeholder="Nom de l’opérateur machine"
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Maintenancier</label>
                  <input
                    type="text"
                    value={vTech}
                    onChange={(e) => setVTech(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Pièce(s) demandée(s)</label>
                  <input
                    type="text"
                    value={vPartDesc}
                    onChange={(e) => setVPartDesc(e.target.value)}
                    placeholder="Ex : Courroie SPB 1800, roulement 6205..."
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Référence / Qté</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={vPartRef}
                      onChange={(e) => setVPartRef(e.target.value)}
                      placeholder="Réf."
                      className="flex-1 h-9 px-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min={1}
                      value={vPartQty}
                      onChange={(e) => setVPartQty(e.target.value)}
                      className="w-16 h-9 px-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Photo du bon papier</label>
                  <label className="h-9 px-2.5 rounded-md border border-dashed border-slate-400 dark:border-slate-600 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Camera className="w-3.5 h-3.5" />
                    <span>{vPhotoUrl ? 'Photo chargée' : 'Prendre / choisir photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {vPhotoUrl && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={vPhotoUrl}
                    alt="Aperçu bon papier"
                    className={`h-24 w-auto rounded border border-slate-300 object-contain bg-white ${
                      vEnhance ? 'contrast-125 grayscale-[0.35]' : ''
                    }`}
                  />
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vEnhance}
                      onChange={(e) => setVEnhance(e.target.checked)}
                      className="accent-[#0051c3]"
                    />
                    <span>Renforcer la netteté / contraste du papier</span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsVoucherFormOpen(false)}
                  className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
                >
                  Enregistrer le bon
                </button>
              </div>
            </form>
          )}

          {/* Tableau structuré des bons papier & étapes Caisse */}
          <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">N° Bon</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Machine & pièces</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Opérateur → Maintenancier</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">Étape circuit</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Action suivante</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                  {state.vouchers.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900 dark:text-white">{v.number}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatFrDate(v.date)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-white">{v.assetName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {v.lines.length > 0
                            ? v.lines.map((l) => `${l.designation} (x${l.quantity})`).join(' · ')
                            : v.notes || 'Bon papier archivé'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <div>{v.operatorName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Signataire : {v.technicianName}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            v.step === 'PIECES_RECUPEREES'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : v.step === 'DEPOSE_CAISSE'
                              ? 'text-[#0051c3] dark:text-blue-400'
                              : v.step === 'SIGNE'
                              ? 'text-indigo-700 dark:text-indigo-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {STEP_LABELS[v.step]}
                        </span>
                        {v.signedAt && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Signé {v.signedAt}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {v.step === 'RECU' && (
                            <button
                              type="button"
                              onClick={() => setSigningVoucher(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0051c3] hover:bg-[#00409c] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <PenTool className="w-3 h-3" />
                              <span>Signer</span>
                            </button>
                          )}
                          {v.step === 'SIGNE' && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateVoucher(v.id, {
                                  step: 'DEPOSE_CAISSE',
                                  depositedAt: `${todayIso} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
                                });
                                onToast(`Bon ${v.number} marqué déposé à la caisse.`);
                              }}
                              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Déposer caisse
                            </button>
                          )}
                          {v.step === 'DEPOSE_CAISSE' && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateVoucher(v.id, {
                                  step: 'PIECES_RECUPEREES',
                                  retrievedAt: todayIso,
                                });
                                onToast(`Pièces du bon ${v.number} marquées récupérées.`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Pièces récupérées</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await exportVoucherPdf(v, state.settings);
                              onToast(`PDF ${v.number} téléchargé.`);
                            }}
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                            title="Exporter en PDF"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteVoucher(v.id)}
                            className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ONGLET 2 : PIÈCES MANQUANTES BLOQUANTES */}
      {subTab === 'MISSING' && (
        <div className="space-y-4">
          {isMissingFormOpen && (
            <form
              onSubmit={handleCreateMissing}
              className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Nom de la pièce manquante</label>
                <input
                  type="text"
                  value={mpName}
                  onChange={(e) => setMpName(e.target.value)}
                  required
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Machine concernée</label>
                <select
                  value={mpAssetId}
                  onChange={(e) => setMpAssetId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                >
                  {state.assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Référence</label>
                <input
                  type="text"
                  value={mpRef}
                  onChange={(e) => setMpRef(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Quantité</label>
                <input
                  type="number"
                  min={1}
                  value={mpQty}
                  onChange={(e) => setMpQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Prix unitaire ({state.settings.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={mpCost}
                  onChange={(e) => setMpCost(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Urgence</label>
                <select
                  value={mpUrgency}
                  onChange={(e) => setMpUrgency(e.target.value as TaskPriority)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="URGENTE">Urgente (Machine bloquée)</option>
                  <option value="HAUTE">Haute</option>
                  <option value="NORMALE">Normale</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Fournisseur</label>
                <input
                  type="text"
                  value={mpSupplier}
                  onChange={(e) => setMpSupplier(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button type="button" onClick={() => setIsMissingFormOpen(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-600 text-xs font-semibold cursor-pointer">
                  Annuler
                </button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[#0051c3] text-white text-xs font-semibold cursor-pointer">
                  Ajouter
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Pièce & référence</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Machine</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-right">Qté</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-right">Coût estimé</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Statut</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                  {state.missingParts.map((part) => (
                    <tr key={part.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-white">{part.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {part.reference} · {part.supplier || 'Fournisseur à préciser'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        {part.assetName}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-right tabular-nums font-semibold">
                        {part.quantity}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-right tabular-nums">
                        {formatFcfa(part.quantity * part.unitCostFcfa, state.settings.currency)}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <select
                          value={part.status}
                          onChange={(e) => {
                            const st = e.target.value as MissingPartStatus;
                            onUpdateMissingPart(part.id, {
                              status: st,
                              receivedDate: st === 'RECUE' || st === 'MONTEE' ? todayIso : undefined,
                            });
                          }}
                          className="h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs font-semibold"
                        >
                          {Object.entries(MISSING_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onDeleteMissingPart(part.id)}
                          className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ONGLET 3 : STOCK RAPIDE ATELIER */}
      {subTab === 'STOCK' && (
        <div className="space-y-4">
          {isStockFormOpen && (
            <form
              onSubmit={handleCreateStock}
              className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <div>
                <label className="block text-xs font-semibold mb-1">Référence</label>
                <input type="text" value={stRef} onChange={(e) => setStRef(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs font-mono" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Désignation</label>
                <input type="text" value={stName} onChange={(e) => setStName(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Catégorie</label>
                <input type="text" value={stCat} onChange={(e) => setStCat(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Quantité en stock</label>
                <input type="number" min={0} value={stQty} onChange={(e) => setStQty(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Seuil d’alerte</label>
                <input type="number" min={0} value={stMin} onChange={(e) => setStMin(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Prix unitaire ({state.settings.currency})</label>
                <input type="number" min={0} value={stCost} onChange={(e) => setStCost(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Emplacement casier</label>
                <input type="text" value={stLoc} onChange={(e) => setStLoc(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs" />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button type="button" onClick={() => setIsStockFormOpen(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-600 text-xs font-semibold cursor-pointer">Annuler</button>
                <button type="submit" className="px-4 py-1.5 rounded bg-[#0051c3] text-white text-xs font-semibold cursor-pointer">Enregistrer</button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Référence</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Désignation</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Casier</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-right">P.U.</th>
                    <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-center">Stock</th>
                    <th className="py-2.5 px-3 text-right">Suppr.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                  {state.stockParts.map((sp) => {
                    const low = sp.quantity <= sp.minQuantity;
                    return (
                      <tr key={sp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 font-mono font-semibold">{sp.reference}</td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                          <div className="font-semibold text-slate-900 dark:text-white">{sp.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{sp.category}</div>
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">{sp.location}</td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-right tabular-nums">
                          {formatFcfa(sp.unitCostFcfa, state.settings.currency)}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-center">
                          <div className="inline-flex items-center gap-2 tabular-nums">
                            <button
                              type="button"
                              onClick={() => onAdjustStock(sp.id, -1)}
                              className="w-6 h-6 rounded border border-slate-300 dark:border-slate-600 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className={`min-w-[24px] font-bold ${low ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
                              {sp.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onAdjustStock(sp.id, 1)}
                              className="w-6 h-6 rounded border border-slate-300 dark:border-slate-600 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteStockPart(sp.id)}
                            className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODALE SIGNATURE TACTILE MAINTENANCIER */}
      {signingVoucher && (
        <div className="fixed inset-0 z-[120] bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-xs font-mono font-semibold text-[#0051c3] dark:text-blue-400">
                  Signature maintenancier · {signingVoucher.number}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{signingVoucher.assetName}</div>
              </div>
              <button type="button" onClick={() => setSigningVoucher(null)} className="text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Signez au doigt ou à la souris dans le cadre ci-dessous avant dépôt à la caisse :
              </p>
              <canvas
                ref={canvasRef}
                width={420}
                height={160}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
                className="w-full h-40 rounded-md border border-slate-300 bg-white touch-none cursor-crosshair"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Effacer le tracé
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSigningVoucher(null)}
                    className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={confirmSignature}
                    className="px-4 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Valider la signature
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
