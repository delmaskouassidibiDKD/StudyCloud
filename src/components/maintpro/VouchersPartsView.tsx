import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  Eye,
  FileDown,
  History,
  Minus,
  Package,
  Pencil,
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
  isTaskClosedStatus,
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
  onUpdateStockPart?: (id: string, patch: Partial<StockPart>) => void;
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

async function compressVoucherPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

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
  onUpdateStockPart,
  onDeleteStockPart,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [subTab, setSubTab] = useState<'VOUCHERS' | 'MISSING' | 'STOCK' | 'MOVEMENTS'>('VOUCHERS');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Formulaire bon papier
  const [isVoucherFormOpen, setIsVoucherFormOpen] = useState(false);
  const [vMode, setVMode] = useState<'PHOTO_PAPIER' | 'NUMERIQUE'>('PHOTO_PAPIER');
  const [vAssetId, setVAssetId] = useState('');
  const [vOperator, setVOperator] = useState('');
  const [vTech, setVTech] = useState('');
  const [vPhotoUrl, setVPhotoUrl] = useState<string>('');
  const [vEnhance, setVEnhance] = useState(true);
  const [vPartDesc, setVPartDesc] = useState('');
  const [vPartRef, setVPartRef] = useState('');
  const [vPartQty, setVPartQty] = useState('1');
  const [vNotes, setVNotes] = useState('');

  // Visionneuse média bon (scan papier & signature)
  const [inspectVoucher, setInspectVoucher] = useState<MaintVoucher | null>(null);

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
  const [mpAssetId, setMpAssetId] = useState('');
  const [mpTaskId, setMpTaskId] = useState('');
  const [mpUrgency, setMpUrgency] = useState<TaskPriority>('HAUTE');
  const [mpSupplier, setMpSupplier] = useState('');

  // Formulaire stock (création & édition)
  const [isStockFormOpen, setIsStockFormOpen] = useState(false);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [stRef, setStRef] = useState('');
  const [stName, setStName] = useState('');
  const [stCat, setStCat] = useState('Mécanique');
  const [stQty, setStQty] = useState('1');
  const [stMin, setStMin] = useState('2');
  const [stCost, setStCost] = useState('0');
  const [stLoc, setStLoc] = useState('');
  const [stUnit, setStUnit] = useState('unité');

  // Synchronisation initiale propre dès que assets/team sont chargés depuis D1
  useEffect(() => {
    if (!vAssetId && state.assets[0]?.id) setVAssetId(state.assets[0].id);
    if (!mpAssetId && state.assets[0]?.id) setMpAssetId(state.assets[0].id);
    if (!vTech && (state.team[0]?.name || state.settings.chiefName)) {
      setVTech(state.team[0]?.name || state.settings.chiefName);
    }
  }, [state.assets, state.team, state.settings.chiefName, vAssetId, mpAssetId, vTech]);

  const handlePhotoUpload = async (file?: File) => {
    if (!file) return;
    try {
      const compressed = await compressVoucherPhoto(file);
      setVPhotoUrl(compressed);
    } catch {
      onToast('Impossible de traiter cette photo.');
    }
  };

  const handleCreateVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    const asset = state.assets.find((a) => a.id === vAssetId);
    const nextNum = `BON-${new Date().getFullYear()}-${String(state.vouchers.length + 1).padStart(4, '0')}`;
    onAddVoucher({
      number: nextNum,
      mode: vMode,
      date: todayIso,
      assetId: asset?.id,
      assetName: asset?.name || 'Équipement atelier',
      operatorName: vOperator.trim() || 'Opérateur machine',
      technicianName: vTech.trim() || state.settings.chiefName || 'Maintenancier',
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
    onUpdateVoucher(signingVoucher.id, {
      signatureDataUrl: sigDataUrl,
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
      taskId: mpTaskId || undefined,
      urgency: mpUrgency,
      status: 'A_ACHETER',
      requestedDate: todayIso,
      supplier: mpSupplier.trim(),
    });
    setIsMissingFormOpen(false);
    setMpName('');
    setMpRef('');
    setMpSupplier('');
    setMpTaskId('');
    onToast('Pièce manquante enregistrée.');
  };

  const openCreateStock = () => {
    setEditingStockId(null);
    setStRef(`STK-${String(state.stockParts.length + 1).padStart(4, '0')}`);
    setStName('');
    setStCat('Mécanique');
    setStQty('1');
    setStMin('2');
    setStCost('0');
    setStLoc('');
    setStUnit('unité');
    setIsStockFormOpen(true);
  };

  const openEditStock = (sp: StockPart) => {
    setEditingStockId(sp.id);
    setStRef(sp.reference);
    setStName(sp.name);
    setStCat(sp.category);
    setStQty(String(sp.quantity));
    setStMin(String(sp.minQuantity));
    setStCost(String(sp.unitCostFcfa));
    setStLoc(sp.location);
    setStUnit(sp.unit || 'unité');
    setIsStockFormOpen(true);
  };

  const handleSubmitStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!stName.trim()) return;
    const payload = {
      reference: stRef.trim().toUpperCase() || `STK-${String(state.stockParts.length + 1).padStart(4, '0')}`,
      name: stName.trim(),
      category: stCat.trim() || 'Mécanique',
      quantity: Math.max(0, Number(stQty) || 0),
      minQuantity: Math.max(0, Number(stMin) || 1),
      unitCostFcfa: Math.max(0, Number(stCost) || 0),
      location: stLoc.trim() || 'Magasin principal',
      unit: stUnit.trim() || 'unité',
    };
    if (editingStockId && onUpdateStockPart) {
      onUpdateStockPart(editingStockId, payload);
      onToast('Article stock mis à jour.');
    } else {
      onAddStockPart(payload);
      onToast('Article ajouté au magasin.');
    }
    setIsStockFormOpen(false);
  };

  const openTasks = useMemo(
    () => state.tasks.filter((t) => !isTaskClosedStatus(t.status) && t.status !== 'ANNULEE'),
    [state.tasks]
  );

  return (
    <div className="space-y-4">
      {/* Sous-onglets Magasin & Stocks */}
      <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746]">
          {(
            [
              { id: 'VOUCHERS', label: `Bons & Caisse (${state.vouchers.length})` },
              { id: 'MISSING', label: `Pièces manquantes (${state.missingParts.filter((p) => p.status !== 'MONTEE').length})` },
              { id: 'STOCK', label: `Stock magasin (${state.stockParts.length})` },
              { id: 'MOVEMENTS', label: `Mouvements (${state.stockMovements.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 h-7 rounded text-xs font-semibold cursor-pointer whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-[#2457D6] text-white'
                  : 'text-slate-600 dark:text-[#9AAAB6] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'VOUCHERS' && (
          <button
            type="button"
            onClick={() => setIsVoucherFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Nouveau bon papier / numérique</span>
          </button>
        )}
        {subTab === 'MISSING' && (
          <button
            type="button"
            onClick={() => setIsMissingFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Déclarer pièce manquante</span>
          </button>
        )}
        {subTab === 'STOCK' && (
          <button
            type="button"
            onClick={openCreateStock}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouvelle référence stock</span>
          </button>
        )}
      </div>

      {/* ONGLET 1 : BONS PAPIER & CAISSE */}
      {subTab === 'VOUCHERS' && (
        <div className="space-y-4">
          {isVoucherFormOpen && (
            <form
              onSubmit={handleCreateVoucher}
              className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 space-y-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#293746]">
                <h3 className="text-xs font-bold uppercase tracking-wide">Archiver un bon de sortie / caisse</h3>
                <button type="button" onClick={() => setIsVoucherFormOpen(false)} className="text-slate-400 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Mode</label>
                  <select value={vMode} onChange={(e) => setVMode(e.target.value as any)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                    <option value="PHOTO_PAPIER">Photo bon papier reçu</option>
                    <option value="NUMERIQUE">Bon numérique</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Équipement</label>
                  <select value={vAssetId} onChange={(e) => setVAssetId(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                    <option value="">— Atelier général —</option>
                    {state.assets.map((a) => (
                      <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Opérateur (remettant)</label>
                  <input type="text" value={vOperator} onChange={(e) => setVOperator(e.target.value)} placeholder="Nom opérateur" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Maintenancier signataire</label>
                  <input type="text" value={vTech} onChange={(e) => setVTech(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold mb-1">Pièce(s) demandée(s)</label>
                  <input type="text" value={vPartDesc} onChange={(e) => setVPartDesc(e.target.value)} placeholder="Courroie SPB 1800, roulement 6205..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Référence / Qté</label>
                  <div className="flex gap-1.5">
                    <input type="text" value={vPartRef} onChange={(e) => setVPartRef(e.target.value)} placeholder="Réf." className="flex-1 h-9 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                    <input type="number" min={1} value={vPartQty} onChange={(e) => setVPartQty(e.target.value)} className="w-16 h-9 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Scan / Photo du bon</label>
                  <label className="h-9 px-2.5 rounded-md border border-dashed border-slate-400 dark:border-[#354857] flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-[#263744]">
                    <Camera className="w-3.5 h-3.5" />
                    <span>{vPhotoUrl ? 'Photo prête' : 'Photographier / choisir'}</span>
                    <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handlePhotoUpload(e.target.files?.[0])} />
                  </label>
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-[11px] font-semibold mb-1">Notes / Observations magasin</label>
                  <input type="text" value={vNotes} onChange={(e) => setVNotes(e.target.value)} placeholder="N° de dossier caisse, remarques..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                </div>
              </div>
              {vPhotoUrl && (
                <div className="flex items-center gap-3">
                  <img src={vPhotoUrl} alt="Aperçu bon" className={`mp-preserve-white h-24 w-auto rounded border object-contain bg-white ${vEnhance ? 'contrast-125 grayscale-[0.3]' : ''}`} />
                  <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input type="checkbox" checked={vEnhance} onChange={(e) => setVEnhance(e.target.checked)} className="accent-[#2457D6]" />
                    <span>Renforcer le contraste du scan papier</span>
                  </label>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsVoucherFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
                <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">Enregistrer le bon</button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
            {state.vouchers.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Package className="w-6 h-6 text-slate-400 mx-auto" />
                <div className="text-xs font-semibold">Aucun bon de sortie enregistré</div>
                <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                  Suivez le circuit complet : réception bon opérateur → signature tactile → dépôt caisse → pièces récupérées.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                      <th className="py-2.5 px-3">N° Bon</th>
                      <th className="py-2.5 px-3">Équipement & pièces</th>
                      <th className="py-2.5 px-3">Opérateur → Signataire</th>
                      <th className="py-2.5 px-3">Étape circuit</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                    {state.vouchers.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-[11px]">{v.number}</div>
                          <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6]">{formatFrDate(v.date)}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{v.assetName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                            {v.lines.length > 0 ? v.lines.map((l) => `${l.designation} (×${l.quantity})`).join(' · ') : v.notes || 'Bon papier archivé'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div>{v.operatorName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">Signataire : {v.technicianName}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`font-semibold ${v.step === 'PIECES_RECUPEREES' ? 'text-emerald-600 dark:text-emerald-400' : v.step === 'DEPOSE_CAISSE' ? 'text-[#2457D6] dark:text-blue-400' : 'text-amber-600 dark:text-amber-400'}`}>
                            {STEP_LABELS[v.step]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {v.step === 'RECU' && (
                              <button type="button" onClick={() => setSigningVoucher(v)} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold cursor-pointer">
                                <PenTool className="w-3 h-3" />
                                <span>Signer</span>
                              </button>
                            )}
                            {v.step === 'SIGNE' && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateVoucher(v.id, { step: 'DEPOSE_CAISSE' });
                                  onToast(`Bon ${v.number} déposé à la caisse.`);
                                }}
                                className="h-7 px-2.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Déposer caisse
                              </button>
                            )}
                            {v.step === 'DEPOSE_CAISSE' && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateVoucher(v.id, { step: 'PIECES_RECUPEREES' });
                                  onToast(`Pièces du bon ${v.number} marquées récupérées.`);
                                }}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                <span>Récupérées</span>
                              </button>
                            )}
                            {(v.photoDataUrl || v.signatureDataUrl) && (
                              <button
                                type="button"
                                onClick={() => setInspectVoucher(v)}
                                className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer"
                                title="Voir photo / signature"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await exportVoucherPdf(v, state.settings);
                                onToast(`PDF ${v.number} téléchargé.`);
                              }}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer"
                              title="Exporter PDF"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteKey === `v:${v.id}` ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteVoucher(v.id);
                                  setConfirmDeleteKey(null);
                                }}
                                className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Confirmer
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(`v:${v.id}`)}
                                className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ONGLET 2 : PIÈCES MANQUANTES */}
      {subTab === 'MISSING' && (
        <div className="space-y-4">
          {isMissingFormOpen && (
            <form onSubmit={handleCreateMissing} className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold mb-1">Nom de la pièce manquante *</label>
                <input type="text" value={mpName} onChange={(e) => setMpName(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Équipement</label>
                <select value={mpAssetId} onChange={(e) => setMpAssetId(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                  <option value="">— Atelier —</option>
                  {state.assets.map((a) => (<option key={a.id} value={a.id}>{a.code} — {a.name}</option>))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">OT bloqué lié (déblocage auto)</label>
                <select value={mpTaskId} onChange={(e) => setMpTaskId(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                  <option value="">— Aucun OT lié —</option>
                  {openTasks.map((t) => (<option key={t.id} value={t.id}>{t.workOrderNumber || t.assetName} — {t.title}</option>))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Référence</label>
                <input type="text" value={mpRef} onChange={(e) => setMpRef(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Quantité / P.U.</label>
                <div className="flex gap-1.5">
                  <input type="number" min={1} value={mpQty} onChange={(e) => setMpQty(e.target.value)} className="w-20 h-9 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
                  <input type="number" min={0} value={mpCost} onChange={(e) => setMpCost(e.target.value)} placeholder={state.settings.currency} className="flex-1 h-9 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Urgence</label>
                <select value={mpUrgency} onChange={(e) => setMpUrgency(e.target.value as TaskPriority)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                  <option value="URGENTE">Urgente (Machine bloquée)</option>
                  <option value="HAUTE">Haute</option>
                  <option value="NORMALE">Normale</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Fournisseur</label>
                <input type="text" list="mp-suppliers-list" value={mpSupplier} onChange={(e) => setMpSupplier(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
                <datalist id="mp-suppliers-list">
                  {state.suppliers.map((s) => (<option key={s.id} value={s.name} />))}
                </datalist>
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button type="button" onClick={() => setIsMissingFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
                <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] text-white text-xs font-semibold cursor-pointer">Enregistrer</button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
            {state.missingParts.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
                Aucune pièce manquante en attente d’approvisionnement.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                      <th className="py-2.5 px-3">Pièce & référence</th>
                      <th className="py-2.5 px-3">Équipement</th>
                      <th className="py-2.5 px-3 text-right">Qté</th>
                      <th className="py-2.5 px-3 text-right">Coût estimé</th>
                      <th className="py-2.5 px-3">Statut</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                    {state.missingParts.map((part) => (
                      <tr key={part.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{part.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{part.reference} · {part.supplier || 'Fournisseur N/R'}</div>
                        </td>
                        <td className="py-2.5 px-3">{part.assetName}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{part.quantity}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{formatFcfa(part.quantity * part.unitCostFcfa, state.settings.currency)}</td>
                        <td className="py-2.5 px-3">
                          <select
                            value={part.status}
                            onChange={(e) => onUpdateMissingPart(part.id, { status: e.target.value as MissingPartStatus })}
                            className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-semibold"
                          >
                            {Object.entries(MISSING_LABELS).map(([k, lbl]) => (<option key={k} value={k}>{lbl}</option>))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {confirmDeleteKey === `mp:${part.id}` ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMissingPart(part.id);
                                setConfirmDeleteKey(null);
                              }}
                              className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(`mp:${part.id}`)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ONGLET 3 : STOCK MAGASIN (TRANSACTIONNEL + ÉDITION) */}
      {subTab === 'STOCK' && (
        <div className="space-y-4">
          {isStockFormOpen && (
            <form onSubmit={handleSubmitStock} className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Référence</label>
                <input type="text" value={stRef} onChange={(e) => setStRef(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-mono" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold mb-1">Désignation *</label>
                <input type="text" value={stName} onChange={(e) => setStName(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Catégorie</label>
                <input type="text" value={stCat} onChange={(e) => setStCat(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Quantité</label>
                <input type="number" min={0} value={stQty} onChange={(e) => setStQty(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Seuil d’alerte</label>
                <input type="number" min={0} value={stMin} onChange={(e) => setStMin(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">P.U. ({state.settings.currency})</label>
                <input type="number" min={0} value={stCost} onChange={(e) => setStCost(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Casier / Emplacement</label>
                <input type="text" value={stLoc} onChange={(e) => setStLoc(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button type="button" onClick={() => setIsStockFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
                <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] text-white text-xs font-semibold cursor-pointer">
                  {editingStockId ? 'Mettre à jour' : 'Enregistrer'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
            {state.stockParts.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
                Aucune référence enregistrée dans le stock magasin.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                      <th className="py-2.5 px-3">Référence</th>
                      <th className="py-2.5 px-3">Désignation</th>
                      <th className="py-2.5 px-3">Casier</th>
                      <th className="py-2.5 px-3 text-right">P.U.</th>
                      <th className="py-2.5 px-3 text-center">Stock / Seuil</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                    {state.stockParts.map((sp) => {
                      const low = sp.quantity <= sp.minQuantity;
                      return (
                        <tr key={sp.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60">
                          <td className="py-2.5 px-3 font-mono font-bold text-[11px]">{sp.reference}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold">{sp.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{sp.category}</div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-[#9AAAB6]">{sp.location}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{formatFcfa(sp.unitCostFcfa, state.settings.currency)}</td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="inline-flex items-center gap-2 tabular-nums">
                              <button type="button" onClick={() => onAdjustStock(sp.id, -1)} className="w-6 h-6 rounded border border-slate-300 dark:border-[#354857] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer">
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className={`min-w-[38px] font-bold ${low ? 'text-red-600 dark:text-red-400' : ''}`}>
                                {sp.quantity} <span className="text-[10px] font-normal text-slate-400">/{sp.minQuantity}</span>
                              </span>
                              <button type="button" onClick={() => onAdjustStock(sp.id, 1)} className="w-6 h-6 rounded border border-slate-300 dark:border-[#354857] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer">
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {onUpdateStockPart && (
                                <button type="button" onClick={() => openEditStock(sp)} className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer" title="Modifier">
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {confirmDeleteKey === `stk:${sp.id}` ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteStockPart(sp.id);
                                    setConfirmDeleteKey(null);
                                  }}
                                  className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Confirmer
                                </button>
                              ) : (
                                <button type="button" onClick={() => setConfirmDeleteKey(`stk:${sp.id}`)} className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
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
      )}

      {/* ONGLET 4 : JOURNAL TRANSACTIONNEL DES MOUVEMENTS DE STOCK (§13) */}
      {subTab === 'MOVEMENTS' && (
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
          {state.stockMovements.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <History className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold">Aucun mouvement de stock enregistré</div>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                Chaque entrée, sortie manuelle ou consommation sur Ordre de Travail est tracée ici automatiquement.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Pièce</th>
                    <th className="py-2.5 px-3">Type / Motif</th>
                    <th className="py-2.5 px-3 text-right">Variation</th>
                    <th className="py-2.5 px-3 text-right">Solde après</th>
                    <th className="py-2.5 px-3">Intervenant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                  {state.stockMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                        {new Date(m.createdAt).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-mono font-bold text-[11px]">{m.partReference}</span> · {m.partName}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-semibold">{m.movementType}</span>
                        {m.reason ? ` — ${m.reason}` : ''}
                      </td>
                      <td className={`py-2 px-3 text-right font-bold tabular-nums ${m.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {m.delta >= 0 ? `+${m.delta}` : m.delta}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold tabular-nums">{m.quantityAfter}</td>
                      <td className="py-2 px-3 text-slate-500 dark:text-[#9AAAB6]">{m.technicianName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODALE INSPECTION PHOTO & SIGNATURE DU BON */}
      {inspectVoucher && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99990] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between">
              <span className="text-xs font-bold">Justificatifs · {inspectVoucher.number}</span>
              <button type="button" onClick={() => setInspectVoucher(null)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
              {inspectVoucher.photoDataUrl && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">Scan bon papier</div>
                  <img src={inspectVoucher.photoDataUrl} alt="Bon papier" className="mp-preserve-white w-full max-h-72 object-contain rounded border bg-white p-1" />
                </div>
              )}
              {inspectVoucher.signatureDataUrl && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                    Signature maintenancier ({inspectVoucher.technicianName})
                  </div>
                  <img src={inspectVoucher.signatureDataUrl} alt="Signature" className="mp-preserve-white w-full max-h-36 object-contain rounded border bg-white p-2" />
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODALE SIGNATURE TACTILE (canvas protégé mp-preserve-white pour visibilité parfaite en mode sombre) */}
      {signingVoucher && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99990] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between">
              <div>
                <div className="text-xs font-mono font-bold text-[#2457D6] dark:text-blue-400">
                  Signature maintenancier · {signingVoucher.number}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{signingVoucher.assetName}</div>
              </div>
              <button type="button" onClick={() => setSigningVoucher(null)} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-600 dark:text-[#9AAAB6]">
                Signez au doigt ou à la souris dans le cadre blanc ci-dessous :
              </p>
              <canvas
                ref={canvasRef}
                width={420}
                height={160}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
                className="mp-preserve-white w-full h-40 rounded-md border border-slate-300 bg-white touch-none cursor-crosshair"
              />
              <div className="flex items-center justify-between gap-2">
                <button type="button" onClick={clearCanvas} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer">
                  Effacer
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setSigningVoucher(null)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer">
                    Annuler
                  </button>
                  <button type="button" onClick={confirmSignature} className="h-8 px-4 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                    Valider la signature
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
