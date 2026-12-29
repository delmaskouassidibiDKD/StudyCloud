import React, { useEffect, useState } from 'react';
import { Check, Layers, Plus, RefreshCw, Save, Shirt, Sparkles, Tag } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { LP_ASSETS, formatFCFA } from './assets';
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
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await lavaPressingApi.createCategory({ name: newCatName.trim() });
    setNewCatName('');
    flashSaved('Catégorie ajoutée.');
    load();
  };

  const handleAddGarment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGar.name.trim() || !newGar.category_id) return;
    await lavaPressingApi.createGarment(newGar);
    setNewGar((prev) => ({ ...prev, name: '', description: '' }));
    flashSaved('Vêtement ajouté au catalogue.');
    load();
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSvc.name.trim()) return;
    await lavaPressingApi.createService(newSvc);
    setNewSvc({ name: '', default_price_xof: 500, duration_hours: 48, description: '', conditions_text: '' });
    flashSaved('Service ajouté.');
    load();
  };

  const handleSaveMatrixCell = async (garmentId: string, serviceId: string) => {
    const key = `${garmentId}::${serviceId}`;
    const val = Math.max(0, Math.round(Number(draftMatrix[key] || 0)));
    setSavingCell(key);
    try {
      await lavaPressingApi.setMatrixPrice(garmentId, serviceId, val);
      flashSaved('Tarif enregistré (les anciennes commandes restent inchangées).');
      load();
    } finally {
      setSavingCell('');
    }
  };

  return (
    <div className="space-y-5">
      {/* En-tête avec visuels professionnels du pressing */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#172033]">Vêtements, services & tarifs</h1>
          <p className="text-sm text-slate-500">
            Configurez votre catalogue et votre grille tarifaire. Toute modification ne s’applique qu’aux nouvelles commandes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              {savedNotice}
            </span>
          )}
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Vitrine visuelle des prestations (IMG-05, IMG-06, IMG-07, IMG-08) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { title: 'Nettoyage à sec', img: LP_ASSETS.dryCleaning, desc: 'Costumes, vestes & textiles nobles' },
          { title: 'Repassage pro', img: LP_ASSETS.ironingPro, desc: 'Finition vapeur haute précision' },
          { title: 'Mise sur cintre', img: LP_ASSETS.clothesHangers, desc: 'Chemises, robes & tenues habillées' },
          { title: 'Linge de maison', img: LP_ASSETS.laundryBasket, desc: 'Draps, serviettes & couvertures' },
        ].map((card) => (
          <div key={card.title} className="rounded-xl overflow-hidden bg-white border border-slate-200 shadow-sm">
            <div className="h-24 overflow-hidden bg-slate-100">
              <img src={card.img} alt={card.title} className="w-full h-full object-cover" />
            </div>
            <div className="p-3">
              <div className="text-xs font-bold text-slate-900">{card.title}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{card.desc}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Sous-onglets */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'garments', label: `Catalogue vêtements (${garments.length})`, icon: Shirt },
          { id: 'services', label: `Services & délais (${services.length})`, icon: Sparkles },
          { id: 'matrix', label: 'Grille tarifaire (Vêtement × Service)', icon: Layers },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold transition ${
                active
                  ? 'bg-[#111827] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'garments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Formulaires rapides */}
          <div className="space-y-4">
            <form onSubmit={handleAddGarment} className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#F97316]" />
                Ajouter un vêtement
              </h3>
              <input
                required
                type="text"
                value={newGar.name}
                onChange={(e) => setNewGar({ ...newGar, name: e.target.value })}
                placeholder="Ex : Boubou brodé, Costume 3 pièces..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={newGar.category_id}
                onChange={(e) => setNewGar({ ...newGar, category_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tarif par défaut ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={newGar.default_price_xof}
                  onChange={(e) => setNewGar({ ...newGar, default_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white hover:bg-orange-600"
              >
                Enregistrer le vêtement
              </button>
            </form>

            <form onSubmit={handleAddCategory} className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#F97316]" />
                Nouvelle catégorie
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Ex : Tenues traditionnelles"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white"
                >
                  Ajouter
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {categories.map((c) => (
                  <span
                    key={c.id}
                    className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                  >
                    {c.name}
                  </span>
                ))}
              </div>
            </form>
          </div>

          {/* Liste des vêtements */}
          <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                    <th className="py-3 px-4">Article</th>
                    <th className="py-3 px-4">Catégorie</th>
                    <th className="py-3 px-4">Prix par défaut</th>
                    <th className="py-3 px-4 text-right">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {garments.map((g) => {
                    const cat = categories.find((c) => c.id === g.category_id);
                    return (
                      <tr key={g.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-900">{g.name}</td>
                        <td className="py-3 px-4 text-slate-600">{cat?.name || '—'}</td>
                        <td className="py-3 px-4 font-bold text-[#172033]">
                          {formatFCFA(g.default_price_xof, tenant.currency)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await lavaPressingApi.updateGarment(g.id, { is_active: g.is_active ? 0 : 1 });
                              load();
                            }}
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                              g.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {g.is_active ? 'Actif' : 'Inactif'}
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

      {subTab === 'services' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddService} className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-slate-900">Créer un service</h3>
            <input
              required
              type="text"
              value={newSvc.name}
              onChange={(e) => setNewSvc({ ...newSvc, name: e.target.value })}
              placeholder="Ex : Traitement anti-acariens"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Prix base ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={newSvc.default_price_xof}
                  onChange={(e) => setNewSvc({ ...newSvc, default_price_xof: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Délai (heures)</label>
                <input
                  type="number"
                  min={1}
                  value={newSvc.duration_hours}
                  onChange={(e) => setNewSvc({ ...newSvc, duration_hours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <textarea
              rows={2}
              value={newSvc.description}
              onChange={(e) => setNewSvc({ ...newSvc, description: e.target.value })}
              placeholder="Description visible par les clients..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#F97316] py-2 text-xs font-semibold text-white hover:bg-orange-600"
            >
              Ajouter le service
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {services.map((s) => (
              <div key={s.id} className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">{s.name}</h4>
                    <span className="rounded-lg bg-orange-50 px-2.5 py-1 text-xs font-bold text-[#F97316] shrink-0">
                      {formatFCFA(s.default_price_xof, tenant.currency)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5">{s.description}</p>
                  {s.conditions_text && <p className="text-[11px] text-slate-400 mt-1">{s.conditions_text}</p>}
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span>Délai moyen : {s.duration_hours}h</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await lavaPressingApi.updateService(s.id, { is_active: s.is_active ? 0 : 1 });
                      load();
                    }}
                    className={`rounded-full px-2.5 py-0.5 font-semibold ${
                      s.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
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
                  <th className="py-2.5 px-3 font-bold text-slate-700 sticky left-0 bg-slate-50">Vêtement</th>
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
                      <div className="text-[10px] text-slate-400">Défaut: {g.default_price_xof}</div>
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
                              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={savingCell === key}
                              onClick={() => handleSaveMatrixCell(g.id, s.id)}
                              className="p-1.5 rounded-md bg-slate-100 text-slate-700 hover:bg-[#F97316] hover:text-white transition"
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
            <div className="text-xs text-slate-400">{prices.length} tarif(s) personnalisé(s) actif(s).</div>
          )}
        </div>
      )}
    </div>
  );
};
