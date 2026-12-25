import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Cog,
  FileDown,
  History,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AssetCriticality,
  MachineStatus,
  MaintAsset,
  MaintProState,
  addDaysIso,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
  isTaskClosedStatus,
} from './types';
import { exportAssetQrSheetPdf } from '../../utils/maintproExport';
import { MaintProAPI } from '../../services/maintProApi';

interface AssetsViewProps {
  state: MaintProState;
  selectedSiteId?: string;
  onAddAsset: (asset: Omit<MaintAsset, 'id'>) => void;
  onUpdateAsset: (assetId: string, patch: Partial<MaintAsset>) => void;
  onDeleteAsset: (assetId: string) => void;
  onAddCategory: (category: string) => void;
  onQuickReportBreakdown: (asset: MaintAsset) => void;
  onReloadCloud?: () => void;
  onToast: (msg: string) => void;
}

export const AssetsView: React.FC<AssetsViewProps> = ({
  state,
  selectedSiteId = '',
  onAddAsset,
  onUpdateAsset,
  onDeleteAsset,
  onAddCategory,
  onQuickReportBreakdown,
  onReloadCloud,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MachineStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [showNewCatInput, setShowNewCatInput] = useState(false);

  // Import CSV modal
  const [csvReport, setCsvReport] = useState<{
    importedCount: number;
    rejectedCount: number;
    rejected: Array<{ line: number; code: string; reason: string }>;
  } | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Formulaire équipement complet (§7)
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState(state.settings.categories[0] || 'Machines de production');
  const [brandModel, setBrandModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [location, setLocation] = useState('');
  const [siteId, setSiteId] = useState('');
  const [parentAssetId, setParentAssetId] = useState('');
  const [criticality, setCriticality] = useState<AssetCriticality>('B');
  const [commissioningDate, setCommissioningDate] = useState('');
  const [warrantyUntil, setWarrantyUntil] = useState('');
  const [status, setStatus] = useState<MachineStatus>('EN_MARCHE');
  const [preventiveEveryDays, setPreventiveEveryDays] = useState('30');
  const [notes, setNotes] = useState('');

  // Modales Carnet de santé & QR
  const [historyAsset, setHistoryAsset] = useState<MaintAsset | null>(null);
  const [qrAsset, setQrAsset] = useState<MaintAsset | null>(null);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string>('');

  const siteMap = useMemo(() => Object.fromEntries(state.sites.map((s) => [s.id, s])), [state.sites]);
  const assetMap = useMemo(() => Object.fromEntries(state.assets.map((a) => [a.id, a])), [state.assets]);

  useEffect(() => {
    if (!qrAsset) {
      setQrPreviewUrl('');
      return;
    }
    const payload = qrAsset.qrToken
      ? `${window.location.origin}/api/maintpro/qr/${encodeURIComponent(qrAsset.qrToken)}`
      : `MAINTPRO://asset/${qrAsset.code}`;
    QRCode.toDataURL(payload, { width: 240, margin: 2 })
      .then(setQrPreviewUrl)
      .catch(() => setQrPreviewUrl(''));
  }, [qrAsset]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.assets.filter((a) => {
      if (selectedSiteId && a.siteId !== selectedSiteId) return false;
      if (selectedCategory !== 'ALL' && a.category !== selectedCategory) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (q) {
        return (
          a.name.toLowerCase().includes(q) ||
          a.code.toLowerCase().includes(q) ||
          a.location.toLowerCase().includes(q) ||
          a.brandModel.toLowerCase().includes(q) ||
          a.serialNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.assets, selectedSiteId, selectedCategory, statusFilter, searchQuery]);

  const openCreate = () => {
    setEditingAssetId(null);
    setCode(`EQ-${String(state.assets.length + 1).padStart(3, '0')}`);
    setName('');
    setCategory(state.settings.categories[0] || 'Machines de production');
    setBrandModel('');
    setSerialNumber('');
    setLocation('');
    setSiteId(selectedSiteId || '');
    setParentAssetId('');
    setCriticality('B');
    setCommissioningDate('');
    setWarrantyUntil('');
    setStatus('EN_MARCHE');
    setPreventiveEveryDays('30');
    setNotes('');
    setIsFormOpen(true);
  };

  const openEdit = (asset: MaintAsset) => {
    setEditingAssetId(asset.id);
    setCode(asset.code);
    setName(asset.name);
    setCategory(asset.category);
    setBrandModel(asset.brandModel);
    setSerialNumber(asset.serialNumber);
    setLocation(asset.location);
    setSiteId(asset.siteId || '');
    setParentAssetId(asset.parentAssetId || '');
    setCriticality(asset.criticality || 'B');
    setCommissioningDate(asset.commissioningDate || '');
    setWarrantyUntil(asset.warrantyUntil || '');
    setStatus(asset.status);
    setPreventiveEveryDays(String(asset.preventiveEveryDays || 30));
    setNotes(asset.notes || '');
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      onToast('Indiquez le code et le nom de l’équipement.');
      return;
    }
    const payload = {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      category,
      brandModel: brandModel.trim(),
      serialNumber: serialNumber.trim(),
      location: location.trim() || 'Atelier principal',
      siteId: siteId || undefined,
      parentAssetId: parentAssetId || undefined,
      criticality,
      commissioningDate: commissioningDate || undefined,
      warrantyUntil: warrantyUntil || undefined,
      status,
      preventiveEveryDays: Math.max(1, Number(preventiveEveryDays) || 30),
      notes: notes.trim(),
    };
    if (editingAssetId) {
      onUpdateAsset(editingAssetId, payload);
      onToast('Fiche équipement mise à jour.');
    } else {
      onAddAsset({ ...payload, lastMaintenanceDate: todayIso });
      onToast('Équipement ajouté au parc.');
    }
    setIsFormOpen(false);
  };

  const handleCreateCategory = () => {
    const clean = newCategoryInput.trim();
    if (!clean) return;
    onAddCategory(clean);
    setCategory(clean);
    setNewCategoryInput('');
    setShowNewCatInput(false);
    onToast(`Catégorie « ${clean} » ajoutée.`);
  };

  const handlePrintAllQr = async () => {
    if (filteredAssets.length === 0) {
      onToast('Ajoutez au moins un équipement avant d’imprimer la planche QR.');
      return;
    }
    await exportAssetQrSheetPdf(filteredAssets, state.settings);
    onToast('Planche A4 des QR Codes téléchargée.');
  };

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 512 * 1024) {
      onToast('Fichier CSV trop volumineux (max 512 Ko).');
      return;
    }
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        onToast('Fichier CSV vide (en-tête + au moins 1 ligne attendus : code;nom;categorie;zone;criticite).');
        return;
      }
      const cleanCsvCell = (raw: string) =>
        raw.trim().replace(/^"|"$/g, '').replace(/^[\s\u0000-\u001F]*[=+\-@]+/, '').trim();
      const sep = lines[0].includes(';') ? ';' : ',';
      const rows = lines.slice(1, 251).map((line) => {
        const cols = line.split(sep).map(cleanCsvCell);
        return {
          code: cols[0] || '',
          name: cols[1] || '',
          category: cols[2] || 'Équipements',
          location: cols[3] || '',
          criticality: cols[4] || 'B',
          brandModel: cols[5] || '',
          serialNumber: cols[6] || '',
          preventiveEveryDays: Number(cols[7]) || 30,
        };
      });
      const res = await MaintProAPI.importAssetsCsv(rows);
      setCsvReport({
        importedCount: res.importedCount,
        rejectedCount: res.rejectedCount,
        rejected: res.rejected || [],
      });
      if (res.importedCount > 0) onReloadCloud?.();
      onToast(`Import CSV : ${res.importedCount} importé(s), ${res.rejectedCount} rejeté(s).`);
    } catch (err: any) {
      onToast(err?.message || 'Erreur lors de l’import CSV.');
    }
  };

  const historyTasks = useMemo(() => {
    if (!historyAsset) return [];
    return state.tasks
      .filter((t) => t.assetId === historyAsset.id || t.assetName === historyAsset.name)
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  }, [historyAsset, state.tasks]);

  return (
    <div className="space-y-4">
      {/* Barre d'outils */}
      <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher code, machine, zone, n° série..."
              className="h-8 pl-8 pr-3 w-56 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs outline-none focus:border-[#2457D6]"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-medium outline-none"
          >
            <option value="ALL">Toutes catégories ({state.assets.length})</option>
            {state.settings.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-medium outline-none"
          >
            <option value="ALL">Tous états</option>
            <option value="EN_MARCHE">En marche</option>
            <option value="EN_MAINTENANCE">En maintenance</option>
            <option value="A_LARRET">À l’arrêt</option>
          </select>

          {showNewCatInput ? (
            <div className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newCategoryInput}
                onChange={(e) => setNewCategoryInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateCategory()}
                placeholder="Nom catégorie..."
                className="h-8 px-2.5 w-36 rounded-md border border-[#2457D6] bg-white dark:bg-[#141E27] text-xs outline-none"
              />
              <button
                type="button"
                onClick={handleCreateCategory}
                className="h-8 px-2.5 rounded-md bg-[#2457D6] text-white text-xs font-semibold cursor-pointer"
              >
                OK
              </button>
              <button
                type="button"
                onClick={() => setShowNewCatInput(false)}
                className="h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewCatInput(true)}
              className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              + Catégorie
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input ref={csvInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            title="Colonnes CSV : code;nom;categorie;zone;criticite;marque;serie;preventif_jours"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            disabled={filteredAssets.length === 0}
            onClick={handlePrintAllQr}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Planche QR</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter un équipement</span>
          </button>
        </div>
      </div>

      {/* Rapport Import CSV */}
      {csvReport && (
        <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-bold">
              Résultat import CSV : {csvReport.importedCount} importé(s), {csvReport.rejectedCount} ligne(s) rejetée(s)
            </span>
            <button type="button" onClick={() => setCsvReport(null)} className="text-slate-400 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          {csvReport.rejected.length > 0 && (
            <ul className="text-[11px] text-amber-700 dark:text-amber-300 list-disc pl-4 space-y-0.5 max-h-28 overflow-y-auto">
              {csvReport.rejected.slice(0, 15).map((r, i) => (
                <li key={i}>
                  Ligne {r.line} ({r.code || 'sans code'}) : {r.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Formulaire équipement complet */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#293746]">
            <h3 className="text-xs font-bold uppercase tracking-wide">
              {editingAssetId ? 'Modifier la fiche équipement' : 'Nouvel équipement du patrimoine'}
            </h3>
            <button type="button" onClick={() => setIsFormOpen(false)} className="text-slate-400 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Code unique *</label>
              <input type="text" value={code} onChange={(e) => setCode(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Désignation de l’équipement *</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : Groupe électrogène CAT 250 kVA" required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Catégorie</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                {state.settings.categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Criticité (A/B/C)</label>
              <select value={criticality} onChange={(e) => setCriticality(e.target.value as AssetCriticality)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option value="A">A — Critique (arrêt production / sécurité)</option>
                <option value="B">B — Important</option>
                <option value="C">C — Standard</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">État actuel</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as MachineStatus)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option value="EN_MARCHE">En marche</option>
                <option value="EN_MAINTENANCE">En maintenance</option>
                <option value="A_LARRET">À l’arrêt</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Site rattaché</label>
              <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option value="">— Site principal —</option>
                {state.sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Équipement parent (hiérarchie)</label>
              <select value={parentAssetId} onChange={(e) => setParentAssetId(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option value="">— Équipement racine —</option>
                {state.assets
                  .filter((a) => a.id !== editingAssetId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Marque / Modèle</label>
              <input type="text" value={brandModel} onChange={(e) => setBrandModel(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">N° de série</label>
              <input type="text" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Emplacement / Zone</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Hall A — Ligne 2" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Préventif (jours)</label>
              <input type="number" min={1} value={preventiveEveryDays} onChange={(e) => setPreventiveEveryDays(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Mise en service</label>
              <input type="date" value={commissioningDate} onChange={(e) => setCommissioningDate(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Fin de garantie</label>
              <input type="date" value={warrantyUntil} onChange={(e) => setWarrantyUntil(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Notes techniques / consignes</label>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Puissance, huile préconisée, points de vigilance..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer">
              Annuler
            </button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">
              Enregistrer
            </button>
          </div>
        </form>
      )}

      {/* Tableau parc équipements */}
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
        {filteredAssets.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <Cog className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-xs font-semibold">Aucun équipement trouvé</div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Ajoutez votre premier équipement ou importez votre parc via CSV pour générer les QR codes et suivre son carnet de santé.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                  <th className="py-2.5 px-3 whitespace-nowrap">Code / Crit.</th>
                  <th className="py-2.5 px-3 min-w-[210px]">Équipement & Hiérarchie</th>
                  <th className="py-2.5 px-3">Site / Zone</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Prochain préventif</th>
                  <th className="py-2.5 px-3">État</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746] text-xs">
                {filteredAssets.map((asset) => {
                  const nextPrevIso = addDaysIso(asset.lastMaintenanceDate || todayIso, asset.preventiveEveryDays || 30);
                  const prevSoon = nextPrevIso <= addDaysIso(todayIso, 3);
                  const assetTaskCount = state.tasks.filter((t) => t.assetId === asset.id).length;
                  const parent = asset.parentAssetId ? assetMap[asset.parentAssetId] : null;
                  const site = asset.siteId ? siteMap[asset.siteId] : null;
                  const crit = asset.criticality || 'B';

                  return (
                    <tr key={asset.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[11px]">{asset.code}</span>
                          <span
                            title={`Criticité ${crit}`}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              crit === 'A'
                                ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                : crit === 'B'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {crit}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{asset.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                          {asset.category} · {asset.brandModel || 'Modèle N/R'} · {assetTaskCount} OT
                          {parent ? ` · Sous-ensemble de ${parent.code}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-[#9AAAB6]">
                        {site && <div className="text-[10.5px] font-semibold text-[#2457D6] dark:text-blue-400">{site.name}</div>}
                        <div>{asset.location || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                        <span className={prevSoon ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
                          {formatFrDate(nextPrevIso)}
                        </span>
                        <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6]">
                          Tous les {asset.preventiveEveryDays} j
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={asset.status}
                          onChange={(e) => onUpdateAsset(asset.id, { status: e.target.value as MachineStatus })}
                          className={`mp-status-select h-7 px-2 rounded-md border text-xs font-semibold outline-none cursor-pointer ${
                            asset.status === 'EN_MARCHE'
                              ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                              : asset.status === 'A_LARRET'
                              ? 'border-red-300 dark:border-red-700 text-red-600 dark:text-red-400'
                              : 'border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          <option value="EN_MARCHE">En marche</option>
                          <option value="EN_MAINTENANCE">En maintenance</option>
                          <option value="A_LARRET">À l’arrêt</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onQuickReportBreakdown(asset)}
                            className="h-7 px-2 rounded-md border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-semibold cursor-pointer"
                          >
                            Panne
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistoryAsset(asset)}
                            className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] inline-flex items-center justify-center cursor-pointer"
                            title="Carnet de santé"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrAsset(asset)}
                            className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] text-[#2457D6] dark:text-blue-400 inline-flex items-center justify-center cursor-pointer"
                            title="QR Code sécurisé"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(asset)}
                            className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:bg-slate-100 dark:hover:bg-[#263744] inline-flex items-center justify-center cursor-pointer"
                            title="Modifier"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === asset.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteAsset(asset.id);
                                setConfirmDeleteId(null);
                              }}
                              className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Archiver
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(asset.id)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:border-red-400 text-slate-400 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                              title="Archiver l’équipement"
                            >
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

      {/* MODALE CARNET DE SANTÉ ÉQUIPEMENT */}
      {historyAsset && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99990] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono font-bold text-[#2457D6] dark:text-blue-400">
                  Carnet de santé · {historyAsset.code} · Criticité {historyAsset.criticality || 'B'}
                </div>
                <h3 className="text-sm font-bold">{historyAsset.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryAsset(null)}
                className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              {historyAsset.notes && (
                <div className="p-3 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-xs">
                  <span className="font-semibold">Notes : </span>
                  {historyAsset.notes}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-md border border-slate-200 dark:border-[#293746]">
                  <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">Interventions</div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">{historyTasks.length}</div>
                </div>
                <div className="p-3 rounded-md border border-slate-200 dark:border-[#293746]">
                  <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">Arrêt cumulé</div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {historyTasks.reduce((s, t) => s + (t.downtimeMinutes || 0), 0)} min
                  </div>
                </div>
                <div className="p-3 rounded-md border border-slate-200 dark:border-[#293746]">
                  <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">Coût cumulé</div>
                  <div className="text-lg font-bold tabular-nums mt-0.5">
                    {formatFcfa(
                      historyTasks.reduce((s, t) => s + Math.max(t.estimatedCostFcfa || 0, (t.laborCostFcfa || 0) + (t.partsCostFcfa || 0)), 0),
                      state.settings.currency
                    )}
                  </div>
                </div>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-[#293746] border border-slate-200 dark:border-[#293746] rounded-lg">
                {historyTasks.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
                    Aucune intervention enregistrée sur cet équipement.
                  </p>
                ) : (
                  historyTasks.map((t) => (
                    <div key={t.id} className="p-3.5 text-xs flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold">
                          {t.workOrderNumber ? `${t.workOrderNumber} · ` : ''}{t.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5 tabular-nums">
                          {formatFrDate(t.scheduledDate)} · {t.maintenanceType || 'CORRECTIF'} · Arrêt {t.downtimeMinutes} min ·{' '}
                          {formatFcfa(Math.max(t.estimatedCostFcfa || 0, (t.partsCostFcfa || 0) + (t.laborCostFcfa || 0)), state.settings.currency)}
                        </div>
                      </div>
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          isTaskClosedStatus(t.status)
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isTaskClosedStatus(t.status) ? 'Clôturé' : t.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODALE QR CODE ÉTIQUETTE (fond blanc protégé mp-preserve-white) */}
      {qrAsset && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99990] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between">
              <span className="text-xs font-bold">Étiquette QR sécurisée · {qrAsset.code}</span>
              <button type="button" onClick={() => setQrAsset(null)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 flex flex-col items-center text-center space-y-3">
              {qrPreviewUrl && (
                <div className="mp-preserve-white p-2.5 rounded-md border border-slate-200 bg-white">
                  <img src={qrPreviewUrl} alt={`QR ${qrAsset.name}`} className="w-48 h-48 block" />
                </div>
              )}
              <div>
                <div className="text-sm font-bold">{qrAsset.name}</div>
                <div className="text-xs text-slate-500 dark:text-[#9AAAB6]">
                  {qrAsset.location} · S/N {qrAsset.serialNumber || '—'}
                </div>
                <div className="text-[10.5px] text-slate-400 mt-1">
                  Jeton opaque protégé (aucun coût ni donnée sensible exposée au scan).
                </div>
              </div>
              <div className="w-full flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onQuickReportBreakdown(qrAsset);
                    setQrAsset(null);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Signaler panne</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await exportAssetQrSheetPdf([qrAsset], state.settings);
                    onToast('Étiquette QR PDF téléchargée.');
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Imprimer PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
