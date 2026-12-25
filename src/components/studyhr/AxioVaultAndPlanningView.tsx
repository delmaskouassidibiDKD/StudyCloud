import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FolderOpen,
  MapPin,
  Plus,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { studyHrApi } from '../../services/studyHrApi';
import {
  EmptyState,
  Field,
  HrModal,
  Panel,
  SectionHeader,
  StatusBadge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  fileToBase64DataUrl,
  formatBytes,
  formatDateFr,
  inputCls,
} from './StudyHrUi';
import { buildAxioForceDownloadUrl } from './StudyHrDocumentPreviewModal';
import type {
  AxioChecklistItem,
  AxioReminderChecklist,
  StudyHrCalendarEvent,
  StudyHrDocument,
  StudyHrWorkspacePayload,
} from './types';

// ============================================================================
// 1. COFFRE-FORT DOCUMENTS & REÇUS
// ============================================================================

const VAULT_CATEGORIES = [
  'Reçus & Factures',
  'Statuts & Juridique',
  'Bail & Assurances',
  'Fiscal & Impôts',
  'Contrat de travail',
  'Pièce d’identité',
  'Autre document',
];

interface AxioDocumentsVaultViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onPreviewDocument: (doc: StudyHrDocument) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioDocumentsVaultView: React.FC<AxioDocumentsVaultViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onPreviewDocument,
  onNotify,
}) => {
  const [scope, setScope] = useState<'all' | 'company' | 'employees'>('all');
  const [empFilter, setEmpFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(VAULT_CATEGORIES[0]);
  const [employeeId, setEmployeeId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const empById = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.documents.filter((d) => {
      if (scope === 'company' && d.employeeId) return false;
      if (scope === 'employees' && !d.employeeId) return false;
      if (empFilter !== 'all' && (d.employeeId || '') !== empFilter) return false;
      if (!q) return true;
      const emp = d.employeeId ? empById.get(d.employeeId) : null;
      return `${d.title} ${d.fileName} ${d.category} ${emp ? `${emp.firstName} ${emp.lastName}` : ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [workspace.documents, scope, empFilter, search, empById]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      onNotify('Sélectionnez un fichier.', 'error');
      return;
    }
    setSaving(true);
    try {
      const dataUrl = await fileToBase64DataUrl(file);
      await studyHrApi.uploadDocument(tenantId, {
        employeeId: employeeId || null,
        title: title.trim() || file.name,
        category,
        classification: 'standard',
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataUrl,
        expiresAt,
      });
      setUploadOpen(false);
      setTitle('');
      setFile(null);
      setExpiresAt('');
      setEmployeeId('');
      await onRefresh();
      onNotify('Fichier archivé dans le coffre-fort.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur lors de l’envoi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Documents & Reçus"
        subtitle="Coffre-fort interne de la société : statuts, baux, factures, reçus et pièces employés"
        actions={
          <button type="button" onClick={() => setUploadOpen(true)} className={btnPrimary}>
            <Upload className="w-3.5 h-3.5" />
            Archiver un document
          </button>
        }
      />

      <Panel noPadding>
        <div className="p-3.5 border-b border-[#EFECE4] dark:border-[#1E2B38] flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F4F3EE] dark:bg-[#0F1720]">
            {(
              [
                { id: 'all', label: `Tous (${workspace.documents.length})` },
                { id: 'company', label: `Société (${workspace.documents.filter((d) => !d.employeeId).length})` },
                { id: 'employees', label: `Employés (${workspace.documents.filter((d) => Boolean(d.employeeId)).length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`px-3 py-1.5 rounded-md text-[12px] font-semibold transition-colors whitespace-nowrap ${
                  scope === t.id
                    ? 'bg-white dark:bg-[#192532] text-[#14181F] dark:text-[#F2F5F8] shadow-xs'
                    : 'text-[#6E7781] dark:text-[#8B9BB0]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#8B95A1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un fichier, reçu, employé..."
              className={`${inputCls} pl-8`}
            />
          </div>

          <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} className={`${inputCls} w-48`}>
            <option value="all">Tous les dossiers</option>
            {workspace.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.firstName} {e.lastName}
              </option>
            ))}
          </select>
        </div>

        {filteredDocs.length === 0 ? (
          <EmptyState
            icon={<FolderOpen className="w-6 h-6" />}
            title="Aucun document dans cette vue"
            description="Importez vos contrats, reçus de paiement, factures ou documents administratifs."
            action={
              <button type="button" onClick={() => setUploadOpen(true)} className={btnPrimary}>
                Archiver un fichier
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#FAF9F5] dark:bg-[#192532] text-[#6E7781] dark:text-[#8B9BB0] text-[11px] uppercase tracking-[0.05em] border-b border-[#EFECE4] dark:border-[#1E2B38]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Document</th>
                  <th className="px-4 py-3 font-semibold">Dossier</th>
                  <th className="px-4 py-3 font-semibold">Catégorie</th>
                  <th className="px-4 py-3 font-semibold">Expiration</th>
                  <th className="px-4 py-3 font-semibold text-right">Taille</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
                {filteredDocs.map((doc) => {
                  const emp = doc.employeeId ? empById.get(doc.employeeId) : null;
                  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
                  const isExpired = Boolean(doc.expiresAt && doc.expiresAt < todayStr);
                  return (
                    <tr key={doc.id} className="hover:bg-[#FAF9F5] dark:hover:bg-[#192532]/60">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onPreviewDocument(doc)}
                          className="text-left font-semibold text-[#14181F] dark:text-[#F2F5F8] hover:underline block"
                        >
                          {doc.title}
                        </button>
                        <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] truncate max-w-xs">
                          {doc.fileName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#14181F] dark:text-[#E5ECF2]">
                        {emp ? `${emp.firstName} ${emp.lastName}` : 'Société (Interne)'}
                      </td>
                      <td className="px-4 py-3 text-[#6E7781] dark:text-[#8B9BB0]">{doc.category}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {doc.expiresAt ? (
                          <StatusBadge
                            label={formatDateFr(doc.expiresAt)}
                            tone={isExpired ? 'error' : 'warning'}
                          />
                        ) : (
                          <span className="text-[#9CA3AF] dark:text-[#5D6E80]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#6E7781] dark:text-[#8B9BB0]">
                        {formatBytes(doc.sizeBytes)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPreviewDocument(doc)}
                            className={btnSecondary}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lire
                          </button>
                          {doc.downloadUrl && (
                            <a
                              href={buildAxioForceDownloadUrl(doc.downloadUrl)}
                              download={doc.fileName}
                              className={btnSecondary}
                              title="Télécharger"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await studyHrApi.deleteDocument(tenantId, doc.id);
                              await onRefresh();
                              onNotify('Document supprimé.');
                            }}
                            className={btnDanger}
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
        )}
      </Panel>

      <HrModal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Archiver un document" size="md">
        <form onSubmit={handleUpload} className="space-y-3.5">
          <Field label="Fichier" required>
            <input
              type="file"
              required
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setFile(f);
                if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ''));
              }}
              className={inputCls}
            />
          </Field>
          <Field label="Titre" required>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Catégorie">
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {VAULT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Rattacher à (optionnel)">
              <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={inputCls}>
                <option value="">Dossier Société</option>
                {workspace.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.firstName} {e.lastName}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Date d’expiration (optionnel)">
            <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUploadOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Envoi...' : 'Archiver'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};

// ============================================================================
// 2. PLANNING & VISITES DE LA SEMAINE (LUN → DIM)
// ============================================================================

const EVENT_CAT_META: Record<string, { label: string; dot: string }> = {
  visit: { label: 'Visite', dot: 'bg-[#C89B54]' },
  meeting: { label: 'Réunion', dot: 'bg-[#2563EB]' },
  delivery: { label: 'Livraison', dot: 'bg-[#15803D]' },
  admin: { label: 'Administratif', dot: 'bg-[#6D28D9]' },
  todo: { label: 'Tâche', dot: 'bg-[#6E7781]' },
  training: { label: 'Formation', dot: 'bg-[#0891B2]' },
  hr_deadline: { label: 'Échéance', dot: 'bg-[#B91C1C]' },
  interview: { label: 'Entretien', dot: 'bg-[#D97706]' },
};

const WEEKDAY_NAMES = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function getMondayOfWeek(isoDate: string): Date {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

function addDaysIso(d: Date, days: number): string {
  const copy = new Date(d.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy.toISOString().slice(0, 10);
}

interface AxioPlanningViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioPlanningView: React.FC<AxioPlanningViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onNotify,
}) => {
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const [anchorDate, setAnchorDate] = useState(todayStr);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<StudyHrCalendarEvent['category']>('visit');
  const [eventDate, setEventDate] = useState(todayStr);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');

  const weekDays = useMemo(() => {
    const mon = getMondayOfWeek(anchorDate);
    return WEEKDAY_NAMES.map((label, idx) => {
      const iso = addDaysIso(mon, idx);
      return { label, iso, dayNum: iso.slice(8, 10), monthNum: iso.slice(5, 7) };
    });
  }, [anchorDate]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, StudyHrCalendarEvent[]>();
    for (const ev of workspace.calendarEvents) {
      const list = map.get(ev.eventDate) || [];
      list.push(ev);
      map.set(ev.eventDate, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
    }
    return map;
  }, [workspace.calendarEvents]);

  const shiftWeek = (deltaWeeks: number) => {
    const mon = getMondayOfWeek(anchorDate);
    setAnchorDate(addDaysIso(mon, deltaWeeks * 7));
  };

  const openNewEvent = (dateIso: string) => {
    setTitle('');
    setCategory('visit');
    setEventDate(dateIso);
    setStartTime('09:00');
    setEndTime('10:00');
    setLocation('');
    setNotes('');
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !eventDate) return;
    setSaving(true);
    try {
      await studyHrApi.createCalendarEvent(tenantId, {
        title: title.trim(),
        category,
        eventDate,
        startTime,
        endTime,
        location: location.trim(),
        notes: notes.trim(),
      });
      setModalOpen(false);
      await onRefresh();
      onNotify('Activité ajoutée au planning.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur création activité.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleEventDone = async (ev: StudyHrCalendarEvent) => {
    try {
      const nextStatus = ev.status === 'done' ? 'todo' : 'done';
      await studyHrApi.updateCalendarEvent(tenantId, ev.id, { status: nextStatus });
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Impossible de mettre à jour.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Planning & Visites"
        subtitle={`Semaine du ${formatDateFr(weekDays[0].iso)} au ${formatDateFr(weekDays[6].iso)}`}
        actions={
          <>
            <div className="inline-flex items-center rounded-lg border border-[#DFDCD2] dark:border-[#26384B] bg-white dark:bg-[#192532] overflow-hidden">
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                className="px-2.5 py-2 hover:bg-[#F4F3EE] dark:hover:bg-[#223244] text-[#14181F] dark:text-[#E5ECF2]"
                title="Semaine précédente"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate(todayStr)}
                className="px-3 py-2 text-[12px] font-semibold text-[#14181F] dark:text-[#E5ECF2] border-x border-[#DFDCD2] dark:border-[#26384B] hover:bg-[#F4F3EE] dark:hover:bg-[#223244]"
              >
                Aujourd’hui
              </button>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                className="px-2.5 py-2 hover:bg-[#F4F3EE] dark:hover:bg-[#223244] text-[#14181F] dark:text-[#E5ECF2]"
                title="Semaine suivante"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <button type="button" onClick={() => openNewEvent(todayStr)} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              Planifier une activité
            </button>
          </>
        }
      />

      {/* 7-day weekly grid */}
      <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
        {weekDays.map((day) => {
          const isToday = day.iso === todayStr;
          const dayEvents = eventsByDate.get(day.iso) || [];
          return (
            <div
              key={day.iso}
              className={`bg-white dark:bg-[#141E28] border rounded-xl flex flex-col min-h-[260px] overflow-hidden ${
                isToday
                  ? 'border-[#C89B54] dark:border-[#D6A75E]'
                  : 'border-[#E4E1D8] dark:border-[#223040]'
              }`}
            >
              <div
                className={`px-3 py-2.5 border-b flex items-center justify-between ${
                  isToday
                    ? 'bg-[#FAF5EB] dark:bg-[#262118] border-[#EEDBB8] dark:border-[#3D3322]'
                    : 'bg-[#FAF9F5] dark:bg-[#192532] border-[#EFECE4] dark:border-[#1E2B38]'
                }`}
              >
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[#6E7781] dark:text-[#8B9BB0]">
                    {day.label}
                  </span>
                  <span
                    className={`text-[14px] font-bold tabular-nums ${
                      isToday ? 'text-[#9A6F2A] dark:text-[#D6A75E]' : 'text-[#14181F] dark:text-[#F2F5F8]'
                    }`}
                  >
                    {day.dayNum}/{day.monthNum}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openNewEvent(day.iso)}
                  title="Ajouter sur ce jour"
                  className="w-6 h-6 rounded-md flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-2 space-y-2 flex-1">
                {dayEvents.length === 0 ? (
                  <div className="text-[11.5px] text-[#9CA3AF] dark:text-[#556577] text-center py-6">
                    Rien de prévu
                  </div>
                ) : (
                  dayEvents.map((ev) => {
                    const meta = EVENT_CAT_META[ev.category] || EVENT_CAT_META.todo;
                    const done = ev.status === 'done';
                    return (
                      <div
                        key={ev.id}
                        className={`p-2.5 rounded-lg border transition-colors ${
                          done
                            ? 'bg-[#FAF9F5] dark:bg-[#101820] border-[#EFECE4] dark:border-[#1B2734] opacity-65'
                            : 'bg-[#FAF9F5] dark:bg-[#192532] border-[#E4E1D8] dark:border-[#243446]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleEventDone(ev)}
                            className="mt-0.5 text-[#6E7781] dark:text-[#8B9BB0] hover:text-[#15803D] shrink-0"
                            title={done ? 'Marquer à faire' : 'Marquer terminé'}
                          >
                            {done ? (
                              <CheckSquare className="w-3.5 h-3.5 text-[#15803D] dark:text-[#34D399]" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-[12.5px] font-semibold leading-snug ${
                                done
                                  ? 'line-through text-[#6E7781]'
                                  : 'text-[#14181F] dark:text-[#F2F5F8]'
                              }`}
                            >
                              {ev.title}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[#6E7781] dark:text-[#8B9BB0]">
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} />
                              <span>{meta.label}</span>
                              {ev.startTime && (
                                <span className="tabular-nums inline-flex items-center gap-0.5">
                                  · <Clock className="w-2.5 h-2.5" /> {ev.startTime}
                                </span>
                              )}
                            </div>
                            {ev.location && (
                              <div className="text-[11px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 truncate flex items-center gap-1">
                                <MapPin className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{ev.location}</span>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await studyHrApi.deleteCalendarEvent(tenantId, ev.id);
                              await onRefresh();
                              onNotify('Activité supprimée.');
                            }}
                            className="text-[#9CA3AF] hover:text-[#B91C1C] shrink-0"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      <HrModal open={modalOpen} onClose={() => setModalOpen(false)} title="Planifier une visite ou activité" size="md">
        <form onSubmit={handleSaveEvent} className="space-y-3.5">
          <Field label="Titre de l’activité" required>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ex: Visite chantier, RDV fournisseur, Livraison..." className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Catégorie">
              <select value={category} onChange={(e) => setCategory(e.target.value as any)} className={inputCls}>
                <option value="visit">Visite</option>
                <option value="meeting">Réunion</option>
                <option value="delivery">Livraison</option>
                <option value="admin">Administratif</option>
                <option value="todo">Tâche interne</option>
              </select>
            </Field>
            <Field label="Date" required>
              <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required className={inputCls} />
            </Field>
            <Field label="Heure début">
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Heure fin">
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Lieu / Adresse (optionnel)">
            <input value={location} onChange={(e) => setLocation(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Notes">
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Enregistrement...' : 'Ajouter au planning'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};

// ============================================================================
// 3. ÉCHÉANCES, RAPPELS & CHECKLISTS INTERNES
// ============================================================================

interface AxioRemindersViewProps {
  tenantId: string;
  workspace: StudyHrWorkspacePayload;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const AxioRemindersView: React.FC<AxioRemindersViewProps> = ({
  tenantId,
  workspace,
  onRefresh,
  onNotify,
}) => {
  const todayStr = workspace.serverLocalDate || new Date().toISOString().slice(0, 10);
  const allItems = workspace.remindersChecklists || [];
  const reminders = useMemo(() => allItems.filter((r) => r.kind === 'reminder'), [allItems]);
  const checklists = useMemo(() => allItems.filter((r) => r.kind === 'checklist'), [allItems]);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<'reminder' | 'checklist'>('reminder');
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Administratif');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [initialLines, setInitialLines] = useState('');

  const [newItemTextByList, setNewItemTextByList] = useState<Record<string, string>>({});

  // Auto-detected deadlines from docs & contracts & deals
  const autoAlerts = useMemo(() => {
    const out: Array<{ id: string; title: string; date: string; kind: string }> = [];
    for (const d of workspace.documents) {
      if (d.expiresAt) out.push({ id: `d_${d.id}`, title: `Document : ${d.title}`, date: d.expiresAt, kind: 'Document' });
    }
    for (const c of workspace.contracts) {
      if (c.endDate && c.status === 'active') {
        const emp = workspace.employees.find((e) => e.id === c.employeeId);
        out.push({
          id: `c_${c.id}`,
          title: `Fin de contrat ${c.contractType} · ${emp ? `${emp.firstName} ${emp.lastName}` : c.title}`,
          date: c.endDate,
          kind: 'Contrat',
        });
      }
    }
    for (const dl of workspace.commercialDeals || []) {
      if (dl.dueDate && dl.status !== 'paid') {
        out.push({ id: `dl_${dl.id}`, title: `Facture / Opération : ${dl.title}`, date: dl.dueDate, kind: 'Commercial' });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10);
  }, [workspace.documents, workspace.contracts, workspace.commercialDeals, workspace.employees]);

  const openModal = (kind: 'reminder' | 'checklist') => {
    setModalKind(kind);
    setTitle('');
    setCategory(kind === 'reminder' ? 'Fiscal / Impôts' : 'Procédure interne');
    setDueDate(todayStr);
    setPriority('medium');
    setInitialLines('');
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const parsedItems: AxioChecklistItem[] =
        modalKind === 'checklist'
          ? initialLines
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .map((text, idx) => ({ id: `ci_${Date.now()}_${idx}`, text, done: false }))
          : [];
      await studyHrApi.createReminderChecklist(tenantId, {
        kind: modalKind,
        title: title.trim(),
        category,
        dueDate: modalKind === 'reminder' ? dueDate : '',
        priority,
        items: parsedItems,
      });
      setModalOpen(false);
      await onRefresh();
      onNotify(modalKind === 'reminder' ? 'Rappel créé.' : 'Checklist créée.');
    } catch (err: any) {
      onNotify(err?.message || 'Erreur enregistrement.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleReminder = async (r: AxioReminderChecklist) => {
    await studyHrApi.updateReminderChecklist(tenantId, r.id, {
      status: r.status === 'done' ? 'todo' : 'done',
    });
    await onRefresh();
  };

  const updateChecklistItems = async (cl: AxioReminderChecklist, nextItems: AxioChecklistItem[]) => {
    const allDone = nextItems.length > 0 && nextItems.every((i) => i.done);
    await studyHrApi.updateReminderChecklist(tenantId, cl.id, {
      items: nextItems,
      status: allDone ? 'done' : 'todo',
    });
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Échéances, Rappels & Checklists"
        subtitle="Ne manquez aucune obligation fiscale, renouvellement de contrat ou procédure récurrente"
        actions={
          <>
            <button type="button" onClick={() => openModal('checklist')} className={btnSecondary}>
              <CheckSquare className="w-3.5 h-3.5" />
              Nouvelle checklist
            </button>
            <button type="button" onClick={() => openModal('reminder')} className={btnPrimary}>
              <Bell className="w-3.5 h-3.5" />
              Nouveau rappel
            </button>
          </>
        }
      />

      {/* Automatic deadlines detected */}
      {autoAlerts.length > 0 && (
        <Panel title="Échéances détectées automatiquement" subtitle="Issues de vos contrats, documents et factures en cours" noPadding>
          <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
            {autoAlerts.map((a) => {
              const overdue = a.date < todayStr;
              return (
                <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${overdue ? 'text-[#B91C1C]' : 'text-[#C89B54]'}`}
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#14181F] dark:text-[#F2F5F8] truncate">
                        {a.title}
                      </div>
                      <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0]">
                        {a.kind} · Échéance : {formatDateFr(a.date)}
                      </div>
                    </div>
                  </div>
                  <StatusBadge label={overdue ? 'Dépassée' : 'À surveiller'} tone={overdue ? 'error' : 'warning'} />
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Reminders */}
        <Panel title={`Rappels d'échéances (${reminders.length})`} noPadding>
          {reminders.length === 0 ? (
            <EmptyState
              icon={<Bell className="w-5 h-5" />}
              title="Aucun rappel personnalisé"
              description="Créez des rappels pour le loyer, les déclarations fiscales, assurances ou renouvellements."
              action={
                <button type="button" onClick={() => openModal('reminder')} className={btnSecondary}>
                  Ajouter un rappel
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#1E2B38]">
              {reminders.map((r) => {
                const done = r.status === 'done';
                return (
                  <div key={r.id} className="px-4 py-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleReminder(r)}
                        className="mt-0.5 text-[#6E7781] hover:text-[#15803D]"
                      >
                        {done ? (
                          <CheckSquare className="w-4 h-4 text-[#15803D] dark:text-[#34D399]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div
                          className={`text-[13.5px] font-semibold ${
                            done ? 'line-through text-[#6E7781]' : 'text-[#14181F] dark:text-[#F2F5F8]'
                          }`}
                        >
                          {r.title}
                        </div>
                        <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5">
                          {r.category}
                          {r.dueDate ? ` · ${formatDateFr(r.dueDate)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge
                        label={done ? 'Fait' : r.priority === 'high' ? 'Prioritaire' : 'En cours'}
                        tone={done ? 'success' : r.priority === 'high' ? 'error' : 'info'}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.deleteReminderChecklist(tenantId, r.id);
                          await onRefresh();
                        }}
                        className="text-[#9CA3AF] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        {/* Checklists */}
        <Panel title={`Checklists internes (${checklists.length})`}>
          {checklists.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="w-5 h-5" />}
              title="Aucune checklist créée"
              description="Listez vos routines mensuelles (clôture de caisse, paie, inventaire, ouverture de chantier...)."
              action={
                <button type="button" onClick={() => openModal('checklist')} className={btnSecondary}>
                  Créer une checklist
                </button>
              }
            />
          ) : (
            <div className="space-y-4">
              {checklists.map((cl) => {
                const doneCount = cl.items.filter((i) => i.done).length;
                const draftText = newItemTextByList[cl.id] || '';
                return (
                  <div
                    key={cl.id}
                    className="p-3.5 rounded-lg border border-[#EFECE4] dark:border-[#1E2B38] bg-[#FAF9F5] dark:bg-[#0F1720] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[13.5px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">
                          {cl.title}
                        </div>
                        <div className="text-[11.5px] text-[#6E7781] dark:text-[#8B9BB0] tabular-nums">
                          {doneCount}/{cl.items.length} étape(s) validée(s)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await studyHrApi.deleteReminderChecklist(tenantId, cl.id);
                          await onRefresh();
                        }}
                        className="text-[#9CA3AF] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {cl.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                          <button
                            type="button"
                            onClick={() => {
                              const next = cl.items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x));
                              void updateChecklistItems(cl, next);
                            }}
                            className="flex items-center gap-2 text-left min-w-0 flex-1"
                          >
                            {item.done ? (
                              <Check className="w-3.5 h-3.5 text-[#15803D] dark:text-[#34D399] shrink-0" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-[#8B95A1] shrink-0" />
                            )}
                            <span
                              className={`truncate ${
                                item.done
                                  ? 'line-through text-[#6E7781]'
                                  : 'text-[#14181F] dark:text-[#E5ECF2]'
                              }`}
                            >
                              {item.text}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = cl.items.filter((x) => x.id !== item.id);
                              void updateChecklistItems(cl, next);
                            }}
                            className="text-[#9CA3AF] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!draftText.trim()) return;
                        const next = [...cl.items, { id: `ci_${Date.now()}`, text: draftText.trim(), done: false }];
                        setNewItemTextByList((prev) => ({ ...prev, [cl.id]: '' }));
                        void updateChecklistItems(cl, next);
                      }}
                      className="flex gap-2 pt-1"
                    >
                      <input
                        value={draftText}
                        onChange={(e) => setNewItemTextByList((prev) => ({ ...prev, [cl.id]: e.target.value }))}
                        placeholder="Ajouter une étape..."
                        className={`${inputCls} py-1.5 text-[12px]`}
                      />
                      <button type="submit" className={btnSecondary}>
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <HrModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={modalKind === 'reminder' ? 'Nouveau rappel d’échéance' : 'Nouvelle checklist interne'}
        size="md"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <Field label="Titre" required>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder={modalKind === 'reminder' ? 'Ex: Déclaration CNPS / Loyer mensuel' : 'Ex: Clôture mensuelle de la caisse'}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Catégorie">
              <input value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} />
            </Field>
            {modalKind === 'reminder' ? (
              <Field label="Date d’échéance">
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
              </Field>
            ) : (
              <Field label="Priorité">
                <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className={inputCls}>
                  <option value="low">Normale</option>
                  <option value="medium">Moyenne</option>
                  <option value="high">Haute</option>
                </select>
              </Field>
            )}
          </div>
          {modalKind === 'reminder' && (
            <Field label="Priorité">
              <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className={inputCls}>
                <option value="low">Normale</option>
                <option value="medium">Moyenne</option>
                <option value="high">Prioritaire</option>
              </select>
            </Field>
          )}
          {modalKind === 'checklist' && (
            <Field label="Étapes (une par ligne)">
              <textarea
                rows={4}
                value={initialLines}
                onChange={(e) => setInitialLines(e.target.value)}
                placeholder={'Vérifier tous les reçus du mois\nValider les salaires\nExporter le bilan'}
                className={inputCls}
              />
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Annuler
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </HrModal>
    </div>
  );
};
