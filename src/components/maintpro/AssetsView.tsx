import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  FileDown,
  History,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  MachineStatus,
  MaintAsset,
  MaintProState,
  addDaysIso,
  formatFcfa,
  formatFrDate,
  formatIsoDate,
} from './types';
import { exportAssetQrSheetPdf } from '../../utils/maintproExport';

interface AssetsViewProps {
  state: MaintProState;
  onAddAsset: (asset: Omit<MaintAsset, 'id'>) => void;
  onUpdateAsset: (assetId: string, patch: Partial<MaintAsset>) => void;
  onDeleteAsset: (assetId: string) => void;
  onAddCategory: (category: string) => void;
  onQuickReportBreakdown: (asset: MaintAsset) => void;
  onToast: (msg: string) => void;
}

export const AssetsView: React.FC<AssetsViewProps> = ({
  state,
  onAddAsset,
  onUpdateAsset,
  onDeleteAsset,
  onAddCategory,
  onQuickReportBreakdown,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [showNewCatInput, setShowNewCatInput] = useState(false);

  // Formulaire machine
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState(state.settings.categories[0] || 'Machines de production');
  const [brandModel, setBrandModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<MachineStatus>('EN_MARCHE');
  const [preventiveEveryDays, setPreventiveEveryDays] = useState('30');
  const [notes, setNotes] = useState('');

  // Modales Carnet de santé & QR
  const [historyAsset, setHistoryAsset] = useState<MaintAsset | null>(null);
  const [qrAsset, setQrAsset] = useState<MaintAsset | null>(null);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string>('');

  useEffect(() => {
    if (!qrAsset) {
      setQrPreviewUrl('');
      return;
    }
    QRCode.toDataURL(`MAINTPRO://asset/${qrAsset.id}|${qrAsset.code}|${qrAsset.name}`, {
      width: 240,
      margin: 2,
    })
      .then(setQrPreviewUrl)
      .catch(() => setQrPreviewUrl(''));
  }, [qrAsset]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.assets.filter((a) => {
      if (selectedCategory !== 'ALL' && a.category !== selectedCategory) return false;
      if (q) {
        return (
          a.name.toLowerCase().includes(q) ||
          a.code.toLowerCase().includes(q) ||
          a.location.toLowerCase().includes(q) ||
          a.brandModel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.assets, selectedCategory, searchQuery]);

  const openCreate = () => {
    setEditingAssetId(null);
    setCode(`MCH-${String(state.assets.length + 1).padStart(2, '0')}`);
    setName('');
    setCategory(state.settings.categories[0] || 'Machines de production');
    setBrandModel('');
    setSerialNumber('');
    setLocation('');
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
    setStatus(asset.status);
    setPreventiveEveryDays(String(asset.preventiveEveryDays || 30));
    setNotes(asset.notes || '');
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      onToast('Veuillez indiquer le nom et le code de l’équipement.');
      return;
    }
    if (editingAssetId) {
      onUpdateAsset(editingAssetId, {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        category,
        brandModel: brandModel.trim(),
        serialNumber: serialNumber.trim(),
        location: location.trim(),
        status,
        preventiveEveryDays: Number(preventiveEveryDays) || 30,
        notes: notes.trim(),
      });
      onToast('Fiche équipement mise à jour.');
    } else {
      onAddAsset({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        category,
        brandModel: brandModel.trim(),
        serialNumber: serialNumber.trim(),
        location: location.trim() || 'Atelier principal',
        status,
        preventiveEveryDays: Number(preventiveEveryDays) || 30,
        lastMaintenanceDate: todayIso,
        notes: notes.trim(),
      });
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
    onToast(`Catégorie "${clean}" créée.`);
  };

  const handlePrintAllQr = async () => {
    if (state.assets.length === 0) return;
    await exportAssetQrSheetPdf(state.assets, state.settings);
    onToast('Planche A4 des QR Codes téléchargée.');
  };

  const historyTasks = useMemo(() => {
    if (!historyAsset) return [];
    return state.tasks
      .filter((t) => t.assetId === historyAsset.id || t.assetName === historyAsset.name)
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  }, [historyAsset, state.tasks]);

  return (
    <div className="space-y-4">
      {/* Barre supérieure : Catégories libres + Recherche + Actions */}
      <div className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher machine, code, zone..."
              className="h-8 pl-8 pr-3 w-56 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0b1120] text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-[#0051c3]"
          >
            <option value="ALL">Toutes les catégories ({state.assets.length})</option>
            {state.settings.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {showNewCatInput ? (
            <div className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newCategoryInput}
                onChange={(e) => setNewCategoryInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateCategory()}
                placeholder="Nom catégorie..."
                className="h-8 px-2.5 w-36 rounded-md border border-[#0051c3] bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none"
              />
              <button
                type="button"
                onClick={handleCreateCategory}
                className="h-8 px-2.5 rounded-md bg-[#0051c3] text-white text-xs font-semibold cursor-pointer"
              >
                OK
              </button>
              <button
                type="button"
                onClick={() => setShowNewCatInput(false)}
                className="h-8 px-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs text-slate-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowNewCatInput(true)}
              className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              + Catégorie libre
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintAllQr}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Planche QR A4</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter un équipement</span>
          </button>
        </div>
      </div>

      {/* Formulaire équipement */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingAssetId ? 'Modifier la fiche équipement' : 'Nouvel équipement atelier'}
            </h3>
            <button type="button" onClick={() => setIsFormOpen(false)} className="text-slate-500 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Code</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Nom de la machine</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex : Presse Hydraulique PH-05, Groupe CAT 100 kVA..."
                required
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              >
                {state.settings.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Marque / Modèle</label>
              <input
                type="text"
                value={brandModel}
                onChange={(e) => setBrandModel(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">N° Série</label>
              <input
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Emplacement / Zone</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex : Hall A — Ligne 2"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Préventif tous les (jours)</label>
              <input
                type="number"
                min={1}
                value={preventiveEveryDays}
                onChange={(e) => setPreventiveEveryDays(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums text-slate-900 dark:text-slate-100 outline-none focus:border-[#0051c3]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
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
        </form>
      )}

      {/* Tableau parc équipements style Moyennes */}
      <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">Code</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 min-w-[200px]">Machine & catégorie</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Zone</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">Prochain préventif</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Statut</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
              {filteredAssets.map((asset) => {
                const nextPrevIso = addDaysIso(asset.lastMaintenanceDate, asset.preventiveEveryDays || 30);
                const prevSoon = nextPrevIso <= addDaysIso(todayIso, 3);
                const assetTaskCount = state.tasks.filter((t) => t.assetId === asset.id).length;

                return (
                  <tr key={asset.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {asset.code}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-900 dark:text-white">{asset.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {asset.category} · {asset.brandModel || 'Modèle non précisé'} · {assetTaskCount} intervention(s)
                      </div>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      {asset.location}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 tabular-nums whitespace-nowrap">
                      <span className={prevSoon ? 'font-bold text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'}>
                        {formatFrDate(nextPrevIso)}
                      </span>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        Tous les {asset.preventiveEveryDays} j
                      </div>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <select
                        value={asset.status}
                        onChange={(e) => onUpdateAsset(asset.id, { status: e.target.value as MachineStatus })}
                        className={`h-7 px-2 rounded border text-xs font-semibold bg-white dark:bg-[#0b1120] outline-none cursor-pointer ${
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
                          className="px-2 py-1 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-[11px] font-semibold cursor-pointer"
                          title="Signaler une panne sur cette machine"
                        >
                          Panne
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryAsset(asset)}
                          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          title="Carnet de santé & historique"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrAsset(asset)}
                          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-[#0051c3] dark:text-blue-400 cursor-pointer"
                          title="QR Code étiquette"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(asset)}
                          className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Modifier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAsset(asset.id)}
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

      {/* MODALE CARNET DE SANTÉ MACHINE */}
      {historyAsset && (
        <div className="fixed inset-0 z-[120] bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] rounded-lg bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-mono font-semibold text-[#0051c3] dark:text-blue-400">
                  Carnet de santé · {historyAsset.code}
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{historyAsset.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryAsset(null)}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Interventions</div>
                  <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {historyTasks.length}
                  </div>
                </div>
                <div className="p-3 rounded border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Arrêt cumulé</div>
                  <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {historyTasks.reduce((s, t) => s + (t.downtimeMinutes || 0), 0)} min
                  </div>
                </div>
                <div className="p-3 rounded border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Coût cumulé</div>
                  <div className="text-lg font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatFcfa(
                      historyTasks.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0),
                      state.settings.currency
                    )}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                {historyTasks.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucune panne ou intervention enregistrée sur cette machine.
                  </p>
                ) : (
                  historyTasks.map((t) => (
                    <div key={t.id} className="p-3.5 text-xs flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{t.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {formatFrDate(t.scheduledDate)} · Arrêt {t.downtimeMinutes} min · {formatFcfa(t.estimatedCostFcfa, state.settings.currency)}
                        </div>
                      </div>
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          t.status === 'RESOLUE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {t.status === 'RESOLUE' ? 'Résolue' : 'En cours'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODALE QR CODE ÉTIQUETTE */}
      {qrAsset && (
        <div className="fixed inset-0 z-[120] bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-lg bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Étiquette QR · {qrAsset.code}
              </span>
              <button type="button" onClick={() => setQrAsset(null)} className="text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 flex flex-col items-center text-center space-y-3">
              {qrPreviewUrl && (
                <img
                  src={qrPreviewUrl}
                  alt={`QR ${qrAsset.name}`}
                  className="w-48 h-48 border border-slate-200 rounded p-2 bg-white"
                />
              )}
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{qrAsset.name}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {qrAsset.location} · S/N {qrAsset.serialNumber || '—'}
                </div>
              </div>
              <div className="w-full flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onQuickReportBreakdown(qrAsset);
                    setQrAsset(null);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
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
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Imprimer PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
