import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Database,
  FileDown,
  FileSpreadsheet,
  HardDrive,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  MaintKpiBundle,
  MaintProState,
  MaintProStorageSummary,
  TeamRole,
  TechnicianCertification,
  TechnicianMember,
  WorkshopSettings,
  formatFcfa,
  formatIsoDate,
  formatStorageBytesFr,
  isTaskClosedStatus,
} from './types';
import {
  buildWhatsAppSummary,
  exportWeeklyReportPdf,
  exportWorkshopExcel,
} from '../../utils/maintproExport';
import { MaintProAPI } from '../../services/maintProApi';

/* -------------------------------------------------------------------------- */
/* 1. ÉQUIPE, COMPÉTENCES & HABILITATIONS (§12)                               */
/* -------------------------------------------------------------------------- */
interface TeamViewProps {
  state: MaintProState;
  onAddMember: (m: Omit<TechnicianMember, 'id'>) => void;
  onUpdateMember: (id: string, patch: Partial<TechnicianMember>) => void;
  onDeleteMember: (id: string) => void;
  onToast: (msg: string) => void;
}

const ROLE_LABELS: Record<TeamRole, string> = {
  PROPRIETAIRE: 'Propriétaire / Admin',
  RESPONSABLE: 'Responsable Maintenance',
  PLANIFICATEUR: 'Planificateur',
  SUPERVISEUR: 'Superviseur',
  CHEF: 'Chef d’atelier',
  TECHNICIEN: 'Technicien',
  MAGASINIER: 'Magasinier / Achats',
  HSE: 'Responsable HSE',
  AUDITEUR: 'Auditeur',
  DEMANDEUR: 'Demandeur interne',
};

export const TeamView: React.FC<TeamViewProps> = ({
  state,
  onAddMember,
  onUpdateMember,
  onDeleteMember,
  onToast,
}) => {
  const todayIso = useMemo(() => formatIsoDate(new Date()), []);
  const soonIso = useMemo(() => new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10), []);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('TECHNICIEN');
  const [hourlyRate, setHourlyRate] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [certName, setCertName] = useState('');
  const [certExp, setCertExp] = useState('');
  const [certifications, setCertifications] = useState<TechnicianCertification[]>([]);

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setSpecialty('');
    setPhone('');
    setEmail('');
    setRole('TECHNICIEN');
    setHourlyRate('');
    setSkillsText('');
    setCertifications([]);
    setIsFormOpen(true);
  };

  const openEdit = (m: TechnicianMember) => {
    setEditingId(m.id);
    setName(m.name);
    setSpecialty(m.specialty);
    setPhone(m.phone);
    setEmail(m.email || '');
    setRole(m.role);
    setHourlyRate(m.hourlyRateFcfa ? String(m.hourlyRateFcfa) : '');
    setSkillsText((m.skills || []).join(', '));
    setCertifications(m.certifications || []);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const skills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const payload: Partial<TechnicianMember> = {
      name: name.trim(),
      specialty: specialty.trim() || 'Maintenance générale',
      phone: phone.trim(),
      email: email.trim(),
      role,
      hourlyRateFcfa: Number(hourlyRate) || 0,
      skills,
      certifications,
    };
    if (editingId) {
      onUpdateMember(editingId, payload);
      onToast('Fiche technicien mise à jour.');
    } else {
      onAddMember({
        ...(payload as Omit<TechnicianMember, 'id'>),
        presence: 'PRESENT',
      });
      onToast('Membre ajouté à l’équipe.');
    }
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs">
          <strong className="tabular-nums">{state.team.length}</strong> membre(s) ·{' '}
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            {state.team.filter((m) => m.presence === 'PRESENT').length} présent(s)
          </span>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ajouter un membre</span>
        </button>
      </div>

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/50 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#293746] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide">
              {editingId ? 'Modifier le membre' : 'Nouveau technicien / intervenant'}
            </h3>
            <button type="button" onClick={() => setIsFormOpen(false)} className="text-slate-400 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Nom & Prénom *</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Rôle GMAO</label>
              <select value={role} onChange={(e) => setRole(e.target.value as TeamRole)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                {(Object.keys(ROLE_LABELS) as TeamRole[]).map((rk) => (
                  <option key={rk} value={rk}>{ROLE_LABELS[rk]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Spécialité principale</label>
              <input type="text" value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="Électricité, Mécanique, Froid..." className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Téléphone</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">E-mail professionnel</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Coût horaire ({state.settings.currency}/h)</label>
              <input type="number" min={0} value={hourlyRate} onChange={(e) => setHourlyRate(e.target.value)} placeholder="0" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Compétences (séparées par des virgules)</label>
              <input type="text" value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="Haute tension, Automatisme, Soudure TIG, HVAC" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
          </div>

          {/* Habilitations avec date d'expiration (§12) */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#293746] space-y-2">
            <div className="text-[11px] font-semibold">Habilitations & formations (alerte auto à 30 jours avant expiration)</div>
            <div className="flex flex-wrap gap-2">
              <input type="text" value={certName} onChange={(e) => setCertName(e.target.value)} placeholder="Ex : Habilitation électrique B2V/BR, CACES..." className="flex-1 min-w-[180px] h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              <input type="date" value={certExp} onChange={(e) => setCertExp(e.target.value)} className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              <button
                type="button"
                onClick={() => {
                  if (!certName.trim()) return;
                  setCertifications((prev) => [...prev, { name: certName.trim(), expiresAt: certExp || '' }]);
                  setCertName('');
                  setCertExp('');
                }}
                className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] text-xs font-semibold cursor-pointer"
              >
                + Ajouter
              </button>
            </div>
            {certifications.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {certifications.map((c, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-[11px]">
                    <span>{c.name}{c.expiresAt ? ` (exp. ${c.expiresAt})` : ''}</span>
                    <button type="button" onClick={() => setCertifications((p) => p.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-500 cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs font-medium cursor-pointer">
              Annuler
            </button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">
              Enregistrer
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] font-semibold uppercase text-slate-500 dark:text-[#9AAAB6]">
                <th className="py-2.5 px-3">Intervenant & Rôle</th>
                <th className="py-2.5 px-3">Spécialité & Compétences</th>
                <th className="py-2.5 px-3">Habilitations</th>
                <th className="py-2.5 px-3 text-center">OT clôturés</th>
                <th className="py-2.5 px-3">Présence</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#293746] text-xs">
              {state.team.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500 dark:text-[#9AAAB6]">
                    Aucun membre enregistré. Ajoutez vos techniciens pour suivre charge, compétences et habilitations.
                  </td>
                </tr>
              ) : (
                state.team.map((member) => {
                  const assigned = state.tasks.filter((t) => t.technicianIds.includes(member.id));
                  const done = assigned.filter((t) => isTaskClosedStatus(t.status)).length;
                  const certs = member.certifications || [];
                  return (
                    <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-[#1F2C39]/60">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{member.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                          {ROLE_LABELS[member.role] || member.role} {member.phone ? `· ${member.phone}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div>{member.specialty}</div>
                        {member.skills && member.skills.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {member.skills.slice(0, 4).map((sk) => (
                              <span key={sk} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] text-[10px]">
                                {sk}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {certs.length === 0 ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : (
                          <div className="space-y-1">
                            {certs.map((c, ci) => {
                              const expired = Boolean(c.expiresAt && c.expiresAt < todayIso);
                              const expiring = Boolean(c.expiresAt && !expired && c.expiresAt <= soonIso);
                              return (
                                <div
                                  key={ci}
                                  className={`text-[11px] flex items-center gap-1 ${
                                    expired
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : expiring
                                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                      : 'text-slate-600 dark:text-[#9AAAB6]'
                                  }`}
                                >
                                  {(expired || expiring) && <AlertTriangle className="w-3 h-3 shrink-0" />}
                                  <span>{c.name}{c.expiresAt ? ` (${c.expiresAt})` : ''}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center tabular-nums font-bold">
                        {done}/{assigned.length}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={member.presence}
                          onChange={(e) =>
                            onUpdateMember(member.id, { presence: e.target.value as TechnicianMember['presence'] })
                          }
                          className={`mp-status-select h-7 px-2 rounded-md border text-xs font-semibold ${
                            member.presence === 'PRESENT'
                              ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                              : member.presence === 'EN_INTERVENTION'
                              ? 'border-blue-300 dark:border-blue-700 text-[#2457D6] dark:text-blue-400'
                              : 'border-slate-300 dark:border-slate-600 text-slate-500'
                          }`}
                        >
                          <option value="PRESENT">Présent atelier</option>
                          <option value="EN_INTERVENTION">En intervention</option>
                          <option value="ABSENT">Absent / Repos</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(member)}
                            className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#263744] cursor-pointer"
                            title="Modifier"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === member.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteMember(member.id);
                                setConfirmDeleteId(null);
                              }}
                              className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(member.id)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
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
  );
};

/* -------------------------------------------------------------------------- */
/* 2. RAPPORTS & INDICATEURS DIRECTION EXPLICABLES (§14)                      */
/* -------------------------------------------------------------------------- */
interface ReportsViewProps {
  state: MaintProState;
  onToast: (msg: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ state, onToast }) => {
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [serverKpis, setServerKpis] = useState<MaintKpiBundle | null>(state.kpis || null);

  useEffect(() => {
    let active = true;
    MaintProAPI.getKpis({ periodDays })
      .then((res) => {
        if (active && res?.kpis) setServerKpis(res.kpis);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [periodDays, state.tasks.length, state.assets.length]);

  const topAssets = useMemo(() => {
    return state.assets
      .map((a) => {
        const list = state.tasks.filter((t) => t.assetId === a.id);
        return {
          name: a.name,
          shortName: a.code,
          pannes: list.length,
          arretMin: list.reduce((s, t) => s + (t.downtimeMinutes || 0), 0),
          cout: list.reduce((s, t) => s + Math.max(t.estimatedCostFcfa || 0, (t.partsCostFcfa || 0) + (t.laborCostFcfa || 0)), 0),
        };
      })
      .sort((a, b) => b.arretMin - a.arretMin || b.pannes - a.pannes)
      .slice(0, 10);
  }, [state.assets, state.tasks]);

  const whatsappText = useMemo(() => buildWhatsAppSummary(state), [state]);

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      onToast('Résumé WhatsApp copié dans le presse-papiers.');
    } catch {
      onToast('Copie impossible sur ce navigateur.');
    }
  };

  const kpiList = serverKpis
    ? [
        serverKpis.metrics.availabilityPct,
        serverKpis.metrics.mttrMinutes,
        serverKpis.metrics.mtbfHours,
        serverKpis.metrics.preventiveRatioPct,
        serverKpis.metrics.resolutionRatePct,
        serverKpis.metrics.periodCostFcfa,
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Barre période & exports (zéro bouton dupliqué) */}
      <div className="p-3 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500 dark:text-[#9AAAB6]">Période :</span>
          {[7, 30, 90, 365].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setPeriodDays(d)}
              className={`h-7 px-2.5 rounded-md border text-xs font-semibold cursor-pointer ${
                periodDays === d
                  ? 'bg-[#2457D6] text-white border-[#2457D6]'
                  : 'border-slate-300 dark:border-[#293746] hover:bg-slate-50 dark:hover:bg-[#263744]'
              }`}
            >
              {d}j
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await exportWeeklyReportPdf(state);
              onToast('Bilan Hebdomadaire PDF téléchargé.');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Bilan PDF</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await exportWorkshopExcel(state);
              onToast('Classeur Excel (.xlsx) exporté.');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {/* 6 KPIs avec formules explicites et drapeau données insuffisantes (§14) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {kpiList.map((m) => (
          <div
            key={m.label}
            className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] space-y-1.5"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600 dark:text-[#9AAAB6]">{m.label}</span>
              <span className="text-[10.5px] text-slate-400">{m.periodLabel}</span>
            </div>
            <div className="text-xl font-bold tabular-nums">
              {m.insufficientData || m.value === null
                ? 'Données insuffisantes'
                : m.unit === 'FCFA'
                ? formatFcfa(m.value, state.settings.currency)
                : `${m.value} ${m.unit}`}
            </div>
            <div className="text-[10.5px] text-slate-500 dark:text-[#7E94A6] leading-snug">
              Formule : {m.formula} (n = {m.sampleSize})
            </div>
            {m.note && (
              <div className="text-[10.5px] text-amber-600 dark:text-amber-400">{m.note}</div>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4">
          <h3 className="text-xs font-bold uppercase tracking-wide pb-2.5 border-b border-slate-200 dark:border-[#293746]">
            Top équipements par temps d’arrêt (minutes)
          </h3>
          <div className="pt-4 h-[230px]">
            {topAssets.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={topAssets} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} vertical={false} />
                  <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#7E94A6' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#7E94A6' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18222D',
                      border: '1px solid #293746',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#E7EDF2',
                    }}
                  />
                  <Bar dataKey="arretMin" name="Arrêt (min)" fill="#2457D6" radius={[3, 3, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[220px] flex items-center justify-center text-center text-xs text-slate-500 dark:text-[#9AAAB6] px-4">
                Ajoutez vos équipements et enregistrez vos interventions pour afficher le classement des temps d’arrêt.
              </div>
            )}
          </div>
        </section>

        {/* Aperçu WhatsApp — un seul bouton Copier (doublon supprimé) */}
        <section className="lg:col-span-5 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 flex flex-col">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-[#293746]">
            <h3 className="text-xs font-bold uppercase tracking-wide">Point rapide WhatsApp</h3>
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copier</span>
            </button>
          </div>
          <pre className="mt-3 flex-1 p-3 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-xs whitespace-pre-wrap font-sans leading-relaxed overflow-y-auto">
            {whatsappText}
          </pre>
        </section>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. PARAMÈTRES ATELIER, THÈME STUDYCLOUD, HSE & STOCKAGE                    */
/* -------------------------------------------------------------------------- */
interface SettingsViewProps {
  settings: WorkshopSettings;
  storageUsage?: MaintProStorageSummary | null;
  accountEmail?: string;
  isDark?: boolean;
  onToggleDark?: () => void;
  onUpdateSettings: (patch: Partial<WorkshopSettings>) => void;
  onReloadCloud: () => void;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageUsage,
  accountEmail,
  isDark = false,
  onToggleDark,
  onUpdateSettings,
  onReloadCloud,
  onToast,
}) => {
  const [newHse, setNewHse] = useState('');
  const [newCat, setNewCat] = useState('');

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Apparence synchronisée avec StudyCloud */}
      {onToggleDark && (
        <section className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wide">Apparence (synchronisée avec StudyCloud)</h2>
            <p className="text-xs text-slate-500 dark:text-[#9AAAB6] mt-0.5">
              Basculez entre le mode clair professionnel et le mode sombre cohérent avec Espace Cloud Pro et StudyCloud.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-md border border-slate-300 dark:border-[#354857] bg-slate-50 dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            <span>{isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}</span>
          </button>
        </section>
      )}

      <section className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wide pb-2 border-b border-slate-200 dark:border-[#293746]">
          Identité organisation & budget (imprimée sur vos PDF, devis et factures)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold mb-1">Nom de l’atelier / service maintenance</label>
            <input type="text" value={settings.workshopName} onChange={(e) => onUpdateSettings({ workshopName: e.target.value })} className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Responsable maintenance</label>
            <input type="text" value={settings.chiefName} onChange={(e) => onUpdateSettings({ chiefName: e.target.value })} className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Entreprise / Organisation</label>
            <input type="text" value={settings.companyName} onChange={(e) => onUpdateSettings({ companyName: e.target.value })} className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Téléphone</label>
            <input type="text" value={settings.phone} onChange={(e) => onUpdateSettings({ phone: e.target.value })} className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Adresse</label>
            <input type="text" value={settings.address} onChange={(e) => onUpdateSettings({ address: e.target.value })} className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Devise</label>
              <input type="text" value={settings.currency} onChange={(e) => onUpdateSettings({ currency: e.target.value })} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">TVA (%)</label>
              <input type="number" min={0} max={30} value={settings.defaultVatRate} onChange={(e) => onUpdateSettings({ defaultVatRate: Number(e.target.value) || 0 })} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Budget annuel</label>
              <input type="number" min={0} value={settings.annualBudgetFcfa || 0} onChange={(e) => onUpdateSettings({ annualBudgetFcfa: Number(e.target.value) || 0 })} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs tabular-nums" />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wide">Catégories d’équipements</h3>
          <div className="flex gap-2">
            <input type="text" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Ajouter une catégorie..." className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            <button
              type="button"
              onClick={() => {
                const c = newCat.trim();
                if (!c || settings.categories.includes(c)) return;
                onUpdateSettings({ categories: [...settings.categories, c] });
                setNewCat('');
                onToast(`Catégorie « ${c} » ajoutée.`);
              }}
              className="px-3 h-8 rounded-md bg-[#2457D6] text-white text-xs font-semibold cursor-pointer"
            >
              Ajouter
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#293746] border border-slate-200 dark:border-[#293746] rounded-md">
            {settings.categories.map((cat) => (
              <div key={cat} className="px-3 py-2 flex items-center justify-between text-xs">
                <span>{cat}</span>
                {settings.categories.length > 1 && (
                  <button type="button" onClick={() => onUpdateSettings({ categories: settings.categories.filter((c) => c !== cat) })} className="text-slate-400 hover:text-red-600 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wide">Check-list sécurité HSE / LOTO</h3>
          <div className="flex gap-2">
            <input type="text" value={newHse} onChange={(e) => setNewHse(e.target.value)} placeholder="Ajouter une règle sécurité..." className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            <button
              type="button"
              onClick={() => {
                const h = newHse.trim();
                if (!h) return;
                onUpdateSettings({ hseChecklist: [...settings.hseChecklist, h] });
                setNewHse('');
                onToast('Point sécurité HSE ajouté.');
              }}
              className="px-3 h-8 rounded-md bg-[#2457D6] text-white text-xs font-semibold cursor-pointer"
            >
              Ajouter
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#293746] border border-slate-200 dark:border-[#293746] rounded-md">
            {settings.hseChecklist.map((item) => (
              <div key={item} className="px-3 py-2 flex items-center justify-between text-xs gap-2">
                <span>{item}</span>
                <button type="button" onClick={() => onUpdateSettings({ hseChecklist: settings.hseChecklist.filter((h) => h !== item) })} className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="p-4 rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#293746]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-bold">Base Cloud isolée & quota StudyCloud</div>
              <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                Espace isolé par compte{accountEmail ? ` (${accountEmail})` : ''} — URLs médias signées 30 min & journal d’audit immuable.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReloadCloud}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-50 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#2457D6] dark:text-blue-400" />
                Données métier (D1)
              </span>
              <span className="font-bold tabular-nums">{formatStorageBytesFr(storageUsage?.d1EstimatedBytes || 0)}</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
              {storageUsage?.d1RowsCount || 0} enregistrement(s) (équipements, DI, OT, préventif, stock, facturation, audit)
            </p>
          </div>
          <div className="p-3 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Médias & GED privés (R2)
              </span>
              <span className="font-bold tabular-nums">{formatStorageBytesFr(storageUsage?.r2Bytes || 0)}</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6] tabular-nums">
              {storageUsage?.taskPhotosCount || 0} photo(s) · {storageUsage?.voucherMediaCount || 0} bon(s)/sig. · {storageUsage?.voiceNotesCount || 0} vocal(aux) · {storageUsage?.documentsCount || 0} doc(s)
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
