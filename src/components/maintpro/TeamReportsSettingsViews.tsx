import React, { useMemo, useState } from 'react';
import {
  Copy,
  Database,
  FileDown,
  FileSpreadsheet,
  HardDrive,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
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
  MaintProState,
  MaintProStorageSummary,
  TechnicianMember,
  WorkshopSettings,
  formatFcfa,
  formatStorageBytesFr,
} from './types';
import {
  buildWhatsAppSummary,
  exportWeeklyReportPdf,
  exportWorkshopExcel,
} from '../../utils/maintproExport';

/* -------------------------------------------------------------------------- */
/* 1. ÉQUIPE & AFFECTATIONS                                                   */
/* -------------------------------------------------------------------------- */
interface TeamViewProps {
  state: MaintProState;
  onAddMember: (m: Omit<TechnicianMember, 'id'>) => void;
  onUpdateMember: (id: string, patch: Partial<TechnicianMember>) => void;
  onDeleteMember: (id: string) => void;
  onToast: (msg: string) => void;
}

export const TeamView: React.FC<TeamViewProps> = ({
  state,
  onAddMember,
  onUpdateMember,
  onDeleteMember,
  onToast,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<TechnicianMember['role']>('TECHNICIEN');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAddMember({
      name: name.trim(),
      specialty: specialty.trim() || 'Maintenance générale',
      phone: phone.trim(),
      role,
      presence: 'PRESENT',
    });
    setName('');
    setSpecialty('');
    setPhone('');
    setIsFormOpen(false);
    onToast('Membre ajouté à l’équipe maintenance.');
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Équipe maintenance ({state.team.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Suivi rapide des présences et de la charge de travail par technicien
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ajouter un technicien</span>
        </button>
      </div>

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-[#0051c3]/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label className="block text-xs font-semibold mb-1">Nom & Prénom</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Spécialité</label>
            <input
              type="text"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              placeholder="Mécanique, Électricité, Froid..."
              className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Téléphone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Rôle</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as TechnicianMember['role'])}
              className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            >
              <option value="TECHNICIEN">Technicien</option>
              <option value="CHEF">Chef d’atelier</option>
              <option value="MAGASINIER">Magasinier / Caisse</option>
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button type="button" onClick={() => setIsFormOpen(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-600 text-xs font-semibold cursor-pointer">
              Annuler
            </button>
            <button type="submit" className="px-4 py-1.5 rounded bg-[#0051c3] text-white text-xs font-semibold cursor-pointer">
              Enregistrer
            </button>
          </div>
        </form>
      )}

      <div className="rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#0d1424] border-b border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Technicien</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Spécialité</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">Téléphone</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-center">Tâches résolues</th>
                <th className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">Présence</th>
                <th className="py-2.5 px-3 text-right">Suppr.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
              {state.team.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    Aucun technicien enregistré. Ajoutez les membres de votre équipe pour les affecter aux pannes.
                  </td>
                </tr>
              ) : (
                state.team.map((member) => {
                const assigned = state.tasks.filter((t) => t.technicianIds.includes(member.id));
                const done = assigned.filter((t) => t.status === 'RESOLUE').length;
                return (
                  <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-900 dark:text-white">{member.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {member.role === 'CHEF' ? 'Chef d’atelier' : member.role === 'MAGASINIER' ? 'Magasinier' : 'Technicien'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      {member.specialty}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 tabular-nums whitespace-nowrap">
                      {member.phone || '—'}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 text-center tabular-nums font-bold text-slate-900 dark:text-white">
                      {done}/{assigned.length}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                      <select
                        value={member.presence}
                        onChange={(e) =>
                          onUpdateMember(member.id, { presence: e.target.value as TechnicianMember['presence'] })
                        }
                        className={`h-7 px-2 rounded border text-xs font-semibold bg-white dark:bg-[#0b1120] ${
                          member.presence === 'PRESENT'
                            ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                            : member.presence === 'EN_INTERVENTION'
                            ? 'border-blue-300 dark:border-blue-700 text-[#0051c3] dark:text-blue-400'
                            : 'border-slate-300 dark:border-slate-600 text-slate-500'
                        }`}
                      >
                        <option value="PRESENT">Présent atelier</option>
                        <option value="EN_INTERVENTION">En intervention</option>
                        <option value="ABSENT">Absent / Repos</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteMember(member.id)}
                        className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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
  );
};

/* -------------------------------------------------------------------------- */
/* 2. RAPPORTS & BILAN DIRECTION (KPIs pro, PDF, Excel, WhatsApp)             */
/* -------------------------------------------------------------------------- */
interface ReportsViewProps {
  state: MaintProState;
  onToast: (msg: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ state, onToast }) => {
  const stats = useMemo(() => {
    const totalAssets = state.assets.length || 1;
    const running = state.assets.filter((a) => a.status === 'EN_MARCHE').length;
    const availabilityPct = Math.round((running / totalAssets) * 100);

    const resolved = state.tasks.filter((t) => t.status === 'RESOLUE');
    const resolutionPct = state.tasks.length ? Math.round((resolved.length / state.tasks.length) * 100) : 100;
    const mttrMin = resolved.length
      ? Math.round(
          resolved.reduce((s, t) => s + (t.downtimeMinutes || Math.round(t.elapsedSeconds / 60)), 0) /
            resolved.length
        )
      : 0;
    const totalCost = state.tasks.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0);

    const topAssets = state.assets
      .map((a) => {
        const list = state.tasks.filter((t) => t.assetId === a.id);
        return {
          name: a.name,
          shortName: a.code,
          pannes: list.length,
          arretMin: list.reduce((s, t) => s + (t.downtimeMinutes || 0), 0),
          cout: list.reduce((s, t) => s + (t.estimatedCostFcfa || 0), 0),
        };
      })
      .sort((a, b) => b.pannes - a.pannes || b.arretMin - a.arretMin);

    return { availabilityPct, resolutionPct, mttrMin, totalCost, topAssets };
  }, [state]);

  const whatsappText = useMemo(() => buildWhatsAppSummary(state), [state]);

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      onToast('Résumé WhatsApp copié dans le presse-papiers.');
    } catch {
      onToast('Copie impossible sur ce navigateur.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Actions d'export direction */}
      <div className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Bilan & Indicateurs Direction
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Synthèse automatique de la disponibilité du parc, MTTR et top machines en panne
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await exportWeeklyReportPdf(state);
              onToast('Bilan Hebdomadaire PDF téléchargé.');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0051c3] hover:bg-[#00409c] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Télécharger Bilan PDF</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await exportWorkshopExcel(state);
              onToast('Classeur Excel (.xlsx) exporté.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#161f33] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Copier résumé WhatsApp</span>
          </button>
        </div>
      </div>

      {/* 4 KPIs GMAO Pro */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Disponibilité parc</div>
          <div className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {stats.availabilityPct}%
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">MTTR moyen</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {stats.mttrMin} min
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Taux de résolution</div>
          <div className="text-2xl font-bold tabular-nums text-[#0051c3] dark:text-blue-400 mt-1">
            {stats.resolutionPct}%
          </div>
        </div>
        <div className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90">
          <div className="text-xs text-slate-500 dark:text-slate-400">Coût maintenance estimé</div>
          <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {formatFcfa(stats.totalCost, state.settings.currency)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Top machines par temps d'arrêt */}
        <section className="lg:col-span-7 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 p-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-slate-800">
            Top équipements par temps d’arrêt (minutes)
          </h3>
          <div className="pt-4 h-[230px]">
            {stats.topAssets.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={stats.topAssets} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} vertical={false} />
                  <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Bar dataKey="arretMin" name="Arrêt (min)" fill="#0051c3" radius={[3, 3, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[220px] flex items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-4">
                Ajoutez vos équipements et enregistrez vos interventions pour afficher le classement des temps d’arrêt.
              </div>
            )}
          </div>
        </section>

        {/* Aperçu message WhatsApp prêt à envoyer */}
        <section className="lg:col-span-5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 p-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Point rapide WhatsApp
            </h3>
            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0051c3] dark:text-blue-400 hover:underline cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copier</span>
            </button>
          </div>
          <pre className="mt-3 flex-1 p-3 rounded-md bg-slate-50 dark:bg-[#0b1120] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed overflow-y-auto">
            {whatsappText}
          </pre>
        </section>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. PARAMÈTRES ATELIER, HSE & CATÉGORIES                                    */
/* -------------------------------------------------------------------------- */
interface SettingsViewProps {
  settings: WorkshopSettings;
  storageUsage?: MaintProStorageSummary | null;
  accountEmail?: string;
  onUpdateSettings: (patch: Partial<WorkshopSettings>) => void;
  onReloadCloud: () => void;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageUsage,
  accountEmail,
  onUpdateSettings,
  onReloadCloud,
  onToast,
}) => {
  const [newHse, setNewHse] = useState('');
  const [newCat, setNewCat] = useState('');

  return (
    <div className="space-y-4 max-w-4xl">
      <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-200 dark:border-slate-800">
          Identité de l’atelier (imprimée sur vos PDF, devis et factures)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Nom de l’atelier</label>
            <input
              type="text"
              value={settings.workshopName}
              onChange={(e) => onUpdateSettings({ workshopName: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Nom du Chef Maintenancier</label>
            <input
              type="text"
              value={settings.chiefName}
              onChange={(e) => onUpdateSettings({ chiefName: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Entreprise / Service</label>
            <input
              type="text"
              value={settings.companyName}
              onChange={(e) => onUpdateSettings({ companyName: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Téléphone</label>
            <input
              type="text"
              value={settings.phone}
              onChange={(e) => onUpdateSettings({ phone: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Adresse</label>
            <input
              type="text"
              value={settings.address}
              onChange={(e) => onUpdateSettings({ address: e.target.value })}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Devise</label>
              <input
                type="text"
                value={settings.currency}
                onChange={(e) => onUpdateSettings({ currency: e.target.value })}
                className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">TVA par défaut (%)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={settings.defaultVatRate}
                onChange={(e) => onUpdateSettings({ defaultVatRate: Number(e.target.value) || 0 })}
                className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs tabular-nums"
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Catégories libres */}
        <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Catégories d’équipements</h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              placeholder="Ajouter une catégorie..."
              className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const c = newCat.trim();
                if (!c || settings.categories.includes(c)) return;
                onUpdateSettings({ categories: [...settings.categories, c] });
                setNewCat('');
                onToast(`Catégorie "${c}" ajoutée.`);
              }}
              className="px-3 h-8 rounded-md bg-[#0051c3] text-white text-xs font-semibold cursor-pointer"
            >
              Ajouter
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-md">
            {settings.categories.map((cat) => (
              <div key={cat} className="px-3 py-2 flex items-center justify-between text-xs">
                <span>{cat}</span>
                {settings.categories.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ categories: settings.categories.filter((c) => c !== cat) })
                    }
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Check-list Sécurité HSE */}
        <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Check-list sécurité HSE</h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={newHse}
              onChange={(e) => setNewHse(e.target.value)}
              placeholder="Ajouter une règle sécurité..."
              className="flex-1 h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1120] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const h = newHse.trim();
                if (!h) return;
                onUpdateSettings({ hseChecklist: [...settings.hseChecklist, h] });
                setNewHse('');
                onToast('Point sécurité HSE ajouté.');
              }}
              className="px-3 h-8 rounded-md bg-[#0051c3] text-white text-xs font-semibold cursor-pointer"
            >
              Ajouter
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-md">
            {settings.hseChecklist.map((item) => (
              <div key={item} className="px-3 py-2 flex items-center justify-between text-xs gap-2">
                <span>{item}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ hseChecklist: settings.hseChecklist.filter((h) => h !== item) })
                  }
                  className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Sécurité compte & Stockage D1/R2 facturé sur Mon Stockage */}
      <section className="p-4 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Base de données Cloud isolée & facturation StudyCloud
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Espace strictement lié à votre compte{accountEmail ? ` (${accountEmail})` : ''} — inaccessible aux autres utilisateurs.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReloadCloud}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser depuis le Cloud</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b1120] space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#0051c3] dark:text-blue-400" />
                Données atelier (D1)
              </span>
              <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                {formatStorageBytesFr(storageUsage?.d1EstimatedBytes || 0)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {storageUsage?.d1RowsCount || 0} enregistrement(s) sur 11 tables (machines, pannes, bons, pièces, devis & factures)
            </p>
          </div>

          <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b1120] space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Médias atelier (R2)
              </span>
              <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                {formatStorageBytesFr(storageUsage?.r2Bytes || 0)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {storageUsage?.taskPhotosCount || 0} photo(s) · {storageUsage?.voucherMediaCount || 0} bon(s)/signature(s) · {storageUsage?.voiceNotesCount || 0} vocal(aux)
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          L’espace D1 et R2 utilisé par MaintPro est automatiquement comptabilisé dans votre quota global et visible dans le menu « Mon Stockage » de StudyCloud.
        </p>
      </section>
    </div>
  );
};
