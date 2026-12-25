/**
 * StudyCloud — NoteFlow École : Tableau de bord analytique (Style MaintPro)
 * Affiche les KPIs réels de l'établissement (remises professeurs, relevés en attente/validés,
 * moyenne générale et taux de réussite), les graphiques Recharts par niveau, la liste des classes
 * incomplètes et l'activité récente — ou l'écran d'accueil guidé si aucune école n'existe encore.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  GraduationCap,
  Inbox,
  Landmark,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  TrendingUp,
  Users,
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
import type { TeacherDashboardTab } from '../../../utils/teacherNavPersistence';
import {
  type GradeSubmissionItem,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import {
  formatDateTimeFr,
  getNfTokens,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface SchoolDashboardOverviewViewProps {
  workspace: SchoolWorkspaceResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenCreateSchool: () => void;
  onNavigateTab: (tab: TeacherDashboardTab) => void;
  onOpenMobileMenu: () => void;
}

export const SchoolDashboardOverviewView: React.FC<SchoolDashboardOverviewViewProps> = ({
  workspace,
  loading,
  error,
  onRefresh,
  onOpenCreateSchool,
  onNavigateTab,
  onOpenMobileMenu,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);
  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');

  const school = workspace?.school;
  const structure = workspace?.structure || [];
  const teachers = workspace?.teachers || [];
  const submissions = workspace?.submissions || [];

  const terms = useMemo(() => {
    const fromStruct = structure.filter((i) => i.kind === 'term').map((i) => i.name);
    const fromSubs = submissions.map((s) => s.termLabel).filter(Boolean);
    return Array.from(new Set([...fromStruct, ...fromSubs]));
  }, [structure, submissions]);

  const filteredSubs = useMemo(() => {
    if (selectedTerm === 'ALL') return submissions;
    return submissions.filter((s) => s.termLabel === selectedTerm);
  }, [submissions, selectedTerm]);

  // Garder la dernière version par (classe, matière, période) pour éviter le double comptage
  const latestSubs = useMemo(() => {
    const map = new Map<string, GradeSubmissionItem>();
    for (const s of filteredSubs) {
      const key = `${s.academicYear}|${s.className.toLowerCase()}|${s.termLabel.toLowerCase()}|${s.subjectName.toLowerCase()}`;
      const existing = map.get(key);
      if (!existing || s.version > existing.version || (s.version === existing.version && s.createdAt > existing.createdAt)) {
        map.set(key, s);
      }
    }
    return Array.from(map.values());
  }, [filteredSubs]);

  const stats = useMemo(() => {
    const activeTeachers = teachers.filter((t) => t.status === 'active');
    const teacherIdsWhoSent = new Set(latestSubs.map((s) => s.teacherId));
    const submissionRate =
      activeTeachers.length > 0
        ? Math.round((teacherIdsWhoSent.size / activeTeachers.length) * 100)
        : 0;

    const pendingCount = latestSubs.filter((s) => s.status === 'submitted').length;
    const validatedCount = latestSubs.filter((s) => s.status === 'validated').length;
    const revisionCount = latestSubs.filter((s) => s.status === 'needs_revision').length;

    const scale = school?.gradingScale || 20;
    const avgVals: number[] = [];
    let totalStudents = 0;
    let passedStudents = 0;

    for (const s of latestSubs) {
      const sd = s.structuredData;
      if (sd?.classAverage !== undefined && sd?.classAverage !== null && Number.isFinite(sd.classAverage)) {
        avgVals.push(Number(sd.classAverage));
      }
      if (Array.isArray(sd?.students) && sd.students.length > 0) {
        const numeric = sd.students
          .map((st) => st.average)
          .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
        totalStudents += numeric.length;
        passedStudents += numeric.filter((v) => v >= (s.gradingScale || scale) / 2).length;
      }
    }

    const globalAvg =
      avgVals.length > 0 ? avgVals.reduce((a, b) => a + b, 0) / avgVals.length : null;
    const passRate = totalStudents > 0 ? Math.round((passedStudents / totalStudents) * 100) : null;

    return {
      activeTeachersCount: activeTeachers.length,
      teachersSubmittedCount: teacherIdsWhoSent.size,
      submissionRate,
      pendingCount,
      validatedCount,
      revisionCount,
      totalReceived: latestSubs.length,
      globalAvg,
      passRate,
      scale,
    };
  }, [teachers, latestSubs, school?.gradingScale]);

  // Données graphiques groupées par niveau
  const levelChartData = useMemo(() => {
    const levels = structure.filter((i) => i.kind === 'level');
    const levelNames = Array.from(
      new Set([
        ...levels.map((l) => l.name),
        ...latestSubs.map((s) => s.levelName || 'Général').filter(Boolean),
      ])
    );

    return levelNames.map((lvlName) => {
      const lvlSubs = latestSubs.filter(
        (s) => (s.levelName || 'Général').toLowerCase() === lvlName.toLowerCase()
      );
      const valid = lvlSubs.filter((s) => s.status === 'validated').length;
      const pending = lvlSubs.filter((s) => s.status === 'submitted').length;
      const rev = lvlSubs.filter((s) => s.status === 'needs_revision').length;
      const avgs = lvlSubs
        .map((s) => s.structuredData?.classAverage)
        .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
      const moyenne =
        avgs.length > 0 ? Number((avgs.reduce((a, b) => a + b, 0) / avgs.length).toFixed(2)) : 0;

      return {
        niveau: lvlName,
        Valides: valid,
        EnAttente: pending,
        Correction: rev,
        Moyenne: moyenne,
      };
    });
  }, [structure, latestSubs]);

  // Suivi des classes : combien de relevés reçus vs attendus (via affectations profs)
  const classProgressRows = useMemo(() => {
    const levelsById = new Map(structure.filter((i) => i.kind === 'level').map((l) => [l.id, l.name]));
    const structClasses = structure.filter((i) => i.kind === 'class');

    return structClasses.map((cls) => {
      const levelName = (cls.parent_id && levelsById.get(cls.parent_id)) || 'Général';
      // Combien d'affectations de profs pointent vers cette classe
      let expected = 0;
      for (const t of teachers) {
        if (t.status !== 'active') continue;
        if (t.assignments && t.assignments.length > 0) {
          expected += t.assignments.filter(
            (a) => a.className.toLowerCase() === cls.name.toLowerCase()
          ).length;
        } else if (t.assignedClasses.some((c) => c.toLowerCase() === cls.name.toLowerCase())) {
          expected += Math.max(1, t.assignedSubjects.length);
        }
      }
      const clsSubs = latestSubs.filter((s) => s.className.toLowerCase() === cls.name.toLowerCase());
      const validated = clsSubs.filter((s) => s.status === 'validated').length;
      const received = clsSubs.length;
      const pct = expected > 0 ? Math.min(100, Math.round((received / expected) * 100)) : received > 0 ? 100 : 0;
      return {
        id: cls.id,
        className: cls.name,
        levelName,
        expected,
        received,
        validated,
        pct,
      };
    });
  }, [structure, teachers, latestSubs]);

  const recentSubs = useMemo(() => [...submissions].slice(0, 8), [submissions]);

  // État vide : aucune école créée
  if (!loading && !workspace) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
        <NoteFlowSectionHeader
          title="Espace École"
          subtitle="Pilotez votre établissement, vos professeurs et vos bulletins officiels"
          onOpenMobileMenu={onOpenMobileMenu}
          actions={
            <button
              type="button"
              onClick={onOpenCreateSchool}
              className={`h-9 px-4 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Créer mon école</span>
            </button>
          }
        />

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-20 md:pb-6 flex items-center justify-center">
          <div className={`w-full max-w-3xl rounded-xl border p-6 sm:p-8 space-y-6 ${tk.card}`}>
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#0051c3] text-white flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className={`text-lg font-bold ${tk.heading}`}>
                  Bienvenue dans l’espace Administration École NoteFlow
                </h2>
                <p className={`text-sm ${tk.muted}`}>
                  Centralisez automatiquement toutes les moyennes de vos professeurs par niveau et par classe, puis générez vos dossiers officiels pour le Ministère de l’Éducation.
                </p>
              </div>
            </div>

            {error && (
              <div
                className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                  isBlack ? 'bg-rose-950/40 border-rose-800 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  step: '01',
                  title: 'Créer votre établissement',
                  desc: 'Définissez le nom, le barème, le code ministère et le logo officiel.',
                  icon: Building2,
                },
                {
                  step: '02',
                  title: 'Niveaux, classes & matières (+ IA)',
                  desc: 'Configurez de la 6e à la Terminale ou l’université en 1 clic grâce à l’assistant IA.',
                  icon: Layers,
                },
                {
                  step: '03',
                  title: 'Affecter vos professeurs',
                  desc: 'Attribuez chaque enseignant à ses classes/matières avec lien personnel & code secret.',
                  icon: Users,
                },
                {
                  step: '04',
                  title: 'Réception & Envoi au Ministère',
                  desc: 'Validez les relevés reçus et exportez vos classes en Excel, PDF, Word ou lien officiel.',
                  icon: Landmark,
                },
              ].map((s) => {
                const Icon = s.icon;
                return (
                  <div key={s.step} className={`p-4 rounded-lg border ${tk.cardMuted}`}>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[11px] font-mono font-bold text-[#0051c3] dark:text-blue-400">
                        {s.step}
                      </span>
                      <Icon className="w-3.5 h-3.5 text-slate-400" />
                      <h3 className={`text-xs font-bold ${tk.heading}`}>{s.title}</h3>
                    </div>
                    <p className={`text-xs leading-relaxed ${tk.muted}`}>{s.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenCreateSchool}
                className={`h-10 px-6 rounded-lg text-xs flex items-center gap-2 ${tk.btnPrimary}`}
              >
                <Plus className="w-4 h-4" />
                <span>Créer mon premier établissement</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.canvas}`}>
      <NoteFlowSectionHeader
        title="Tableau de bord"
        schoolName={school?.name}
        academicYear={school?.activeAcademicYear}
        onOpenMobileMenu={onOpenMobileMenu}
        actions={
          <div className="flex items-center gap-1.5 sm:gap-2">
            {terms.length > 0 && (
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
                className={`h-8 px-2 sm:px-2.5 max-w-[116px] sm:max-w-none rounded-lg text-[11px] sm:text-xs font-medium ${tk.input}`}
              >
                <option value="ALL">Toutes périodes</option>
                {terms.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnSecondary}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('official_exports')}
              className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Landmark className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Envoi au Ministère</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-3 sm:p-6 pb-20 md:pb-6 space-y-5 sm:space-y-6">
        {loading && !workspace ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-[#0051c3]" />
            <span className={`text-xs font-medium ${tk.muted}`}>Chargement du tableau de bord...</span>
          </div>
        ) : (
          <>
            {/* 1. Bandeau KPIs (4 métriques essentielles, tabular-nums) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className={`p-4 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium ${tk.muted}`}>Remise professeurs</span>
                  <Users className="w-4 h-4 text-[#0051c3] dark:text-blue-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className={`text-2xl font-bold tabular-nums ${tk.heading}`}>
                    {stats.submissionRate}%
                  </span>
                  <span className={`text-xs tabular-nums ${tk.muted}`}>
                    ({stats.teachersSubmittedCount}/{stats.activeTeachersCount} actifs)
                  </span>
                </div>
                <div className={`mt-2.5 h-1.5 rounded-full overflow-hidden ${isBlack ? 'bg-slate-800' : 'bg-slate-100'}`}>
                  <div
                    className="h-full bg-[#0051c3] dark:bg-blue-500 rounded-full transition-all"
                    style={{ width: `${stats.submissionRate}%` }}
                  />
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium ${tk.muted}`}>Relevés reçus</span>
                  <Inbox className="w-4 h-4 text-amber-500" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className={`text-2xl font-bold tabular-nums ${tk.heading}`}>
                    {stats.totalReceived}
                  </span>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {stats.validatedCount} validés
                  </span>
                </div>
                <div className={`mt-2 flex items-center gap-3 text-[11px] tabular-nums ${tk.muted}`}>
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    {stats.pendingCount} en attente
                  </span>
                  {stats.revisionCount > 0 && (
                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                      {stats.revisionCount} à corriger
                    </span>
                  )}
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium ${tk.muted}`}>Moyenne établissement</span>
                  <TrendingUp className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className={`text-2xl font-bold tabular-nums ${tk.heading}`}>
                    {stats.globalAvg !== null ? stats.globalAvg.toFixed(2) : '—'}
                  </span>
                  <span className={`text-xs font-medium ${tk.muted}`}>/ {stats.scale}</span>
                </div>
                <div className={`mt-2 text-[11px] ${tk.muted}`}>
                  Moyenne consolidée des relevés reçus
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium ${tk.muted}`}>Taux de réussite</span>
                  <GraduationCap className="w-4 h-4 text-indigo-500" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className={`text-2xl font-bold tabular-nums ${tk.heading}`}>
                    {stats.passRate !== null ? `${stats.passRate}%` : '—'}
                  </span>
                  <span className={`text-xs ${tk.muted}`}>
                    (moy. ≥ {stats.scale / 2}/{stats.scale})
                  </span>
                </div>
                <div className={`mt-2 text-[11px] ${tk.muted}`}>
                  {structure.filter((i) => i.kind === 'class').length} classes ·{' '}
                  {structure.filter((i) => i.kind === 'level').length} niveaux
                </div>
              </div>
            </div>

            {/* 2. Graphiques Recharts par niveau */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={`p-4 sm:p-5 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Avancement des remises par niveau</h2>
                    <p className={`text-xs ${tk.muted}`}>Relevés validés, en attente et en révision</p>
                  </div>
                </div>
                {levelChartData.length === 0 ? (
                  <div className={`h-56 flex items-center justify-center text-xs ${tk.muted}`}>
                    Ajoutez des niveaux dans « Structure & Matières » pour visualiser les statistiques.
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={levelChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={isBlack ? '#1e293b' : '#e2e8f0'} vertical={false} />
                        <XAxis
                          dataKey="niveau"
                          tick={{ fill: isBlack ? '#94a3b8' : '#64748b', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: isBlack ? '#94a3b8' : '#64748b', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: isBlack ? '#0f172a' : '#ffffff',
                            borderColor: isBlack ? '#334155' : '#e2e8f0',
                            borderRadius: 8,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="Valides" name="Validés" fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="EnAttente" name="En attente" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Correction" name="À corriger" fill="#ef4444" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className={`p-4 sm:p-5 rounded-xl border ${tk.card}`}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Moyenne générale par niveau</h2>
                    <p className={`text-xs ${tk.muted}`}>Comparaison académique sur /{stats.scale}</p>
                  </div>
                </div>
                {levelChartData.length === 0 ? (
                  <div className={`h-56 flex items-center justify-center text-xs ${tk.muted}`}>
                    Les moyennes par niveau apparaîtront dès réception des relevés professeurs.
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={levelChartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={isBlack ? '#1e293b' : '#e2e8f0'} vertical={false} />
                        <XAxis
                          dataKey="niveau"
                          tick={{ fill: isBlack ? '#94a3b8' : '#64748b', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          domain={[0, stats.scale]}
                          tick={{ fill: isBlack ? '#94a3b8' : '#64748b', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: isBlack ? '#0f172a' : '#ffffff',
                            borderColor: isBlack ? '#334155' : '#e2e8f0',
                            borderRadius: 8,
                            fontSize: 12,
                          }}
                        />
                        <Bar dataKey="Moyenne" name={`Moyenne /${stats.scale}`} fill="#0051c3" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Suivi par classe + Dernières réceptions */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Suivi des classes */}
              <div className={`lg:col-span-7 rounded-xl border overflow-hidden flex flex-col ${tk.card}`}>
                <div className={`px-4 py-3.5 border-b flex items-center justify-between ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Avancement par classe</h2>
                    <p className={`text-xs ${tk.muted}`}>Relevés reçus par rapport aux professeurs affectés</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('submissions')}
                    className="text-xs font-semibold text-[#0051c3] dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Voir réceptions</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {classProgressRows.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <p className={`text-xs ${tk.muted}`}>Aucune classe configurée pour le moment.</p>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('schools')}
                      className={`h-8 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Configurer Niveaux & Classes</span>
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className={`text-[10px] sm:text-[11px] font-semibold uppercase tracking-wide ${tk.tableHead}`}>
                          <th className="py-2 sm:py-2.5 px-2.5 sm:px-4 whitespace-nowrap">Classe</th>
                          <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 whitespace-nowrap">Niveau</th>
                          <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-right whitespace-nowrap">Reçus</th>
                          <th className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-right whitespace-nowrap">Validés</th>
                          <th className="py-2 sm:py-2.5 px-2.5 sm:px-4 min-w-[82px] sm:w-36 whitespace-nowrap">Complétion</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y text-[11px] sm:text-xs ${tk.divide}`}>
                        {classProgressRows.slice(0, 12).map((row) => (
                          <tr key={row.id} className={tk.tableRowHover}>
                            <td className={`py-2 sm:py-2.5 px-2.5 sm:px-4 font-semibold ${tk.heading}`}>{row.className}</td>
                            <td className={`py-2 sm:py-2.5 px-1.5 sm:px-3 ${tk.muted}`}>{row.levelName}</td>
                            <td className={`py-2 sm:py-2.5 px-1.5 sm:px-3 text-right tabular-nums font-medium whitespace-nowrap ${tk.text}`}>
                              {row.received}
                              {row.expected > 0 ? ` / ${row.expected}` : ''}
                            </td>
                            <td className="py-2 sm:py-2.5 px-1.5 sm:px-3 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">
                              {row.validated}
                            </td>
                            <td className="py-2 sm:py-2.5 px-2.5 sm:px-4">
                              <div className="flex items-center gap-1.5 sm:gap-2">
                                <div className={`flex-1 min-w-[26px] h-1.5 rounded-full overflow-hidden ${isBlack ? 'bg-slate-800' : 'bg-slate-100'}`}>
                                  <div
                                    className={`h-full rounded-full ${
                                      row.pct >= 100
                                        ? 'bg-emerald-500'
                                        : row.pct >= 50
                                        ? 'bg-[#0051c3]'
                                        : 'bg-amber-500'
                                    }`}
                                    style={{ width: `${row.pct}%` }}
                                  />
                                </div>
                                <span className={`text-[10.5px] sm:text-[11px] font-semibold tabular-nums shrink-0 text-right ${tk.muted}`}>
                                  {row.pct}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Dernières réceptions */}
              <div className={`lg:col-span-5 rounded-xl border overflow-hidden flex flex-col ${tk.card}`}>
                <div className={`px-4 py-3.5 border-b flex items-center justify-between ${tk.border}`}>
                  <div>
                    <h2 className={`text-sm font-bold ${tk.heading}`}>Derniers relevés reçus</h2>
                    <p className={`text-xs ${tk.muted}`}>Activité récente des professeurs</p>
                  </div>
                  <Clock className={`w-4 h-4 ${tk.subtle}`} />
                </div>

                {recentSubs.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <p className={`text-xs ${tk.muted}`}>
                      Aucun relevé reçu pour l’instant. Partagez les liens de dépôt à vos professeurs.
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('teachers')}
                      className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Gérer les professeurs</span>
                    </button>
                  </div>
                ) : (
                  <div className={`divide-y ${tk.divide}`}>
                    {recentSubs.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onNavigateTab('submissions')}
                        className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${tk.tableRowHover}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-bold truncate ${tk.heading}`}>
                              {sub.className} · {sub.subjectName}
                            </span>
                          </div>
                          <div className={`text-[11px] truncate mt-0.5 ${tk.muted}`}>
                            {sub.teacherName} · {sub.termLabel} · {formatDateTimeFr(sub.createdAt)}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold ${
                            sub.status === 'validated'
                              ? isBlack
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-emerald-50 text-emerald-700'
                              : sub.status === 'needs_revision'
                              ? isBlack
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-rose-50 text-rose-700'
                              : isBlack
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {sub.status === 'validated' ? (
                            <span className="inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Validé
                            </span>
                          ) : sub.status === 'needs_revision' ? (
                            'À corriger'
                          ) : (
                            'En attente'
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
