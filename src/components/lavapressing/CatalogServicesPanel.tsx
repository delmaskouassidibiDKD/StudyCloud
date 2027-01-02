import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Edit3,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shirt,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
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

const EMPTY_GARMENT_FORM = {
  name: '',
  category_id: '',
  default_price_xof: 500,
  description: '',
  image_url: '',
  is_active: 1,
};

const EMPTY_SERVICE_FORM = {
  name: '',
  default_price_xof: 500,
  duration_hours: 48,
  description: '',
  conditions_text: '',
  is_active: 1,
};

export const CatalogServicesPanel: React.FC<CatalogServicesPanelProps> = ({ tenant }) => {
  const [subTab, setSubTab] = useState<'garments' | 'services' | 'matrix'>('garments');
  const [garmentViewMode, setGarmentViewMode] = useState<'cards' | 'table'>('cards');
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

  // Modales création & édition
  const [garmentModalOpen, setGarmentModalOpen] = useState(false);
  const [editingGarment, setEditingGarment] = useState<LpGarment | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<LpService | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const garmentFileRef = useRef<HTMLInputElement | null>(null);

  const [newCatName, setNewCatName] = useState('');
  const [garForm, setGarForm] = useState(EMPTY_GARMENT_FORM);
  const [svcForm, setSvcForm] = useState(EMPTY_SERVICE_FORM);
  const [draftMatrix, setDraftMatrix] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.getCatalog();
      const nextCats = res.categories || [];
      setCategories(nextCats);
      setGarments(res.garments || []);
      setServices(res.services || []);
      setPrices(res.prices || []);
      if (!garForm.category_id && nextCats[0]?.id) {
        setGarForm((prev) => ({ ...prev, category_id: nextCats[0].id }));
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

  const openCreateGarment = () => {
    setEditingGarment(null);
    setGarForm({
      ...EMPTY_GARMENT_FORM,
      category_id: categories[0]?.id || '',
    });
    setGarmentModalOpen(true);
  };

  const openEditGarment = (g: LpGarment) => {
    setEditingGarment(g);
    setGarForm({
      name: g.name || '',
      category_id: g.category_id || categories[0]?.id || '',
      default_price_xof: Number(g.default_price_xof || 0),
      description: g.description || '',
      image_url: g.image_url || '',
      is_active: g.is_active ? 1 : 0,
    });
    setGarmentModalOpen(true);
  };

  const openCreateService = () => {
    setEditingService(null);
    setSvcForm(EMPTY_SERVICE_FORM);
    setServiceModalOpen(true);
  };

  const openEditService = (s: LpService) => {
    setEditingService(s);
    setSvcForm({
      name: s.name || '',
      default_price_xof: Number(s.default_price_xof || 0),
      duration_hours: Number(s.duration_hours || 48),
      description: s.description || '',
      conditions_text: s.conditions_text || '',
      is_active: s.is_active ? 1 : 0,
    });
    setServiceModalOpen(true);
  };

  const handleUploadGarmentPhoto = async (file: File) => {
    setUploadingPhoto(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.uploadMedia(file, 'garment');
      if (res?.url) {
        setGarForm((prev) => ({ ...prev, image_url: String(res.url) }));
      }
    } catch (err: any) {
      setActionError(err?.message || 'Impossible de téléverser la photo (JPG/PNG/WebP, max 5 Mo).');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmitting(true);
    try {
      await lavaPressingApi.createCategory({ name: newCatName.trim() });
      setNewCatName('');
      flashSaved('Catégorie ajoutée et enregistrée.');
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’ajouter la catégorie.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveGarment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!garForm.name.trim() || !garForm.category_id) return;
    setSubmitting(true);
    setActionError('');
    try {
      const payload = {
        name: garForm.name.trim(),
        category_id: garForm.category_id,
        default_price_xof: Math.max(0, Math.round(Number(garForm.default_price_xof || 0))),
        description: garForm.description.trim(),
        image_url: garForm.image_url.trim(),
        is_active: garForm.is_active ? 1 : 0,
      };
      if (editingGarment) {
        await lavaPressingApi.updateGarment(editingGarment.id, payload);
        flashSaved('Vêtement mis à jour et publié.');
      } else {
        await lavaPressingApi.createGarment(payload);
        flashSaved('Vêtement ajouté au catalogue pressing.');
      }
      setGarmentModalOpen(false);
      setEditingGarment(null);
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’enregistrer le vêtement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!svcForm.name.trim()) return;
    setSubmitting(true);
    setActionError('');
    try {
      const payload = {
        name: svcForm.name.trim(),
        default_price_xof: Math.max(0, Math.round(Number(svcForm.default_price_xof || 0))),
        duration_hours: Math.max(1, Math.round(Number(svcForm.duration_hours || 48))),
        description: svcForm.description.trim(),
        conditions_text: svcForm.conditions_text.trim(),
        is_active: svcForm.is_active ? 1 : 0,
      };
      if (editingService) {
        await lavaPressingApi.updateService(editingService.id, payload);
        flashSaved('Service mis à jour.');
      } else {
        await lavaPressingApi.createService(payload);
        flashSaved('Service ajouté.');
      }
      setServiceModalOpen(false);
      setEditingService(null);
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’enregistrer le service.');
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
      if (
        q &&
        !g.name.toLowerCase().includes(q) &&
        !(g.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [garments, searchQuery, categoryFilter]);

  return (
    <div className="space-y-6">
      <LpPageHeader
        title="Services & tarifs pressing"
        subtitle="Catalogue 100 % pressing : présentez vos vêtements pris en charge en mini-vitrines avec photo, vos prestations (lavage, repassage, à sec) et votre grille tarifaire."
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
                  onClick={openCreateGarment}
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
                onClick={openCreateService}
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
          { id: 'garments', label: 'Vêtements pris en charge', count: garments.length, icon: Shirt },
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
                placeholder="Rechercher un vêtement ou une description..."
                className={`${LP_INPUT} pl-10 py-2`}
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`${LP_SELECT} sm:w-52 py-2`}
            >
              <option value="">Toutes les catégories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="inline-flex items-center rounded-md border border-slate-300 bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setGarmentViewMode('cards')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  garmentViewMode === 'cards' ? 'bg-[#13293D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Vue mini-vitrines"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Vitrines
              </button>
              <button
                type="button"
                onClick={() => setGarmentViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  garmentViewMode === 'table' ? 'bg-[#13293D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Vue tableau"
              >
                <List className="w-3.5 h-3.5" />
                Tableau
              </button>
            </div>
          </div>

          {filteredGarments.length === 0 ? (
            <LpEmptyState
              icon={<Shirt className="w-5 h-5" />}
              title="Aucun vêtement trouvé"
              description="Ajoutez les vêtements que votre pressing nettoie et repasse (costumes, robes, boubous, draps...)."
              action={
                <button type="button" onClick={openCreateGarment} className={LP_BTN_PRIMARY}>
                  <Plus className="w-4 h-4" />
                  Ajouter un vêtement
                </button>
              }
            />
          ) : garmentViewMode === 'cards' ? (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredGarments.map((g) => {
                const cat = categories.find((c) => c.id === g.category_id);
                return (
                  <div
                    key={g.id}
                    className={`rounded-md border border-slate-300 bg-white overflow-hidden flex flex-col justify-between transition-all hover:border-[#EA580C]/60 hover:shadow-sm ${
                      g.is_active ? '' : 'opacity-65'
                    }`}
                  >
                    <div>
                      <div className="relative aspect-[4/3] bg-slate-100 border-b border-slate-200 overflow-hidden flex items-center justify-center">
                        {g.image_url ? (
                          <img
                            src={g.image_url}
                            alt={g.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-slate-400 gap-1.5 p-4">
                            <Shirt className="w-8 h-8 text-slate-300" />
                            <span className="text-[11px]">Aucune photo</span>
                          </div>
                        )}
                        <span className="absolute top-2 left-2 rounded-md bg-white/95 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {cat?.name || 'Pressing'}
                        </span>
                        <span
                          className={`absolute top-2 right-2 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            g.is_active ? 'bg-emerald-600 text-white' : 'bg-slate-600 text-white'
                          }`}
                        >
                          {g.is_active ? 'Visible' : 'Masqué'}
                        </span>
                      </div>
                      <div className="p-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 leading-snug">{g.name}</h3>
                          <span className="text-sm font-extrabold text-[#EA580C] tabular-nums shrink-0">
                            {formatFCFA(g.default_price_xof, tenant.currency)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 line-clamp-2 min-h-[2rem]">
                          {g.description || 'Tarif pressing standard appliqué sur votre site et au comptoir.'}
                        </p>
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openEditGarment(g)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await lavaPressingApi.updateGarment(g.id, { is_active: g.is_active ? 0 : 1 });
                          flashSaved(g.is_active ? 'Article masqué du site.' : 'Article visible sur le site.');
                          load();
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          g.is_active
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                        }`}
                      >
                        {g.is_active ? 'Actif' : 'Activer'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Article</th>
                    <th className="py-3 px-5">Catégorie</th>
                    <th className="py-3 px-5 text-right">Prix par défaut</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredGarments.map((g) => {
                    const cat = categories.find((c) => c.id === g.category_id);
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-3">
                            {g.image_url ? (
                              <img
                                src={g.image_url}
                                alt={g.name}
                                className="w-10 h-10 rounded-md object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                <Shirt className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">{g.name}</div>
                              {g.description && (
                                <div className="text-xs text-slate-500 truncate max-w-md">{g.description}</div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-5 text-xs text-slate-600">{cat?.name || '—'}</td>
                        <td className="py-3 px-5 text-right font-semibold text-slate-900 tabular-nums">
                          {formatFCFA(g.default_price_xof, tenant.currency)}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditGarment(g)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Modifier
                            </button>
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
                              {g.is_active ? 'Actif' : 'Masqué'}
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
      )}

      {subTab === 'services' && (
        services.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<Sparkles className="w-5 h-5" />}
              title="Aucun service configuré"
              description="Créez vos prestations (Lavage, Repassage, Nettoyage à sec, Express...) et leurs délais."
              action={
                <button type="button" onClick={openCreateService} className={LP_BTN_PRIMARY}>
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
                <div className="flex items-center justify-between pt-3 border-t border-slate-300 text-xs text-slate-500 gap-2">
                  <span className="tabular-nums font-medium">Délai : {s.duration_hours}h</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditService(s)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C]"
                    >
                      <Edit3 className="w-3 h-3" />
                      Modifier
                    </button>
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

      {/* Modale : Ajouter ou modifier un vêtement avec photo R2 */}
      <LpModal
        open={garmentModalOpen}
        onClose={() => {
          setGarmentModalOpen(false);
          setEditingGarment(null);
        }}
        title={editingGarment ? 'Modifier le vêtement' : 'Ajouter un vêtement'}
        subtitle="Photo stockée sur R2 et fiche enregistrée en base pour le comptoir et votre site client."
        icon={<Shirt className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleSaveGarment} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Photo du vêtement (mini-vitrine)</label>
            <input
              ref={garmentFileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadGarmentPhoto(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3 p-3 rounded-md border border-slate-300 bg-slate-50/70">
              {garForm.image_url ? (
                <img
                  src={garForm.image_url}
                  alt="Aperçu vêtement"
                  className="w-16 h-16 rounded-md object-cover border border-slate-300 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => garmentFileRef.current?.click()}
                    className={LP_BTN_SECONDARY}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingPhoto ? 'Téléversement...' : garForm.image_url ? 'Changer la photo' : 'Importer une photo'}
                  </button>
                  {garForm.image_url && (
                    <button
                      type="button"
                      onClick={() => setGarForm((prev) => ({ ...prev, image_url: '' }))}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Retirer
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">JPG, PNG ou WebP (max. 5 Mo), sauvegardée sur votre espace R2.</p>
              </div>
            </div>
          </div>

          <div>
            <label className={LP_LABEL}>Nom de l’article *</label>
            <input
              required
              type="text"
              value={garForm.name}
              onChange={(e) => setGarForm({ ...garForm, name: e.target.value })}
              placeholder="Ex : Boubou brodé, Costume 3 pièces, Robe de soirée..."
              className={LP_INPUT}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Catégorie *</label>
            <select
              required
              value={garForm.category_id}
              onChange={(e) => setGarForm({ ...garForm, category_id: e.target.value })}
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
              value={garForm.default_price_xof}
              onChange={(e) => setGarForm({ ...garForm, default_price_xof: Number(e.target.value) })}
              className={`${LP_INPUT} tabular-nums`}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Description / précisions de traitement</label>
            <textarea
              rows={2}
              value={garForm.description}
              onChange={(e) => setGarForm({ ...garForm, description: e.target.value })}
              placeholder="Ex : Nettoyage délicat, repassage vapeur et mise sur cintre..."
              className={LP_INPUT}
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(garForm.is_active)}
              onChange={(e) => setGarForm({ ...garForm, is_active: e.target.checked ? 1 : 0 })}
              className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            Visible sur le site client et dans les prises de dépôt
          </label>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setGarmentModalOpen(false);
                setEditingGarment(null);
              }}
              className={LP_BTN_SECONDARY}
            >
              Annuler
            </button>
            <button type="submit" disabled={submitting || uploadingPhoto} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : editingGarment ? 'Enregistrer les modifications' : 'Enregistrer le vêtement'}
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

      {/* Modale : Créer ou modifier un service */}
      <LpModal
        open={serviceModalOpen}
        onClose={() => {
          setServiceModalOpen(false);
          setEditingService(null);
        }}
        title={editingService ? 'Modifier le service' : 'Nouveau service'}
        subtitle="Prestation pressing proposée au comptoir et affichée sur votre site client."
        icon={<Sparkles className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleSaveService} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Intitulé du service *</label>
            <input
              required
              type="text"
              value={svcForm.name}
              onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })}
              placeholder="Ex : Traitement anti-acariens, Repassage Express 24h"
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
                value={svcForm.default_price_xof}
                onChange={(e) => setSvcForm({ ...svcForm, default_price_xof: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Délai moyen (heures)</label>
              <input
                type="number"
                min={1}
                value={svcForm.duration_hours}
                onChange={(e) => setSvcForm({ ...svcForm, duration_hours: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Description affichée sur le site client</label>
            <textarea
              rows={3}
              value={svcForm.description}
              onChange={(e) => setSvcForm({ ...svcForm, description: e.target.value })}
              placeholder="Détail de la prestation..."
              className={LP_INPUT}
            />
          </div>
          <div>
            <label className={LP_LABEL}>Conditions particulières (facultatif)</label>
            <input
              type="text"
              value={svcForm.conditions_text}
              onChange={(e) => setSvcForm({ ...svcForm, conditions_text: e.target.value })}
              placeholder="Ex : Dépôt avant 11h pour retrait le jour même"
              className={LP_INPUT}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setServiceModalOpen(false);
                setEditingService(null);
              }}
              className={LP_BTN_SECONDARY}
            >
              Annuler
            </button>
            <button type="submit" disabled={submitting} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : editingService ? 'Enregistrer les modifications' : 'Ajouter le service'}
            </button>
          </div>
        </form>
      </LpModal>
    </div>
  );
};
