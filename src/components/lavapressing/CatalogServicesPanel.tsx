import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, RefreshCw, Save, Search, Shirt, Sparkles, Tag } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { formatFCFA } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_DARK,
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LP_SELECT,
  LpBanner,
  LpCurrencySelector,
  LpEmptyState,
  LpPageHeader,
  LpSegmentedTabs,
} from './LpUi';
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

  // Modales (fini les mini-menus côte à côte)
  const [garmentModalOpen, setGarmentModalOpen] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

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
    window.setTimeout(() => setSavedNotice(''), 2800);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmitting(true);
    try {
      await lavaPressingApi.createCategory({ name: newCatName.trim() });
      setNewCatName('');
      flashSaved('Catégorie ajoutée.');
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter la catégorie.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddGarment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGar.name.trim() || !newGar.category_id) return;
    setSubmitting(true);
    try {
      await lavaPressingApi.createGarment(newGar);
      setNewGar((prev) => ({ ...prev, name: '', description: '' }));
      setGarmentModalOpen(false);
      flashSaved('Vêtement ajouté au catalogue.');
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter le vêtement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSvc.name.trim()) return;
    setSubmitting(true);
    try {
      await lavaPressingApi.createService(newSvc);
      setNewSvc({ name: '', default_price_xof: 500, duration_hours: 48, description: '', conditions_text: '' });
      setServiceModalOpen(false);
      flashSaved('Service ajouté.');
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter le service.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMatrixCell = async (garmentId: string, serviceId: string) => {
    const key = `${garmentId}::${serviceId}`;
    const val = Math.max(0, Math.round(Number(draftMatrix[key] || 0)));
    setSavingCell(key);
    try {
      await lavaPressingApi.setMatrixPrice(garmentId, serviceId, val);
      flashSaved('Tarif enregistré pour les prochaines commandes.');
      await load();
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
    <div className="space-y-6">
      <LpPageHeader
        title="Vêtements, services et tarifs"
        subtitle="Définissez vos articles et grilles tarifaires : chaque ajustement s’applique uniquement aux prochaines commandes."
        actions={
          <>
            {subTab === 'garments' && (
              <>
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(true)}
                  className={LP_BTN_SECONDARY}
                >
                  <Tag className="w-3.5 h-3.5 text-[#EA580C]" />
                  Catégories ({categories.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGarmentModalOpen(true)}
                  className={LP_BTN_PRIMARY}
                >
                  <Plus className="w-4 h-4" />
                  Ajouter un vêtement
                </button>
              </>
            )}
            {subTab === 'services' && (
              <button
                type="button"
                onClick={() => setServiceModalOpen(true)}
                className={LP_BTN_PRIMARY}
              >
                <Plus className="w-4 h-4" />
                Nouveau service
              </button>
            )}
            <button
              type="button"
              onClick={load}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {savedNotice && <LpBanner tone="success" message={savedNotice} onClose={() => setSavedNotice('')} />}
      {actionError && <LpBanner tone="error" message={actionError} onClose={() => setActionError('')} />}

      <LpSegmentedTabs
        value={subTab}
        onChange={setSubTab}
        tabs={[
          { id: 'garments', label: 'Vêtements', count: garments.length, icon: Shirt },
          { id: 'services', label: 'Services & délais', count: services.length, icon: Sparkles },
          { id: 'matrix', label: 'Grille tarifaire', icon: Layers },
        ]}
      />

      {subTab === 'garments' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="p-4 border-b border-slate-300 flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50/60">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un vêtement..."
                className={`${LP_INPUT} pl-10 py-2`}
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`${LP_SELECT} sm:w-56 py-2`}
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
                <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Article</th>
                  <th className="py-3 px-5">Catégorie</th>
                  <th className="py-3 px-5 text-right">Prix par défaut</th>
                  <th className="py-3 px-5 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredGarments.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <LpEmptyState
                        icon={<Shirt className="w-5 h-5" />}
                        title="Aucun vêtement trouvé"
                        description="Ajoutez vos articles de pressing ou ajustez votre filtre de recherche."
                        action={
                          <button type="button" onClick={() => setGarmentModalOpen(true)} className={LP_BTN_PRIMARY}>
                            <Plus className="w-4 h-4" />
                            Ajouter un vêtement
                          </button>
                        }
                      />
                    </td>
                  </tr>
                ) : (
                  filteredGarments.map((g) => {
                    const cat = categories.find((c) => c.id === g.category_id);
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-semibold text-slate-900">{g.name}</td>
                        <td className="py-3.5 px-5 text-xs text-slate-600">{cat?.name || '—'}</td>
                        <td className="py-3.5 px-5 text-right font-semibold text-slate-900 tabular-nums">
                          {formatFCFA(g.default_price_xof, tenant.currency)}
                        </td>
                        <td className="py-3.5 px-5 text-right">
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
      )}

      {subTab === 'services' && (
        services.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<Sparkles className="w-5 h-5" />}
              title="Aucun service configuré"
              description="Créez vos prestations (Lavage, Repassage, Nettoyage à sec, Express...) et leurs délais."
              action={
                <button type="button" onClick={() => setServiceModalOpen(true)} className={LP_BTN_PRIMARY}>
                  <Plus className="w-4 h-4" />
                  Nouveau service
                </button>
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {services.map((s) => (
              <div key={s.id} className={`${LP_CARD} p-5 flex flex-col justify-between gap-4`}>
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-sm font-bold text-slate-900 leading-snug">{s.name}</h3>
                    <span className="text-sm font-bold text-[#EA580C] tabular-nums shrink-0">
                      {formatFCFA(s.default_price_xof, tenant.currency)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                    {s.description || 'Aucune description renseignée.'}
                  </p>
                  {s.conditions_text && <p className="text-[11px] text-slate-400 mt-1.5">{s.conditions_text}</p>}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-300 text-xs text-slate-500">
                  <span className="tabular-nums font-medium">Délai : {s.duration_hours}h</span>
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
        )
      )}

      {subTab === 'matrix' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-300 space-y-3 bg-slate-50/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Tarifs personnalisés par combinaison vêtement × service ({tenant.currency}). Laissez vide pour appliquer le prix par défaut du vêtement.
              </p>
              {prices.length > 0 && (
                <span className="text-xs font-semibold text-[#EA580C] tabular-nums">
                  {prices.length} tarif(s) personnalisé(s)
                </span>
              )}
            </div>
            <LpCurrencySelector variant="compact" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-300">
                  <th className="py-3 px-4 font-semibold text-slate-700 sticky left-0 bg-slate-50 z-10 min-w-[180px]">
                    Vêtement
                  </th>
                  {services.slice(0, 6).map((s) => (
                    <th key={s.id} className="py-3 px-3 font-semibold text-slate-600 min-w-[140px]">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {garments.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-300">
                      <div>{g.name}</div>
                      <div className="text-[11px] font-normal text-slate-400 tabular-nums mt-0.5">
                        Défaut : {formatFCFA(g.default_price_xof, tenant.currency)}
                      </div>
                    </td>
                    {services.slice(0, 6).map((s) => {
                      const key = `${g.id}::${s.id}`;
                      const curVal = draftMatrix[key] ?? '';
                      return (
                        <td key={s.id} className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step={50}
                              placeholder={String(g.default_price_xof)}
                              value={curVal}
                              onChange={(e) => setDraftMatrix((prev) => ({ ...prev, [key]: e.target.value }))}
                              className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/15 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={savingCell === key}
                              onClick={() => handleSaveMatrixCell(g.id, s.id)}
                              className="p-1.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-[#EA580C] hover:border-[#EA580C] hover:text-white transition-colors disabled:opacity-50"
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
        </div>
      )}

      {/* Modale : Ajouter un vêtement */}
      <LpModal
        open={garmentModalOpen}
        onClose={() => setGarmentModalOpen(false)}
        title="Ajouter un vêtement"
        subtitle="Définissez un nouvel article pour la prise de commande."
        icon={<Shirt className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleAddGarment} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Nom de l’article *</label>
            <input
              required
              type="text"
              value={newGar.name}
              onChange={(e) => setNewGar({ ...newGar, name: e.target.value })}
              placeholder="Ex : Boubou brodé, Costume 3 pièces..."
              className={LP_INPUT}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Catégorie *</label>
            <select
              required
              value={newGar.category_id}
              onChange={(e) => setNewGar({ ...newGar, category_id: e.target.value })}
              className={LP_SELECT}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <LpCurrencySelector variant="compact" />
          <div>
            <label className={LP_LABEL}>Tarif par défaut ({tenant.currency})</label>
            <input
              type="number"
              min={0}
              step={50}
              value={newGar.default_price_xof}
              onChange={(e) => setNewGar({ ...newGar, default_price_xof: Number(e.target.value) })}
              className={`${LP_INPUT} tabular-nums`}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setGarmentModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : 'Enregistrer le vêtement'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modale : Gérer les catégories */}
      <LpModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="Catégories de vêtements"
        subtitle="Classez vos articles par famille pour accélérer la prise de dépôt."
        icon={<Tag className="w-5 h-5" />}
        maxWidth="md"
      >
        <div className="space-y-4">
          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              required
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="Ex : Tenues traditionnelles"
              className={LP_INPUT}
            />
            <button type="submit" disabled={submitting} className={LP_BTN_DARK}>
              Ajouter
            </button>
          </form>
          <div className="border-t border-slate-300 pt-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">
              Catégories existantes ({categories.length})
            </div>
            {categories.length === 0 ? (
              <p className="text-xs text-slate-400">Aucune catégorie pour le moment.</p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-md border border-slate-300 overflow-hidden">
                {categories.map((c) => {
                  const count = garments.filter((g) => g.category_id === c.id).length;
                  return (
                    <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white">
                      <span className="font-semibold text-slate-800">{c.name}</span>
                      <span className="text-slate-400 tabular-nums">{count} article(s)</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </LpModal>

      {/* Modale : Créer un service */}
      <LpModal
        open={serviceModalOpen}
        onClose={() => setServiceModalOpen(false)}
        title="Nouveau service"
        subtitle="Ajoutez une prestation proposée au comptoir et sur votre site client."
        icon={<Sparkles className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleAddService} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Intitulé du service *</label>
            <input
              required
              type="text"
              value={newSvc.name}
              onChange={(e) => setNewSvc({ ...newSvc, name: e.target.value })}
              placeholder="Ex : Traitement anti-acariens"
              className={LP_INPUT}
            />
          </div>
          <LpCurrencySelector variant="compact" />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Prix de base ({tenant.currency})</label>
              <input
                type="number"
                min={0}
                step={50}
                value={newSvc.default_price_xof}
                onChange={(e) => setNewSvc({ ...newSvc, default_price_xof: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Délai moyen (heures)</label>
              <input
                type="number"
                min={1}
                value={newSvc.duration_hours}
                onChange={(e) => setNewSvc({ ...newSvc, duration_hours: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Description affichée sur le site client</label>
            <textarea
              rows={3}
              value={newSvc.description}
              onChange={(e) => setNewSvc({ ...newSvc, description: e.target.value })}
              placeholder="Détail de la prestation..."
              className={LP_INPUT}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setServiceModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : 'Ajouter le service'}
            </button>
          </div>
        </form>
      </LpModal>
    </div>
  );
};
