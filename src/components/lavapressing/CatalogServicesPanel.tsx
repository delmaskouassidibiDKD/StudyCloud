import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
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
  image_url: '',
  conditions_text: '',
  is_active: 1,
};

export const CatalogServicesPanel: React.FC<CatalogServicesPanelProps> = ({ tenant }) => {
  const [subTab, setSubTab] = useState<'garments' | 'services'>('garments');
  const [garmentViewMode, setGarmentViewMode] = useState<'cards' | 'table' | 'grid'>('cards');
  const [categories, setCategories] = useState<LpGarmentCategory[]>([]);
  const [garments, setGarments] = useState<LpGarment[]>([]);
  const [services, setServices] = useState<LpService[]>([]);
  const [prices, setPrices] = useState<LpGarmentServicePrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingBulk, setSavingBulk] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [actionError, setActionError] = useState('');

  // Filtres catalogue vêtements
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [focusedGarmentId, setFocusedGarmentId] = useState<string | null>(null);

  // Modales création, édition & confirmation suppression
  const [garmentModalOpen, setGarmentModalOpen] = useState(false);
  const [editingGarment, setEditingGarment] = useState<LpGarment | null>(null);
  const [garmentServicePrices, setGarmentServicePrices] = useState<Record<string, string>>({});
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<LpService | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'garment'; id: string; name: string }
    | { kind: 'service'; id: string; name: string }
    | { kind: 'category'; id: string; name: string }
    | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingDefaults, setLoadingDefaults] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingServicePhoto, setUploadingServicePhoto] = useState(false);
  const garmentFileRef = useRef<HTMLInputElement | null>(null);
  const serviceFileRef = useRef<HTMLInputElement | null>(null);

  const [newCatName, setNewCatName] = useState('');
  const [garForm, setGarForm] = useState(EMPTY_GARMENT_FORM);
  const [svcForm, setSvcForm] = useState(EMPTY_SERVICE_FORM);
  const [draftMatrix, setDraftMatrix] = useState<Record<string, string>>({});
  const [savedMatrixSnapshot, setSavedMatrixSnapshot] = useState<Record<string, string>>({});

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
      setSavedMatrixSnapshot(nextDraft);
    } catch (err: any) {
      setActionError(err?.message || 'Connexion momentanément indisponible.');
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
    window.setTimeout(() => setSavedNotice(''), 3000);
  };

  const priceLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of prices) {
      map.set(`${p.garment_id}::${p.service_id}`, Number(p.price_xof));
    }
    return map;
  }, [prices]);

  // Calcule automatiquement le tarif "À partir de ..." réel pour chaque service
  const serviceStartingPrice = useMemo(() => {
    const map = new Map<string, number | null>();
    const activeGarments = garments.filter((g) => g.is_active);
    for (const s of services) {
      let minVal: number | null = null;
      for (const g of activeGarments) {
        const custom = priceLookup.get(`${g.id}::${s.id}`);
        const effective = custom !== undefined ? custom : Number(g.default_price_xof || 0);
        if (effective > 0 && (minVal === null || effective < minVal)) {
          minVal = effective;
        }
      }
      if (minVal === null && Number(s.default_price_xof || 0) > 0) {
        minVal = Number(s.default_price_xof);
      }
      map.set(s.id, minVal);
    }
    return map;
  }, [garments, services, priceLookup]);

  const dirtyMatrixEntries = useMemo(() => {
    const entries: Array<{ garment_id: string; service_id: string; price_xof: number | null }> = [];
    for (const g of garments) {
      for (const s of services) {
        const key = `${g.id}::${s.id}`;
        const cur = String(draftMatrix[key] ?? '').trim();
        const prev = String(savedMatrixSnapshot[key] ?? '').trim();
        if (cur !== prev) {
          entries.push({
            garment_id: g.id,
            service_id: s.id,
            price_xof: cur === '' ? null : Math.max(0, Math.round(Number(cur) || 0)),
          });
        }
      }
    }
    return entries;
  }, [garments, services, draftMatrix, savedMatrixSnapshot]);

  const openCreateGarment = () => {
    setEditingGarment(null);
    setGarForm({
      ...EMPTY_GARMENT_FORM,
      category_id: categories[0]?.id || '',
    });
    setGarmentServicePrices({});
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
    const perService: Record<string, string> = {};
    for (const s of services) {
      const existing = priceLookup.get(`${g.id}::${s.id}`);
      if (existing !== undefined) {
        perService[s.id] = String(existing);
      }
    }
    setGarmentServicePrices(perService);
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
      image_url: s.image_url || '',
      conditions_text: s.conditions_text || '',
      is_active: s.is_active ? 1 : 0,
    });
    setServiceModalOpen(true);
  };

  const handleLoadDefaults = async () => {
    setLoadingDefaults(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.loadCatalogDefaults();
      const s = res?.summary;
      if (s && (s.addedGarments > 0 || s.addedServices > 0 || s.updatedGarmentImages > 0 || s.updatedServiceImages > 0)) {
        flashSaved('Catalogue standard et photos par défaut enregistrés et synchronisés avec votre site client.');
      } else {
        flashSaved('Votre catalogue standard et ses photos par défaut sont déjà à jour.');
      }
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible de charger le catalogue standard pour le moment.');
    } finally {
      setLoadingDefaults(false);
    }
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
      setActionError(err?.message || 'Impossible d’importer la photo (JPG, PNG ou WebP, max. 5 Mo).');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleUploadServicePhoto = async (file: File) => {
    setUploadingServicePhoto(true);
    setActionError('');
    try {
      const res = await lavaPressingApi.uploadMedia(file, 'service');
      if (res?.url) {
        setSvcForm((prev) => ({ ...prev, image_url: String(res.url) }));
      }
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’importer la photo (JPG, PNG ou WebP, max. 5 Mo).');
    } finally {
      setUploadingServicePhoto(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSubmitting(true);
    setActionError('');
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
      let savedId = editingGarment?.id || '';
      if (editingGarment) {
        await lavaPressingApi.updateGarment(editingGarment.id, payload);
      } else {
        const created = await lavaPressingApi.createGarment(payload);
        savedId = String(created?.garment?.id || '');
      }

      // Enregistrer les tarifs par service saisis directement dans la fiche vêtement
      if (savedId && services.length > 0) {
        const bulkEntries: Array<{ garment_id: string; service_id: string; price_xof: number | null }> = [];
        for (const s of services) {
          const raw = String(garmentServicePrices[s.id] ?? '').trim();
          const prevVal = editingGarment ? priceLookup.get(`${savedId}::${s.id}`) : undefined;
          if (raw === '') {
            if (prevVal !== undefined) {
              bulkEntries.push({ garment_id: savedId, service_id: s.id, price_xof: null });
            }
          } else {
            const num = Math.max(0, Math.round(Number(raw) || 0));
            if (prevVal !== num) {
              bulkEntries.push({ garment_id: savedId, service_id: s.id, price_xof: num });
            }
          }
        }
        if (bulkEntries.length > 0) {
          await lavaPressingApi.setMatrixPricesBulk(bulkEntries);
        }
      }

      flashSaved(
        editingGarment
          ? 'Vêtement et tarifs mis à jour sur votre espace et votre site client.'
          : 'Vêtement ajouté au catalogue pressing et publié sur votre site client.'
      );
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
        image_url: svcForm.image_url.trim(),
        conditions_text: svcForm.conditions_text.trim(),
        is_active: svcForm.is_active ? 1 : 0,
      };
      if (editingService) {
        await lavaPressingApi.updateService(editingService.id, payload);
        flashSaved('Service mis à jour.');
      } else {
        await lavaPressingApi.createService(payload);
        flashSaved('Service ajouté et synchronisé avec votre site client.');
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

  const handleSaveAllMatrix = async () => {
    if (dirtyMatrixEntries.length === 0) return;
    setSavingBulk(true);
    setActionError('');
    try {
      await lavaPressingApi.setMatrixPricesBulk(dirtyMatrixEntries);
      flashSaved(`${dirtyMatrixEntries.length} tarif(s) enregistré(s) et synchronisé(s) avec votre site client.`);
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Impossible d’enregistrer la grille tarifaire.');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setActionError('');
    try {
      if (deleteTarget.kind === 'garment') {
        await lavaPressingApi.deleteGarment(deleteTarget.id);
        flashSaved(`Vêtement « ${deleteTarget.name} » supprimé.`);
      } else if (deleteTarget.kind === 'service') {
        await lavaPressingApi.deleteService(deleteTarget.id);
        flashSaved(`Service « ${deleteTarget.name} » supprimé.`);
      } else {
        await lavaPressingApi.deleteCategory(deleteTarget.id);
        flashSaved(`Catégorie « ${deleteTarget.name} » supprimée.`);
      }
      setDeleteTarget(null);
      await load();
    } catch (err: any) {
      setActionError(err?.message || 'Suppression impossible pour le moment.');
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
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
        subtitle="Gérez vos vêtements, leurs photos et tous leurs tarifs par prestation au même endroit — synchronisé en direct avec votre site client."
        actions={
          <>
            <button
              type="button"
              disabled={loadingDefaults}
              onClick={handleLoadDefaults}
              className={`${LP_BTN_SECONDARY} disabled:opacity-50`}
              title="Charger les vêtements, services, tarifs indicatifs et photos standards dans votre espace"
            >
              <Download className="w-3.5 h-3.5 text-[#EA580C]" />
              {loadingDefaults ? 'Chargement...' : 'Charger le catalogue standard'}
            </button>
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
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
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
          { id: 'garments', label: 'Vêtements & tarifs', count: garments.length, icon: Shirt },
          { id: 'services', label: 'Services & délais', count: services.length, icon: Clock },
        ]}
      />

      {subTab === 'garments' && (
        <div className={`${LP_CARD} overflow-hidden`}>
          <div className="p-4 border-b border-slate-300 flex flex-col md:flex-row md:items-center gap-3 bg-slate-50/60">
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
              className={`${LP_SELECT} md:w-52 py-2`}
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
                onClick={() => {
                  setFocusedGarmentId(null);
                  setGarmentViewMode('cards');
                }}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  garmentViewMode === 'cards' ? 'bg-[#13293D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Vue mini-vitrines avec photos"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                Vitrines
              </button>
              <button
                type="button"
                onClick={() => {
                  setFocusedGarmentId(null);
                  setGarmentViewMode('table');
                }}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  garmentViewMode === 'table' ? 'bg-[#13293D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Vue liste détaillée"
              >
                <List className="w-3.5 h-3.5" />
                Liste
              </button>
              <button
                type="button"
                onClick={() => {
                  setFocusedGarmentId(null);
                  setGarmentViewMode('grid');
                }}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  garmentViewMode === 'grid' ? 'bg-[#13293D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="Voir et modifier tous les tarifs par service"
              >
                <Layers className="w-3.5 h-3.5" />
                Grille rapide
              </button>
            </div>
          </div>

          {filteredGarments.length === 0 ? (
            <LpEmptyState
              icon={<Shirt className="w-5 h-5" />}
              title={garments.length === 0 ? 'Votre catalogue est encore vide' : 'Aucun vêtement trouvé'}
              description={
                garments.length === 0
                  ? 'Ajoutez vos propres vêtements ou chargez en un clic le catalogue standard (vêtements, services, photos et tarifs indicatifs modifiables).'
                  : 'Aucun vêtement ne correspond à votre recherche.'
              }
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {garments.length === 0 && (
                    <button
                      type="button"
                      disabled={loadingDefaults}
                      onClick={handleLoadDefaults}
                      className={LP_BTN_SECONDARY}
                    >
                      <Download className="w-4 h-4 text-[#EA580C]" />
                      {loadingDefaults ? 'Chargement...' : 'Charger le catalogue standard'}
                    </button>
                  )}
                  <button type="button" onClick={openCreateGarment} className={LP_BTN_PRIMARY}>
                    <Plus className="w-4 h-4" />
                    Ajouter un vêtement
                  </button>
                </div>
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
                      <div className="p-3.5 space-y-3">
                        <div className="space-y-1">
                          <h3 className="text-sm font-bold text-slate-900 leading-snug">{g.name}</h3>
                          <p className="text-xs text-slate-500 line-clamp-2 min-h-[2rem]">
                            {g.description || 'Tarifs définis selon la prestation choisie (lavage, repassage, nettoyage à sec...).'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedGarmentId(g.id);
                            setGarmentViewMode('grid');
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-white px-3 py-2 text-xs font-bold transition-colors cursor-pointer shadow-xs"
                        >
                          <span>Voir les tarifs</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditGarment(g)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await lavaPressingApi.updateGarment(g.id, { is_active: g.is_active ? 0 : 1 });
                              flashSaved(g.is_active ? 'Article masqué du site.' : 'Article visible sur le site.');
                              load();
                            } catch (err: any) {
                              setActionError(err?.message || 'Mise à jour impossible.');
                            }
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            g.is_active
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                          }`}
                        >
                          {g.is_active ? 'Actif' : 'Activer'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'garment', id: g.id, name: g.name })}
                          className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                          title="Supprimer ce vêtement"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : garmentViewMode === 'table' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-300 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Vêtement</th>
                    <th className="py-3 px-5">Catégorie</th>
                    <th className="py-3 px-5 text-right">Tarif standard</th>
                    <th className="py-3 px-5">Tarifs par service</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredGarments.map((g) => {
                    const cat = categories.find((c) => c.id === g.category_id);
                    const customCount = services.filter((s) => priceLookup.has(`${g.id}::${s.id}`)).length;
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
                        <td className="py-3 px-5 text-xs text-slate-600">
                          {customCount > 0 ? (
                            <span className="font-semibold text-[#EA580C]">
                              {customCount} tarif(s) personnalisé(s)
                            </span>
                          ) : (
                            <span className="text-slate-400">Tarif standard partout</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditGarment(g)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await lavaPressingApi.updateGarment(g.id, { is_active: g.is_active ? 0 : 1 });
                                  load();
                                } catch (err: any) {
                                  setActionError(err?.message || 'Mise à jour impossible.');
                                }
                              }}
                              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                g.is_active
                                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {g.is_active ? 'Actif' : 'Masqué'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'garment', id: g.id, name: g.name })}
                              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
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
          ) : (
            <div>
              {focusedGarmentId && (() => {
                const focused = garments.find((x) => x.id === focusedGarmentId);
                if (!focused) return null;
                return (
                  <div className="px-5 py-3 border-b border-orange-200 bg-orange-50 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-slate-800">
                      Affichage des tarifs pour <strong className="text-[#C2410C]">{focused.name}</strong> (tous les traitements disponibles).
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setFocusedGarmentId(null)}
                        className={LP_BTN_SECONDARY}
                      >
                        Voir tous les vêtements
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFocusedGarmentId(null);
                          setGarmentViewMode('cards');
                        }}
                        className={LP_BTN_SECONDARY}
                      >
                        Retour aux vitrines
                      </button>
                    </div>
                  </div>
                );
              })()}
              <div className="px-5 py-3.5 border-b border-slate-200 bg-orange-50/40 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-700">
                  Modifiez vos tarifs par combinaison <strong>vêtement × service</strong> ({tenant.currency}). Laissez une case vide pour appliquer le tarif standard du vêtement.
                </p>
                <button
                  type="button"
                  disabled={savingBulk || dirtyMatrixEntries.length === 0}
                  onClick={handleSaveAllMatrix}
                  className={`${LP_BTN_PRIMARY} disabled:opacity-45`}
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingBulk
                    ? 'Enregistrement...'
                    : dirtyMatrixEntries.length > 0
                    ? `Tout enregistrer (${dirtyMatrixEntries.length})`
                    : 'Tout est à jour'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-300">
                      <th className="py-3 px-4 font-semibold text-slate-700 sticky left-0 bg-slate-50 z-10 min-w-[190px] border-r border-slate-300">
                        Vêtement
                      </th>
                      {services.map((s) => (
                        <th key={s.id} className="py-3 px-3 font-semibold text-slate-700 min-w-[130px]">
                          <div>{s.name}</div>
                          <div className="text-[10px] font-normal text-slate-400 mt-0.5">{s.duration_hours}h</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(focusedGarmentId
                      ? garments.filter((x) => x.id === focusedGarmentId)
                      : filteredGarments
                    ).map((g) => (
                      <tr key={g.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-300">
                          <div>{g.name}</div>
                          <div className="text-[11px] font-normal text-slate-400 tabular-nums mt-0.5">
                            Standard : {formatFCFA(g.default_price_xof, tenant.currency)}
                          </div>
                        </td>
                        {services.map((s) => {
                          const key = `${g.id}::${s.id}`;
                          const curVal = draftMatrix[key] ?? '';
                          const isDirty = String(curVal).trim() !== String(savedMatrixSnapshot[key] ?? '').trim();
                          return (
                            <td key={s.id} className="py-2 px-3">
                              <input
                                type="number"
                                min={0}
                                step={50}
                                placeholder={String(g.default_price_xof)}
                                value={curVal}
                                onChange={(e) => setDraftMatrix((prev) => ({ ...prev, [key]: e.target.value }))}
                                className={`w-28 rounded-md border px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/15 focus:outline-none ${
                                  isDirty
                                    ? 'border-[#EA580C] bg-orange-50/60 font-semibold'
                                    : 'border-slate-300 bg-white'
                                }`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {dirtyMatrixEntries.length > 0 && (
                <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[#C2410C]">
                    {dirtyMatrixEntries.length} modification(s) non enregistrée(s)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraftMatrix(savedMatrixSnapshot)}
                      className={LP_BTN_SECONDARY}
                    >
                      Annuler les changements
                    </button>
                    <button
                      type="button"
                      disabled={savingBulk}
                      onClick={handleSaveAllMatrix}
                      className={LP_BTN_PRIMARY}
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingBulk ? 'Enregistrement...' : 'Tout enregistrer'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {subTab === 'services' && (
        services.length === 0 ? (
          <div className={LP_CARD}>
            <LpEmptyState
              icon={<Clock className="w-5 h-5" />}
              title="Aucun service configuré"
              description="Créez vos prestations (Lavage, Repassage, Nettoyage à sec, Express...) ou chargez le catalogue standard avec leurs photos par défaut."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={loadingDefaults}
                    onClick={handleLoadDefaults}
                    className={LP_BTN_SECONDARY}
                  >
                    <Download className="w-4 h-4 text-[#EA580C]" />
                    {loadingDefaults ? 'Chargement...' : 'Charger le catalogue standard'}
                  </button>
                  <button type="button" onClick={openCreateService} className={LP_BTN_PRIMARY}>
                    <Plus className="w-4 h-4" />
                    Nouveau service
                  </button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {services.map((s) => {
              const startingPrice = serviceStartingPrice.get(s.id);
              const customConfiguredCount = prices.filter((p) => p.service_id === s.id).length;
              return (
                <div key={s.id} className={`${LP_CARD} overflow-hidden flex flex-col justify-between`}>
                  <div>
                    <div className="relative aspect-[16/9] bg-slate-100 border-b border-slate-200 overflow-hidden flex items-center justify-center">
                      {s.image_url ? (
                        <img
                          src={s.image_url}
                          alt={s.name}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-slate-400 gap-1 p-3">
                          <ImageIcon className="w-7 h-7 text-slate-300" />
                          <span className="text-[11px]">Aucune photo</span>
                        </div>
                      )}
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-white/95 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                        <Clock className="w-3 h-3 text-[#EA580C]" />
                        {s.duration_hours}h
                      </span>
                      <span
                        className={`absolute top-2 right-2 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          s.is_active ? 'bg-emerald-600 text-white' : 'bg-slate-600 text-white'
                        }`}
                      >
                        {s.is_active ? 'Actif' : 'Inactif'}
                      </span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug">{s.name}</h3>
                        {startingPrice !== null && startingPrice !== undefined && (
                          <span className="text-xs font-bold text-[#EA580C] tabular-nums shrink-0">
                            Dès {formatFCFA(startingPrice, tenant.currency)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                        {s.description || 'Aucune description renseignée.'}
                      </p>
                      {s.conditions_text && <p className="text-[11px] text-slate-500 mt-1.5 italic">{s.conditions_text}</p>}
                      {customConfiguredCount > 0 && (
                        <div className="mt-2.5">
                          <span className="rounded bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-[#C2410C] tabular-nums">
                            {customConfiguredCount} tarif(s) vêtement
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs gap-2">
                    <button
                      type="button"
                      onClick={() => openEditService(s)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      Modifier
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await lavaPressingApi.updateService(s.id, { is_active: s.is_active ? 0 : 1 });
                            load();
                          } catch (err: any) {
                            setActionError(err?.message || 'Mise à jour impossible.');
                          }
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          s.is_active
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        {s.is_active ? 'Actif' : 'Inactif'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'service', id: s.id, name: s.name })}
                        className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                        title="Supprimer ce service"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Modale : Ajouter ou modifier un vêtement + ses tarifs par service */}
      <LpModal
        open={garmentModalOpen}
        onClose={() => {
          setGarmentModalOpen(false);
          setEditingGarment(null);
        }}
        title={editingGarment ? 'Modifier le vêtement et ses tarifs' : 'Ajouter un vêtement'}
        subtitle="Publié automatiquement dans vos prises de dépôt et sur votre site client."
        icon={<Shirt className="w-5 h-5" />}
        maxWidth="lg"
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
                    {uploadingPhoto ? 'Import en cours...' : garForm.image_url ? 'Changer la photo' : 'Importer une photo'}
                  </button>
                  {garForm.image_url && (
                    <button
                      type="button"
                      onClick={() => setGarForm((prev) => ({ ...prev, image_url: '' }))}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Retirer
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">Formats acceptés : JPG, PNG ou WebP (max. 5 Mo).</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Nom du vêtement *</label>
              <input
                required
                type="text"
                value={garForm.name}
                onChange={(e) => setGarForm({ ...garForm, name: e.target.value })}
                placeholder="Ex : Boubou brodé, Costume 3 pièces, Chemise..."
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
          </div>

          <div>
            <label className={LP_LABEL}>Tarif standard ({tenant.currency})</label>
            <input
              type="number"
              min={0}
              step={50}
              value={garForm.default_price_xof}
              onChange={(e) => setGarForm({ ...garForm, default_price_xof: Number(e.target.value) })}
              className={`${LP_INPUT} tabular-nums`}
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Utilisé automatiquement pour les services qui n’ont pas de tarif spécifique ci-dessous.
            </p>
          </div>

          {services.length > 0 && (
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Tarifs par prestation (facultatif — {tenant.currency})
                </span>
                <span className="text-[11px] text-slate-500">Laissez vide = tarif standard</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                {services.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">{s.name}</div>
                      <div className="text-[10px] text-slate-400">Délai {s.duration_hours}h</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      placeholder={String(garForm.default_price_xof || 0)}
                      value={garmentServicePrices[s.id] ?? ''}
                      onChange={(e) =>
                        setGarmentServicePrices((prev) => ({
                          ...prev,
                          [s.id]: e.target.value,
                        }))
                      }
                      className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-[#EA580C] focus:outline-none shrink-0"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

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
              {submitting
                ? 'Enregistrement...'
                : editingGarment
                ? 'Enregistrer les modifications'
                : 'Enregistrer le vêtement'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modale : Gérer les catégories */}
      <LpModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="Catégories de vêtements"
        subtitle="Classez vos articles par famille pour accélérer la prise de dépôt et la navigation sur votre site."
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
              <div className="divide-y divide-slate-200 rounded-md border border-slate-300 overflow-hidden max-h-72 overflow-y-auto">
                {categories.map((c) => {
                  const count = garments.filter((g) => g.category_id === c.id).length;
                  return (
                    <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white gap-2">
                      <span className="font-semibold text-slate-800">{c.name}</span>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-slate-400 tabular-nums">{count} article(s)</span>
                        {count === 0 && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'category', id: c.id, name: c.name })}
                            className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                            title="Supprimer cette catégorie vide"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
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
        subtitle="Prestation proposée au comptoir et affichée avec sa photo et son délai sur votre site client."
        icon={<Clock className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleSaveService} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Photo d’illustration du service</label>
            <input
              ref={serviceFileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadServicePhoto(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3 p-3 rounded-md border border-slate-300 bg-slate-50/70">
              {svcForm.image_url ? (
                <img
                  src={svcForm.image_url}
                  alt="Aperçu service"
                  className="w-20 h-14 rounded-md object-cover border border-slate-300 shrink-0"
                />
              ) : (
                <div className="w-20 h-14 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-400 shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingServicePhoto}
                    onClick={() => serviceFileRef.current?.click()}
                    className={LP_BTN_SECONDARY}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingServicePhoto ? 'Import en cours...' : svcForm.image_url ? 'Changer la photo' : 'Importer une photo'}
                  </button>
                  {svcForm.image_url && (
                    <button
                      type="button"
                      onClick={() => setSvcForm((prev) => ({ ...prev, image_url: '' }))}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Retirer
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">Formats acceptés : JPG, PNG ou WebP (max. 5 Mo).</p>
              </div>
            </div>
          </div>

          <div>
            <label className={LP_LABEL}>Intitulé du service *</label>
            <input
              required
              type="text"
              value={svcForm.name}
              onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })}
              placeholder="Ex : Lavage & repassage, Repassage Express 24h, Nettoyage à sec..."
              className={LP_INPUT}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LP_LABEL}>Délai moyen (heures) *</label>
              <input
                required
                type="number"
                min={1}
                value={svcForm.duration_hours}
                onChange={(e) => setSvcForm({ ...svcForm, duration_hours: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label className={LP_LABEL}>Tarif indicatif ({tenant.currency})</label>
              <input
                type="number"
                min={0}
                step={50}
                value={svcForm.default_price_xof}
                onChange={(e) => setSvcForm({ ...svcForm, default_price_xof: Number(e.target.value) })}
                className={`${LP_INPUT} tabular-nums`}
              />
              <p className="text-[10px] text-slate-400 mt-0.5">Utilisé uniquement si un vêtement libre est saisi.</p>
            </div>
          </div>
          <div>
            <label className={LP_LABEL}>Description affichée sur le site client</label>
            <textarea
              rows={3}
              value={svcForm.description}
              onChange={(e) => setSvcForm({ ...svcForm, description: e.target.value })}
              placeholder="Expliquez simplement en quoi consiste ce traitement..."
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
            <button type="submit" disabled={submitting || uploadingServicePhoto} className={LP_BTN_PRIMARY}>
              {submitting ? 'Enregistrement...' : editingService ? 'Enregistrer les modifications' : 'Ajouter le service'}
            </button>
          </div>
        </form>
      </LpModal>

      {/* Modale : Confirmation de suppression */}
      <LpModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Confirmer la suppression"
        subtitle="Les commandes déjà enregistrées conservent leur historique."
        icon={<Trash2 className="w-5 h-5 text-red-600" />}
        maxWidth="sm"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-700 leading-relaxed">
              Voulez-vous vraiment supprimer{' '}
              <strong>
                {deleteTarget.kind === 'garment'
                  ? 'le vêtement'
                  : deleteTarget.kind === 'service'
                  ? 'le service'
                  : 'la catégorie'}{' '}
                « {deleteTarget.name} »
              </strong>{' '}
              ? Il ne sera plus visible sur votre site client ni dans les nouvelles prises de dépôt.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className={LP_BTN_SECONDARY}>
                Annuler
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-600 bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {submitting ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        )}
      </LpModal>
    </div>
  );
};
