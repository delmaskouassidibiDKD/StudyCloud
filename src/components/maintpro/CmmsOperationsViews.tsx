import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRightCircle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Gauge,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  InspectionPoint,
  MaintInspection,
  MaintPmPlan,
  MaintProState,
  MaintRequest,
  MaintSite,
  PmTriggerType,
  RequestStatus,
  TaskPriority,
  formatFrDate,
  formatIsoDate,
} from './types';

/* ============================================================================
 * 1. DEMANDES D'INTERVENTION (DI -> QUALIFICATION -> CONVERSION OT) (§8)
 * ========================================================================== */

interface RequestsViewProps {
  state: MaintProState;
  selectedSiteId: string;
  onCreateRequest: (req: Partial<MaintRequest> & { title: string }) => Promise<void>;
  onUpdateRequest: (id: string, patch: Partial<MaintRequest>) => Promise<void>;
  onConvertRequest: (id: string, opts?: { priority?: TaskPriority; technicianIds?: string[]; decisionNote?: string }) => Promise<void>;
  onDeleteRequest: (id: string) => Promise<void>;
  onOpenWorkOrder?: (taskId: string) => void;
}

const REQ_STATUS_META: Record<RequestStatus, { label: string; cls: string }> = {
  BROUILLON: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
  SOUMISE: { label: 'Soumise', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30' },
  A_QUALIFIER: { label: 'À qualifier', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' },
  APPROUVEE: { label: 'Approuvée', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  REJETEE: { label: 'Rejetée', cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30' },
  CONVERTIE: { label: 'Convertie en OT', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30' },
  CLOTUREE: { label: 'Clôturée', cls: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' },
};

export const RequestsView: React.FC<RequestsViewProps> = ({
  state,
  selectedSiteId,
  onCreateRequest,
  onUpdateRequest,
  onConvertRequest,
  onDeleteRequest,
  onOpenWorkOrder,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | RequestStatus>('ALL');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [convertingReq, setConvertingReq] = useState<MaintRequest | null>(null);
  const [convertTechId, setConvertTechId] = useState('');
  const [convertPriority, setConvertPriority] = useState<TaskPriority>('HAUTE');
  const [convertNote, setConvertNote] = useState('');

  // Form state
  const [title, setTitle] = useState('');
  const [assetId, setAssetId] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('Panne mécanique');
  const [priority, setPriority] = useState<TaskPriority>('HAUTE');
  const [requesterName, setRequesterName] = useState(state.settings.chiefName || '');
  const [requesterContact, setRequesterContact] = useState('');
  const [description, setDescription] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.requests || []).filter((r) => {
      if (selectedSiteId && r.siteId && r.siteId !== selectedSiteId) return false;
      if (statusFilter === 'OPEN' && ['CONVERTIE', 'REJETEE', 'CLOTUREE'].includes(r.status)) return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'OPEN' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.number.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.assetName.toLowerCase().includes(q) ||
        r.requesterName.toLowerCase().includes(q)
      );
    });
  }, [state.requests, selectedSiteId, statusFilter, search]);

  const counts = useMemo(() => {
    const list = state.requests || [];
    return {
      total: list.length,
      toQualify: list.filter((r) => r.status === 'SOUMISE' || r.status === 'A_QUALIFIER').length,
      converted: list.filter((r) => r.status === 'CONVERTIE').length,
      urgent: list.filter((r) => r.priority === 'URGENTE' && !['CONVERTIE', 'REJETEE', 'CLOTUREE'].includes(r.status)).length,
    };
  }, [state.requests]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const asset = state.assets.find((a) => a.id === assetId);
    await onCreateRequest({
      title: title.trim(),
      assetId: asset?.id,
      assetName: asset?.name || '',
      siteId: asset?.siteId || selectedSiteId || undefined,
      location: location.trim() || asset?.location || '',
      category,
      priority,
      requesterName: requesterName.trim(),
      requesterContact: requesterContact.trim(),
      description: description.trim(),
    });
    setTitle('');
    setDescription('');
    setAssetId('');
    setLocation('');
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9AAAB6]">Total demandes</div>
          <div className="text-xl font-bold tabular-nums mt-1">{counts.total}</div>
        </div>
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9AAAB6]">À qualifier</div>
          <div className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">{counts.toQualify}</div>
        </div>
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9AAAB6]">Urgentes ouvertes</div>
          <div className="text-xl font-bold tabular-nums text-red-600 dark:text-red-400 mt-1">{counts.urgent}</div>
        </div>
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9AAAB6]">Converties en OT</div>
          <div className="text-xl font-bold tabular-nums text-[#2457D6] dark:text-blue-400 mt-1">{counts.converted}</div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher n° DI, machine, demandeur..."
              className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="OPEN">Ouvertes à traiter</option>
            <option value="SOUMISE">Soumises</option>
            <option value="A_QUALIFIER">À qualifier</option>
            <option value="APPROUVEE">Approuvées</option>
            <option value="CONVERTIE">Converties en OT</option>
            <option value="REJETEE">Rejetées</option>
            <option value="CLOTUREE">Clôturées</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouvelle demande (DI)</span>
        </button>
      </div>

      {/* Formulaire création DI */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 p-4 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide">Créer une demande d’intervention (DI)</h3>
            <button type="button" onClick={() => setIsFormOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Objet / anomalie constatée *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex : Fuite d’huile sur réducteur convoyeur ligne 2"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Priorité proposée</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="NORMALE">Normale</option>
                <option value="HAUTE">Haute</option>
                <option value="URGENTE">Urgente (arrêt / sécurité)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Équipement concerné</label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="">— Non rattaché / Zone libre —</option>
                {state.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Emplacement / Zone</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Hall A, Bâtiment technique..."
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option>Panne mécanique</option>
                <option>Panne électrique</option>
                <option>Froid / HVAC</option>
                <option>Hydraulique / Pneumatique</option>
                <option>Sécurité / HSE</option>
                <option>Bâtiment / Utilités</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Demandeur</label>
              <input
                type="text"
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="Nom de l’opérateur ou responsable"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Contact / Téléphone</label>
              <input
                type="text"
                value={requesterContact}
                onChange={(e) => setRequesterContact(e.target.value)}
                placeholder="Téléphone ou poste interne"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold mb-1">Description détaillée & symptômes</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Circonstances, code défaut affiché, disponibilité de la machine..."
                className="w-full p-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
            >
              Soumettre la demande
            </button>
          </div>
        </form>
      )}

      {/* Tableau des demandes */}
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <AlertTriangle className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-xs font-semibold">Aucune demande d’intervention trouvée</div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Les signalements opérateurs, formulaires web et scans QR apparaissent ici pour qualification avant conversion en Ordre de Travail.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] uppercase text-slate-500 dark:text-[#9AAAB6]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">N° / Source</th>
                  <th className="px-3 py-2.5 font-semibold">Demande & Équipement</th>
                  <th className="px-3 py-2.5 font-semibold">Demandeur</th>
                  <th className="px-3 py-2.5 font-semibold">Priorité</th>
                  <th className="px-3 py-2.5 font-semibold">Statut</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                {filtered.map((req) => {
                  const st = REQ_STATUS_META[req.status] || REQ_STATUS_META.SOUMISE;
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 dark:hover:bg-[#1F2C39]/60">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono font-bold text-[11px]">{req.number}</div>
                        <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6]">
                          {req.source === 'QR' ? 'Scan QR' : 'Web'} · {formatFrDate(req.createdAt.slice(0, 10))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 max-w-md">
                        <div className="font-semibold">{req.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] truncate">
                          {req.assetName || req.location || 'Zone non précisée'} · {req.category}
                        </div>
                        {req.decisionNote && (
                          <div className="text-[10.5px] text-[#2457D6] dark:text-blue-400 mt-0.5">Décision : {req.decisionNote}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div>{req.requesterName || '—'}</div>
                        {req.requesterContact && (
                          <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6]">{req.requesterContact}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                            req.priority === 'URGENTE'
                              ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                              : req.priority === 'HAUTE'
                              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                              : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {req.priority}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {req.status !== 'CONVERTIE' && req.status !== 'REJETEE' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConvertingReq(req);
                                setConvertPriority(req.priority);
                                setConvertTechId(state.team[0]?.id || '');
                                setConvertNote('');
                              }}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <ArrowRightCircle className="w-3.5 h-3.5" />
                              <span>Convertir en OT</span>
                            </button>
                          )}
                          {req.convertedTaskId && onOpenWorkOrder && (
                            <button
                              type="button"
                              onClick={() => onOpenWorkOrder(req.convertedTaskId!)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold cursor-pointer"
                            >
                              <Wrench className="w-3 h-3" />
                              <span>Voir l’OT</span>
                            </button>
                          )}
                          {req.status !== 'CONVERTIE' && req.status !== 'REJETEE' && (
                            <button
                              type="button"
                              onClick={() => void onUpdateRequest(req.id, { status: 'REJETEE', decisionNote: 'Demande rejetée après qualification' })}
                              className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] hover:bg-red-50 dark:hover:bg-red-500/15 text-[11px] text-red-600 dark:text-red-400 cursor-pointer"
                            >
                              Rejeter
                            </button>
                          )}
                          {confirmDeleteId === req.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteRequest(req.id);
                                setConfirmDeleteId(null);
                              }}
                              className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(req.id)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:border-red-400 text-slate-500 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
                              title="Supprimer la demande"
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

      {/* Modale Conversion DI -> OT */}
      {convertingReq && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[99990] bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wide">
                Convertir {convertingReq.number} en Ordre de Travail
              </div>
              <button type="button" onClick={() => setConvertingReq(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746]">
                <div className="font-semibold">{convertingReq.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                  {convertingReq.assetName || convertingReq.location || 'Équipement à préciser'}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Priorité validée par le responsable</label>
                <select
                  value={convertPriority}
                  onChange={(e) => setConvertPriority(e.target.value as TaskPriority)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                >
                  <option value="NORMALE">Normale</option>
                  <option value="HAUTE">Haute</option>
                  <option value="URGENTE">Urgente (passe l’équipement à l’arrêt)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Technicien affecté</label>
                <select
                  value={convertTechId}
                  onChange={(e) => setConvertTechId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                >
                  <option value="">— Affectation ultérieure —</option>
                  {state.team.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.specialty})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Note de qualification</label>
                <input
                  type="text"
                  value={convertNote}
                  onChange={(e) => setConvertNote(e.target.value)}
                  placeholder="Consignes, outillage ou pièces à prévoir..."
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-[#293746] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConvertingReq(null)}
                className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onConvertRequest(convertingReq.id, {
                    priority: convertPriority,
                    technicianIds: convertTechId ? [convertTechId] : [],
                    decisionNote: convertNote.trim() || undefined,
                  });
                  setConvertingReq(null);
                }}
                className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
              >
                Créer l’Ordre de Travail
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

/* ============================================================================
 * 2. MAINTENANCE PRÉVENTIVE, COMPTEURS & CONDITIONNELLE (§10)
 * ========================================================================== */

interface PreventiveViewProps {
  state: MaintProState;
  selectedSiteId: string;
  onCreatePlan: (plan: Partial<MaintPmPlan> & { title: string }) => Promise<void>;
  onUpdatePlan: (id: string, patch: Partial<MaintPmPlan> & { rescheduleReason?: string }) => Promise<void>;
  onTriggerPlan: (id: string) => Promise<void>;
  onDeletePlan: (id: string) => Promise<void>;
}

export const PreventiveView: React.FC<PreventiveViewProps> = ({
  state,
  selectedSiteId,
  onCreatePlan,
  onUpdatePlan,
  onTriggerPlan,
  onDeletePlan,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [meterEditId, setMeterEditId] = useState<string | null>(null);
  const [meterValue, setMeterValue] = useState('');

  // Form
  const [title, setTitle] = useState('');
  const [assetId, setAssetId] = useState('');
  const [triggerType, setTriggerType] = useState<PmTriggerType>('CALENDAIRE');
  const [intervalDays, setIntervalDays] = useState('30');
  const [meterUnit, setMeterUnit] = useState('heures');
  const [meterThreshold, setMeterThreshold] = useState('500');
  const [conditionMetric, setConditionMetric] = useState('Température palier');
  const [conditionThreshold, setConditionThreshold] = useState('> 75 °C');
  const [assignedTechId, setAssignedTechId] = useState('');
  const [checklistText, setChecklistText] = useState('Contrôle visuel & propreté\nVérification niveaux & lubrification\nContrôle serrage & vibrations');

  const plans = useMemo(
    () => (state.pmPlans || []).filter((p) => !selectedSiteId || !p.siteId || p.siteId === selectedSiteId),
    [state.pmPlans, selectedSiteId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const asset = state.assets.find((a) => a.id === assetId);
    await onCreatePlan({
      title: title.trim(),
      assetId: asset?.id,
      assetName: asset?.name || '',
      siteId: asset?.siteId || selectedSiteId || undefined,
      triggerType,
      intervalDays: Math.max(1, Number(intervalDays) || 30),
      meterUnit,
      meterThreshold: Number(meterThreshold) || 0,
      conditionMetric,
      conditionThreshold,
      assignedTechId: assignedTechId || undefined,
      checklist: checklistText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setTitle('');
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-4 text-xs">
          <span>
            <strong className="tabular-nums">{plans.filter((p) => p.active).length}</strong> plans actifs
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            <strong className="tabular-nums">{plans.filter((p) => p.active && p.nextDueDate <= todayIso).length}</strong> à échéance
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouveau plan préventif</span>
        </button>
      </div>

      {isFormOpen && (
        <form onSubmit={handleSubmit} className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide">Nouvelle gamme de maintenance préventive</h3>
            <button type="button" onClick={() => setIsFormOpen(false)} className="text-slate-400 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Intitulé du plan / gamme *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex : Vidange & contrôle filtres groupe électrogène 250 kVA"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Mode de déclenchement</label>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as PmTriggerType)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="CALENDAIRE">Calendaire (périodicité en jours)</option>
                <option value="COMPTEUR">Par compteur (heures / km / cycles)</option>
                <option value="CONDITIONNEL">Conditionnel (seuil mesure)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Équipement ciblé</label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="">— Gamme multi-équipements —</option>
                {state.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            {triggerType === 'CALENDAIRE' && (
              <div>
                <label className="block text-[11px] font-semibold mb-1">Périodicité (jours)</label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={intervalDays}
                  onChange={(e) => setIntervalDays(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                />
              </div>
            )}
            {triggerType === 'COMPTEUR' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Unité compteur</label>
                  <input
                    type="text"
                    value={meterUnit}
                    onChange={(e) => setMeterUnit(e.target.value)}
                    placeholder="heures, km, cycles..."
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Seuil de déclenchement</label>
                  <input
                    type="number"
                    min={1}
                    value={meterThreshold}
                    onChange={(e) => setMeterThreshold(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                </div>
              </>
            )}
            {triggerType === 'CONDITIONNEL' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Grandeur mesurée</label>
                  <input
                    type="text"
                    value={conditionMetric}
                    onChange={(e) => setConditionMetric(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Seuil d’alerte</label>
                  <input
                    type="text"
                    value={conditionThreshold}
                    onChange={(e) => setConditionThreshold(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
                  />
                </div>
              </>
            )}
            <div>
              <label className="block text-[11px] font-semibold mb-1">Technicien référent</label>
              <select
                value={assignedTechId}
                onChange={(e) => setAssignedTechId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="">— Non assigné —</option>
                {state.team.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold mb-1">Points de gamme (1 point par ligne)</label>
              <textarea
                rows={3}
                value={checklistText}
                onChange={(e) => setChecklistText(e.target.value)}
                className="w-full p-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">
              Annuler
            </button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">
              Enregistrer la gamme
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
        {plans.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <CalendarClock className="w-6 h-6 text-slate-400 mx-auto" />
            <div className="text-xs font-semibold">Aucun plan de maintenance préventive configuré</div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Créez des gammes calendaires, par compteur (heures/km) ou conditionnelles pour générer automatiquement vos OT préventifs.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] uppercase text-slate-500 dark:text-[#9AAAB6]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Code</th>
                  <th className="px-3 py-2.5 font-semibold">Gamme & Équipement</th>
                  <th className="px-3 py-2.5 font-semibold">Déclencheur</th>
                  <th className="px-3 py-2.5 font-semibold">Prochaine échéance</th>
                  <th className="px-3 py-2.5 font-semibold">État</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                {plans.map((p) => {
                  const isDue = p.active && (p.nextDueDate <= todayIso || (p.triggerType === 'COMPTEUR' && p.meterThreshold > 0 && p.currentMeter >= p.meterThreshold));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-[#1F2C39]/60">
                      <td className="px-3 py-2.5 font-mono font-bold text-[11px] whitespace-nowrap">{p.code}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{p.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                          {p.assetName || 'Parc général'} · {p.checklist.length} point(s) de gamme
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {p.triggerType === 'CALENDAIRE' && <span>Tous les {p.intervalDays} j</span>}
                        {p.triggerType === 'COMPTEUR' && (
                          <div className="flex items-center gap-1.5">
                            <Gauge className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                            {meterEditId === p.id ? (
                              <span className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  value={meterValue}
                                  onChange={(e) => setMeterValue(e.target.value)}
                                  className="w-20 h-6 px-1.5 rounded border text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onUpdatePlan(p.id, { currentMeter: Number(meterValue) || 0 });
                                    setMeterEditId(null);
                                  }}
                                  className="h-6 px-2 rounded bg-[#2457D6] text-white text-[10.5px] cursor-pointer"
                                >
                                  OK
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setMeterEditId(p.id);
                                  setMeterValue(String(p.currentMeter || 0));
                                }}
                                className="underline decoration-dotted cursor-pointer"
                                title="Mettre à jour le relevé compteur"
                              >
                                {p.currentMeter} / {p.meterThreshold} {p.meterUnit}
                              </button>
                            )}
                          </div>
                        )}
                        {p.triggerType === 'CONDITIONNEL' && (
                          <span>
                            {p.conditionMetric} ({p.conditionThreshold})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={isDue ? 'font-bold text-amber-600 dark:text-amber-400' : ''}>
                          {formatFrDate(p.nextDueDate)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                            !p.active
                              ? 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                              : isDue
                              ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                          }`}
                        >
                          {!p.active ? 'En pause' : isDue ? 'À déclencher' : 'Planifié'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void onTriggerPlan(p.id)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Wrench className="w-3 h-3" />
                            <span>Générer OT</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onUpdatePlan(p.id, { active: !p.active })}
                            className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                            title={p.active ? 'Mettre en pause' : 'Réactiver'}
                          >
                            {p.active ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                          </button>
                          {confirmDeleteId === p.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeletePlan(p.id);
                                setConfirmDeleteId(null);
                              }}
                              className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] hover:border-red-400 text-slate-500 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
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
    </div>
  );
};

/* ============================================================================
 * 3. INSPECTIONS & RONDES (§11)
 * ========================================================================== */

interface InspectionsViewProps {
  state: MaintProState;
  selectedSiteId: string;
  onCreateInspection: (insp: Partial<MaintInspection> & { title: string }) => Promise<void>;
  onUpdateInspection: (id: string, patch: Partial<MaintInspection>) => Promise<void>;
  onDeleteInspection: (id: string) => Promise<void>;
  onCreateRequestFromAnomaly: (insp: MaintInspection, point: InspectionPoint) => Promise<void>;
}

export const InspectionsView: React.FC<InspectionsViewProps> = ({
  state,
  selectedSiteId,
  onCreateInspection,
  onUpdateInspection,
  onDeleteInspection,
  onCreateRequestFromAnomaly,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [activeInspId, setActiveInspId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [assetId, setAssetId] = useState('');
  const [inspectorName, setInspectorName] = useState(state.settings.chiefName || '');
  const [scheduledDate, setScheduledDate] = useState(() => formatIsoDate(new Date()));
  const [pointsText, setPointsText] = useState('Pression huile | 3.5-5 | bar\nTempérature moteur | < 80 | °C\nBruit / Vibration anormale | Absent | —');

  const inspections = useMemo(
    () => (state.inspections || []).filter((i) => !selectedSiteId || !i.siteId || i.siteId === selectedSiteId),
    [state.inspections, selectedSiteId]
  );

  const activeInsp = inspections.find((i) => i.id === activeInspId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const asset = state.assets.find((a) => a.id === assetId);
    const items: InspectionPoint[] = pointsText
      .split('\n')
      .map((line, idx) => {
        const [lbl, exp, unit] = line.split('|').map((s) => (s || '').trim());
        return {
          id: `pt_${idx + 1}`,
          label: lbl,
          expected: exp || 'Conforme',
          unit: unit || '',
          measured: '',
          result: 'NA' as const,
          comment: '',
        };
      })
      .filter((p) => p.label);

    await onCreateInspection({
      title: title.trim(),
      assetId: asset?.id,
      assetName: asset?.name || '',
      siteId: asset?.siteId || selectedSiteId || undefined,
      inspectorName: inspectorName.trim(),
      scheduledDate,
      items,
      status: 'PLANIFIEE',
    });
    setTitle('');
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs">
          <strong className="tabular-nums">{inspections.length}</strong> ronde(s) & inspection(s) ·{' '}
          <span className="text-red-600 dark:text-red-400 font-semibold">
            {inspections.filter((i) => i.status === 'ANOMALIE').length} avec anomalie
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouvelle inspection / ronde</span>
        </button>
      </div>

      {isFormOpen && (
        <form onSubmit={handleCreate} className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Titre de la ronde / inspection *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex : Ronde journalière local compresseurs & TGBT"
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Date prévue</label>
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Équipement / Zone</label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="">— Ronde multi-zones —</option>
                {state.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Inspecteur</label>
              <input
                type="text"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold mb-1">Points à vérifier (format : Libellé | Valeur attendue | Unité)</label>
              <textarea
                rows={3}
                value={pointsText}
                onChange={(e) => setPointsText(e.target.value)}
                className="w-full p-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">
              Annuler
            </button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">
              Créer la fiche d’inspection
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${activeInsp ? 'lg:col-span-6' : 'lg:col-span-12'} rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden`}>
          {inspections.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <ClipboardCheck className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold">Aucune inspection enregistrée</div>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                Créez des rondes structurées avec relevés mesurés et transformation en Demande d’Intervention en cas d’anomalie.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#293746]">
              {inspections.map((ins) => (
                <div
                  key={ins.id}
                  onClick={() => setActiveInspId(ins.id)}
                  className={`p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    activeInspId === ins.id
                      ? 'bg-[#EFF4FF] dark:bg-blue-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-[#1F2C39]/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#2457D6] dark:text-blue-400">{ins.code}</span>
                      <span className="text-xs font-semibold truncate">{ins.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] mt-0.5">
                      {formatFrDate(ins.scheduledDate)} · {ins.assetName || 'Multi-zones'} · {ins.inspectorName || '—'} · {ins.items.length} point(s)
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                        ins.status === 'ANOMALIE'
                          ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                          : ins.status === 'TERMINEE'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                          : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {ins.status}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteInspection(ins.id);
                        if (activeInspId === ins.id) setActiveInspId(null);
                      }}
                      className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {activeInsp && (
          <div className="lg:col-span-6 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2.5">
              <div>
                <div className="text-xs font-bold">{activeInsp.code} — {activeInsp.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                  Saisissez les valeurs mesurées et validez chaque point de contrôle.
                </div>
              </div>
              <button type="button" onClick={() => setActiveInspId(null)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {activeInsp.items.map((pt, idx) => (
                <div key={pt.id} className="p-3 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold">{idx + 1}. {pt.label}</div>
                    <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6]">
                      Attendu : <strong>{pt.expected} {pt.unit}</strong>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={pt.measured}
                      onChange={(e) => {
                        const nextItems = activeInsp.items.map((x) =>
                          x.id === pt.id ? { ...x, measured: e.target.value } : x
                        );
                        void onUpdateInspection(activeInsp.id, { items: nextItems });
                      }}
                      placeholder={`Mesure (${pt.unit || 'valeur'})`}
                      className="h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] text-xs"
                    />
                    <select
                      value={pt.result}
                      onChange={(e) => {
                        const val = e.target.value as 'CONFORME' | 'ANOMALIE' | 'NA';
                        const nextItems = activeInsp.items.map((x) =>
                          x.id === pt.id ? { ...x, result: val } : x
                        );
                        const hasAnomaly = nextItems.some((x) => x.result === 'ANOMALIE');
                        const allDone = nextItems.every((x) => x.result !== 'NA');
                        void onUpdateInspection(activeInsp.id, {
                          items: nextItems,
                          status: hasAnomaly ? 'ANOMALIE' : allDone ? 'TERMINEE' : 'EN_COURS',
                        });
                      }}
                      className="h-8 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#1B2632] text-xs"
                    >
                      <option value="NA">Non contrôlé</option>
                      <option value="CONFORME">Conforme</option>
                      <option value="ANOMALIE">Anomalie</option>
                    </select>
                    {pt.result === 'ANOMALIE' && (
                      <button
                        type="button"
                        onClick={() => void onCreateRequestFromAnomaly(activeInsp, pt)}
                        className="h-8 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Créer DI anomalie
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#293746]">
              <button
                type="button"
                onClick={() => {
                  const hasAnomaly = activeInsp.items.some((x) => x.result === 'ANOMALIE');
                  void onUpdateInspection(activeInsp.id, { status: hasAnomaly ? 'ANOMALIE' : 'TERMINEE' });
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Valider la ronde</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. SITES, BÂTIMENTS & ZONES (§3 & §7)
 * ========================================================================== */

interface SitesViewProps {
  state: MaintProState;
  selectedSiteId: string;
  onSelectSiteFilter: (siteId: string) => void;
  onCreateSite: (site: Omit<MaintSite, 'id'>) => Promise<void>;
  onDeleteSite: (id: string) => Promise<void>;
}

export const SitesView: React.FC<SitesViewProps> = ({
  state,
  selectedSiteId,
  onSelectSiteFilter,
  onCreateSite,
  onDeleteSite,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [building, setBuilding] = useState('');
  const [zone, setZone] = useState('');
  const [address, setAddress] = useState('');
  const [managerName, setManagerName] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateSite({
      code: code.trim().toUpperCase(),
      name: name.trim(),
      building: building.trim(),
      zone: zone.trim(),
      address: address.trim(),
      managerName: managerName.trim(),
    });
    setCode('');
    setName('');
    setBuilding('');
    setZone('');
    setAddress('');
    setManagerName('');
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs">
          <strong className="tabular-nums">{state.sites.length}</strong> site(s) enregistré(s) · Filtre actif :{' '}
          <strong>{selectedSiteId ? state.sites.find((s) => s.id === selectedSiteId)?.name || 'Site' : 'Tous les sites'}</strong>
        </div>
        <div className="flex items-center gap-2">
          {selectedSiteId && (
            <button
              type="button"
              onClick={() => onSelectSiteFilter('')}
              className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer"
            >
              Afficher tous les sites
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsFormOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter un site</span>
          </button>
        </div>
      </div>

      {isFormOpen && (
        <form onSubmit={handleSubmit} className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Code site</label>
              <input type="text" value={code} onChange={(e) => setCode(e.target.value)} placeholder="USINE-01" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Nom du site *</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Usine Zone Industrielle" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Responsable site</label>
              <input type="text" value={managerName} onChange={(e) => setManagerName(e.target.value)} placeholder="Nom du chef de site" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Bâtiment</label>
              <input type="text" value={building} onChange={(e) => setBuilding(e.target.value)} placeholder="Bâtiment Production A" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Zone / Atelier</label>
              <input type="text" value={zone} onChange={(e) => setZone(e.target.value)} placeholder="Ligne 1, Utilités..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Adresse</label>
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Rue, ville..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">Enregistrer</button>
          </div>
        </form>
      )}

      {state.sites.length === 0 ? (
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] py-12 px-4 text-center space-y-2">
          <Building2 className="w-6 h-6 text-slate-400 mx-auto" />
          <div className="text-xs font-semibold">Aucun site configuré</div>
          <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
            Structurez vos sites, bâtiments et zones pour filtrer équipements, préventifs et indicateurs par emplacement.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {state.sites.map((site) => {
            const siteAssets = state.assets.filter((a) => a.siteId === site.id).length;
            const active = selectedSiteId === site.id;
            return (
              <div
                key={site.id}
                className={`rounded-lg bg-white dark:bg-[#1B2632] border p-4 space-y-2.5 ${
                  active ? 'border-[#2457D6] ring-1 ring-[#2457D6]/30' : 'border-slate-200 dark:border-[#293746]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10.5px] font-bold text-[#2457D6] dark:text-blue-400">{site.code}</div>
                    <div className="text-sm font-bold">{site.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteSite(site.id)}
                    className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] space-y-0.5">
                  {(site.building || site.zone) && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>{[site.building, site.zone].filter(Boolean).join(' · ')}</span>
                    </div>
                  )}
                  {site.address && <div>{site.address}</div>}
                  {site.managerName && <div>Responsable : <strong>{site.managerName}</strong></div>}
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-[#293746] flex items-center justify-between text-xs">
                  <span className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{siteAssets} équipement(s)</span>
                  <button
                    type="button"
                    onClick={() => onSelectSiteFilter(active ? '' : site.id)}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                      active
                        ? 'bg-[#2457D6] text-white'
                        : 'border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744]'
                    }`}
                  >
                    {active ? 'Filtre actif' : 'Filtrer ce site'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
