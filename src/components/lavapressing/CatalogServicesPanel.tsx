import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Layers, Plus, RefreshCw, Save, Search, Shirt, Sparkles, Tag } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { formatFCFA } from './assets';
import { LpGarment, LpGarmentCategory, LpGarmentServicePrice, LpService, LpTenant } from './types';

interface CatalogServicesPanelProps {
  tenant: LpTenant;
}

export const CatalogServicesPanel: React.FC<CatalogServicesPanelProps> = ({ tenant }) => {
  const [subTab, setSubTab] = useState<'garments' | 'services' | 'matrix'>('garments');
  const [categories, setCategories] = useState<LpGarmentCategory[]>([]);
  const [garments, setGarments] = useState<LpGarment[]>([]);
  const [services, setServices] = useState<LpService[]>([]);
  const [prices, setPrices] = useState<LpGarmentServicePrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingCell, setSavingCell] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [actionError, setActionError] = useState('');

  // Filtres catalogue vêtements
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [newCatName, setNewCatName] = useState('');
  const [newGar, setNewGar] = useState({ name: '', category_id: '', default_price_xof: 500, description: '' });
  const [newSvc, setNewSvc] = useState({
    name: '',
    default_price_xof: 500,
    duration_hours: 48,
    description: '',
    conditions_text: '',
  });
  const [draftMatrix, setDraftMatrix] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.getCatalog();
      setCategories(res.categories || []);
      setGarments(res.garments || []);
      setServices(res.services || []);
      setPrices(res.prices || []);
      if (!newGar.category_id && res.categories?.[0]?.id) {
        setNewGar((prev) => ({ ...prev, category_id: res.categories[0].id }));
      }
      const nextDraft: Record<string, string> = {};
      for (const p of res.prices || []) {
        nextDraft[`${p.garment_id}::${p.service_id}`] = String(p.price_xof);
      }
      setDraftMatrix(nextDraft);
    } catch (err: any) {
      setActionError(err?.message || 'Impossible de charger le catalogue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flashSaved = (msg: string) => {
    setActionError('');
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(''), 2600);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await lavaPressingApi.createCategory({ name: newCatName.trim() });
      setNewCatName('');
      flashSaved('Catégorie ajoutée.');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter la catégorie.');
    }
  };

  const handleAddGarment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGar.name.trim() || !newGar.category_id) return;
    try {
      await lavaPressingApi.createGarment(newGar);
      setNewGar((prev) => ({ ...prev, name: '', description: '' }));
      flashSaved('Vêtement ajouté au catalogue.');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter le vêtement.');
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSvc.name.trim()) return;
    try {
      await lavaPressingApi.createService(newSvc);
      setNewSvc({ name: '', default_price_xof: 500, duration_hours: 48, description: '', conditions_text: '' });
      flashSaved('Service ajouté.');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter le service.');
    }
  };

  const handleSaveMatrixCell = async (garmentId: string, serviceId: string) => {
    const key = `${garmentId}::${serviceId}`;
    const val = Math.max(0, Math.round(Number(draftMatrix[key] || 0)));
    setSavingCell(key);
    try {
      await lavaPressingApi.setMatrixPrice(garmentId, serviceId, val);
      flashSaved('Tarif enregistré pour les prochaines commandes.');
      load();
    } catch (err: any) {
      setActionError(err?.message || 'Erreur lors de la sauvegarde du tarif.');
    } finally {
      setSavingCell('');
    }
  };

  const filteredGarments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return garments.filter((g) => {
      if (categoryFilter && g.category_id !== categoryFilter) return false;
      if (q && !g.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [garments, searchQuery, categoryFilter]);

  return (
    <div className="space-y-5">
      {/* En-tête épuré */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Vêtements, services et tarifs</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Définissez vos articles et tarifs : toute modification ne s’applique qu’aux nouvelles commandes.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              {savedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
            title="Actualiser"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Contrôle segmenté */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'garments', label: `Vêtements (${garments.length})`, icon: Shirt },
          { id: 'services', label: `Services et délais (${services.length})`, icon: Sparkles },
          { id: 'matrix', label: 'Grille tarifaire', icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'garments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Formulaires de création */}
          <div className="space-y-4">
            <form onSubmit={handleAddGarment} className="rounded-xl bg-white border border-slate-200 p-5 space-y-3.5">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#EA580C]" />
                Ajouter un vêtement
              </h2>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nom de l’article *</label>
                <input
                  required
                  type="text"
                  value={newGar.name}
                  onChange={(e) => setNewGar({ ...newGar, name: e.target.value })}
                  placeholder="Ex : Boubou brodé, Costume 3 pièces..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Catégorie *</label>
                <select
                  value={newGar.category_id}
                  onChange={(e) => setNewGar({ ...newGar, category_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#EA580C] focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tarif par défaut ({tenant.currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={newGar.default_price_xof}
                  onChange={(e) => setNewGar({ ...newGar, default_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#EA580C] py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
              >
                Enregistrer le vêtement
              </button>
            </form>

            <form onSubmit={handleAddCategory} className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#EA580C]" />
                Catégories ({categories.length})
              </h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Ex : Tenues traditionnelles"
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Ajouter
                </button>
              </div>
              {categories.length > 0 && (
                <div className="text-xs text-slate-500 leading-relaxed pt-1">
                  {categories.map((c, idx) => (
                    <span key={c.id}>
                      {idx > 0 && <span className="mx-1.5 text-slate-300">·</span>}
                      <span>{c.name}</span>
                    </span>
                  ))}
                </div>
              )}
            </form>
          </div>

          {/* Liste filtrable des vêtements */}
          <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center gap-2.5 bg-slate-50/70">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrer un vêtement..."
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-[#EA580C] focus:outline-none"
              >
                <option value="">Toutes les catégories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Article</th>
                    <th className="py-2.5 px-4">Catégorie</th>
                    <th className="py-2.5 px-4 text-right">Prix par défaut</th>
                    <th className="py-2.5 px-4 text-right">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredGarments.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-xs text-slate-500">
                        Aucun vêtement ne correspond à votre filtre.
                      </td>
                    </tr>
                  ) : (
                    filteredGarments.map((g) => {
                      const cat = categories.find((c) => c.id === g.category_id);
                      return (
                        <tr key={g.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">{g.name}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">{cat?.name || '—'}</td>
                          <td className="py-2.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                            {formatFCFA(g.default_price_xof, tenant.currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                await lavaPressingApi.updateGarment(g.id, { is_active: g.is_active ? 0 : 1 });
                                load();
                              }}
                              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                                g.is_active
                                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {g.is_active ? 'Actif' : 'Inactif'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'services' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <form onSubmit={handleAddService} className="rounded-xl bg-white border border-slate-200 p-5 space-y-3.5">
            <h2 className="text-sm font-bold text-slate-900">Créer un service</h2>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Intitulé du service *</label>
              <input
                required
                type="text"
                value={newSvc.name}
                onChange={(e) => setNewSvc({ ...newSvc, name: e.target.value })}
                placeholder="Ex : Traitement anti-acariens"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Prix de base ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={newSvc.default_price_xof}
                  onChange={(e) => setNewSvc({ ...newSvc, default_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Délai (heures)</label>
                <input
                  type="number"
                  min={1}
                  value={newSvc.duration_hours}
                  onChange={(e) => setNewSvc({ ...newSvc, duration_hours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Description affichée sur le site client</label>
              <textarea
                rows={2}
                value={newSvc.description}
                onChange={(e) => setNewSvc({ ...newSvc, description: e.target.value })}
                placeholder="Détail de la prestation..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#EA580C] py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C] transition-colors"
            >
              Ajouter le service
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {services.map((s) => (
              <div key={s.id} className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{s.name}</h3>
                    <span className="text-xs font-bold text-[#EA580C] tabular-nums shrink-0">
                      {formatFCFA(s.default_price_xof, tenant.currency)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{s.description || 'Aucune description.'}</p>
                  {s.conditions_text && <p className="text-[11px] text-slate-400 mt-1">{s.conditions_text}</p>}
                </div>
                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 text-xs text-slate-500">
                  <span className="tabular-nums">Délai moyen : {s.duration_hours}h</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await lavaPressingApi.updateService(s.id, { is_active: s.is_active ? 0 : 1 });
                      load();
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      s.is_active
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                  >
                    {s.is_active ? 'Actif' : 'Inactif'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'matrix' && (
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <p className="text-xs text-slate-500">
            Définissez des tarifs précis par combinaison vêtement × service (en {tenant.currency}). Laissez vide pour utiliser le prix par défaut du vêtement.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-semibold text-slate-700 sticky left-0 bg-slate-50">Vêtement</th>
                  {services.slice(0, 6).map((s) => (
                    <th key={s.id} className="py-2.5 px-3 font-semibold text-slate-600 min-w-[130px]">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {garments.map((g) => (
                  <tr key={g.id}>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 sticky left-0 bg-white">
                      {g.name}
                      <div className="text-[11px] font-normal text-slate-400 tabular-nums">
                        Défaut : {g.default_price_xof}
                      </div>
                    </td>
                    {services.slice(0, 6).map((s) => {
                      const key = `${g.id}::${s.id}`;
                      const curVal = draftMatrix[key] ?? '';
                      return (
                        <td key={s.id} className="py-2 px-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              step={50}
                              placeholder={String(g.default_price_xof)}
                              value={curVal}
                              onChange={(e) => setDraftMatrix((prev) => ({ ...prev, [key]: e.target.value }))}
                              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-900 tabular-nums focus:border-[#EA580C] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={savingCell === key}
                              onClick={() => handleSaveMatrixCell(g.id, s.id)}
                              className="p-1.5 rounded-md bg-slate-100 text-slate-700 hover:bg-[#EA580C] hover:text-white transition-colors"
                              title="Enregistrer ce tarif"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {prices.length > 0 && (
            <div className="text-xs text-slate-400 tabular-nums">{prices.length} tarif(s) personnalisé(s) actif(s).</div>
          )}
        </div>
      )}
    </div>
  );
};
