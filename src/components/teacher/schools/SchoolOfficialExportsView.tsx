import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Download,
  CheckCircle2,
  AlertCircle,
  Landmark,
} from 'lucide-react';
import { SchoolWorkspaceShell } from './SchoolWorkspaceShell';
import type {
  SchoolWorkspaceResponse,
  GradeSubmissionItem,
  StructuredStudentRecord,
} from '../../../services/noteflowSchoolsApi';
import {
  exportGradebookToPdf,
  exportGradebookToWord,
  exportOfficialCsvFile,
  exportOfficialConsolidatedWorkbook,
  type GradebookExportDataset,
} from '../../../utils/gradebookExportUtils';

function normalizeKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumericScore(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val)
    .replace(/\/\d+.*$/, '')
    .replace(',', '.')
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function extractStudentsFromSubmission(sub: GradeSubmissionItem): StructuredStudentRecord[] {
  const sd = sub.structuredData || {};
  if (Array.isArray(sd.students) && sd.students.length > 0) {
    return sd.students
      .filter((s) => s && String(s.name || '').trim())
      .map((s) => ({
        name: String(s.name).trim(),
        matricule: String(s.matricule || '').trim(),
        average: parseNumericScore(s.average),
        rank: s.rank,
        mention: s.mention,
      }));
  }
  if (Array.isArray(sd.headers) && Array.isArray(sd.rows) && sd.rows.length > 0) {
    const normHeaders = sd.headers.map((h) => normalizeKey(h));
    const nameIdx =
      sd.nameColumnIndex !== undefined
        ? sd.nameColumnIndex
        : Math.max(0, normHeaders.findIndex((h) => h.includes('nom') || h.includes('eleve')));
    const matIdx = normHeaders.findIndex((h) => h.includes('matricule'));
    const avgIdx = normHeaders.findIndex((h) => h.includes('moyenne') || h.includes('moy'));
    return sd.rows
      .map((r) => ({
        name: String(r[nameIdx] || '').trim(),
        matricule: matIdx >= 0 ? String(r[matIdx] || '').trim() : '',
        average: avgIdx >= 0 ? parseNumericScore(r[avgIdx]) : null,
      }))
      .filter((s) => s.name.length > 0);
  }
  return [];
}

function computeOfficialMention(avg: number | null, scale: number): string {
  if (avg === null) return '—';
  const ratio = avg / (scale || 20);
  if (ratio >= 0.8) return 'Très Bien';
  if (ratio >= 0.7) return 'Bien';
  if (ratio >= 0.6) return 'Assez Bien';
  if (ratio >= 0.5) return 'Passable';
  if (ratio >= 0.4) return 'Insuffisant';
  return 'Faible';
}

const InnerSchoolOfficialExports: React.FC<{
  workspace: SchoolWorkspaceResponse;
}> = ({ workspace }) => {
  const { school, submissions, structure } = workspace;

  const years = useMemo(
    () => Array.from(new Set([school.activeAcademicYear, ...submissions.map((s) => s.academicYear)])).filter(Boolean),
    [school.activeAcademicYear, submissions]
  );
  const classes = useMemo(
    () =>
      Array.from(
        new Set([
          ...structure.filter((s) => s.kind === 'class').map((s) => s.name),
          ...submissions.map((s) => s.className),
        ])
      ).filter(Boolean),
    [structure, submissions]
  );
  const terms = useMemo(
    () =>
      Array.from(
        new Set([
          ...structure.filter((s) => s.kind === 'term').map((s) => s.name),
          ...submissions.map((s) => s.termLabel),
        ])
      ).filter(Boolean),
    [structure, submissions]
  );

  const [selectedYear, setSelectedYear] = useState(years[0] || school.activeAcademicYear);
  const [selectedClass, setSelectedClass] = useState(classes[0] || '');
  const [selectedTerm, setSelectedTerm] = useState(terms[0] || 'Trimestre 1');
  const [validatedOnly, setValidatedOnly] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);

  // Deduplicate to latest version per subject for the selected class/term/year
  const selectedSubjectSubmissions = useMemo(() => {
    const eligible = submissions.filter(
      (s) =>
        s.academicYear === selectedYear &&
        s.className === selectedClass &&
        s.termLabel === selectedTerm &&
        (validatedOnly ? s.status === 'validated' : s.status !== 'needs_revision')
    );
    const latestBySubject = new Map<string, GradeSubmissionItem>();
    for (const sub of eligible) {
      const key = normalizeKey(sub.subjectName);
      const prev = latestBySubject.get(key);
      if (!prev || sub.version > prev.version || (sub.version === prev.version && sub.createdAt > prev.createdAt)) {
        latestBySubject.set(key, sub);
      }
    }
    return Array.from(latestBySubject.values()).sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  }, [submissions, selectedYear, selectedClass, selectedTerm, validatedOnly]);

  const expectedSubjects = useMemo(
    () => structure.filter((s) => s.kind === 'subject'),
    [structure]
  );

  const missingSubjects = useMemo(() => {
    const present = new Set(selectedSubjectSubmissions.map((s) => normalizeKey(s.subjectName)));
    return expectedSubjects.filter((es) => !present.has(normalizeKey(es.name)));
  }, [expectedSubjects, selectedSubjectSubmissions]);

  // Consolidated student matrix
  const consolidated = useMemo(() => {
    const studentMap = new Map<
      string,
      {
        name: string;
        matricule: string;
        scoresBySubject: Record<string, number | null>;
      }
    >();

    for (const sub of selectedSubjectSubmissions) {
      const students = extractStudentsFromSubmission(sub);
      for (const st of students) {
        const key = st.matricule ? `m:${normalizeKey(st.matricule)}` : `n:${normalizeKey(st.name)}`;
        let entry = studentMap.get(key);
        if (!entry) {
          // Also match by name if previously created without matricule
          const byName = Array.from(studentMap.values()).find((v) => normalizeKey(v.name) === normalizeKey(st.name));
          if (byName) {
            entry = byName;
            if (!entry.matricule && st.matricule) entry.matricule = st.matricule;
          } else {
            entry = { name: st.name, matricule: st.matricule || '', scoresBySubject: {} };
            studentMap.set(key, entry);
          }
        }
        entry.scoresBySubject[sub.subjectName] = st.average;
      }
    }

    const scale = school.gradingScale || 20;
    const rows = Array.from(studentMap.values()).map((st) => {
      let weightedSum = 0;
      let coeffSum = 0;
      for (const sub of selectedSubjectSubmissions) {
        const score = st.scoresBySubject[sub.subjectName];
        if (score !== null && score !== undefined && Number.isFinite(score)) {
          const coeff = Number(sub.subjectCoefficient || 1) || 1;
          weightedSum += score * coeff;
          coeffSum += coeff;
        }
      }
      const generalAverage = coeffSum > 0 ? weightedSum / coeffSum : null;
      return {
        ...st,
        generalAverage,
        mention: computeOfficialMention(generalAverage, scale),
        rank: '—',
      };
    });

    rows.sort((a, b) => {
      if (a.generalAverage === null && b.generalAverage === null) return a.name.localeCompare(b.name);
      if (a.generalAverage === null) return 1;
      if (b.generalAverage === null) return -1;
      return b.generalAverage - a.generalAverage;
    });

    let currentRank = 0;
    let lastAvg: number | null = null;
    rows.forEach((r, idx) => {
      if (r.generalAverage === null) {
        r.rank = '—';
        return;
      }
      if (lastAvg === null || Math.abs(r.generalAverage - lastAvg) > 0.0001) {
        currentRank = idx + 1;
        lastAvg = r.generalAverage;
      }
      r.rank = currentRank === 1 ? '1er' : `${currentRank}e`;
    });

    const validAvgs = rows.map((r) => r.generalAverage).filter((v): v is number => v !== null);
    const classGeneralAvg = validAvgs.length > 0 ? validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length : null;
    const passCount = validAvgs.filter((v) => v >= scale / 2).length;
    const passRate = validAvgs.length > 0 ? (passCount / validAvgs.length) * 100 : null;

    return { rows, classGeneralAvg, passRate, scale };
  }, [selectedSubjectSubmissions, school.gradingScale]);

  const buildSummaryDataset = (): GradebookExportDataset => {
    const subjectHeaders = selectedSubjectSubmissions.map(
      (s) => `${s.subjectName}${s.subjectCoefficient ? ` (c.${s.subjectCoefficient})` : ''}`
    );
    const headers = ['Rang', 'Matricule', 'Nom & Prénoms', ...subjectHeaders, `Moy. Gén. /${consolidated.scale}`, 'Mention'];
    const rows = consolidated.rows.map((r) => [
      r.rank,
      r.matricule || '—',
      r.name,
      ...selectedSubjectSubmissions.map((s) => {
        const sc = r.scoresBySubject[s.subjectName];
        return sc !== null && sc !== undefined ? sc.toFixed(2) : '—';
      }),
      r.generalAverage !== null ? r.generalAverage.toFixed(2) : '—',
      r.mention,
    ]);

    const footerRow = [
      '',
      '',
      'MOYENNE DE LA CLASSE',
      ...selectedSubjectSubmissions.map((s) => {
        const vals = consolidated.rows
          .map((r) => r.scoresBySubject[s.subjectName])
          .filter((v): v is number => v !== null && v !== undefined);
        return vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : '—';
      }),
      consolidated.classGeneralAvg !== null ? consolidated.classGeneralAvg.toFixed(2) : '—',
      consolidated.passRate !== null ? `Réussite ${consolidated.passRate.toFixed(1)}%` : '',
    ];

    return {
      fileBaseName: `Export_Etat_${school.shortName || school.schoolCode}_${selectedClass}_${selectedTerm}_${selectedYear}`,
      title: `RELEVÉ OFFICIEL CONSOLIDÉ — ${selectedClass || 'CLASSE'}`,
      subtitle: `${selectedTerm} • Année scolaire ${selectedYear}${school.ministryCode ? ` • Code État : ${school.ministryCode}` : ''}`,
      schoolName: [school.name, school.city, school.country].filter(Boolean).join(' — '),
      metaBadges: [
        `${consolidated.rows.length} élève(s)`,
        `${selectedSubjectSubmissions.length} matière(s) consolidée(s)`,
        `Barème /${consolidated.scale}`,
        consolidated.classGeneralAvg !== null
          ? `Moyenne classe : ${consolidated.classGeneralAvg.toFixed(2)}/${consolidated.scale}`
          : '',
      ].filter(Boolean),
      headers,
      rows,
      footerRow,
      summaryNote: `Document officiel généré par ${school.name} (Code ${school.schoolCode}) pour transmission à l'administration / État.`,
      nameColumnIndex: 2,
    };
  };

  const handleExport = async (format: 'xlsx' | 'pdf' | 'docx' | 'csv') => {
    if (consolidated.rows.length === 0) return;
    setExporting(format);
    try {
      const summaryDataset = buildSummaryDataset();
      if (format === 'pdf') {
        await exportGradebookToPdf(summaryDataset);
      } else if (format === 'docx') {
        await exportGradebookToWord(summaryDataset);
      } else if (format === 'csv') {
        exportOfficialCsvFile(summaryDataset);
      } else {
        const subjectSheets = selectedSubjectSubmissions.map((sub) => {
          const sd = sub.structuredData || {};
          const students = extractStudentsFromSubmission(sub);
          const ds: GradebookExportDataset =
            Array.isArray(sd.headers) && sd.headers.length > 0 && Array.isArray(sd.rows) && sd.rows.length > 0
              ? {
                  fileBaseName: sub.subjectName,
                  title: `${sub.subjectName} — ${sub.className} (v${sub.version})`,
                  subtitle: `${sub.termLabel} • ${sub.academicYear} • Prof. ${sub.teacherName}`,
                  schoolName: school.name,
                  headers: sd.headers,
                  rows: sd.rows,
                  footerRow: sd.footerRow,
                  nameColumnIndex: sd.nameColumnIndex ?? 1,
                }
              : {
                  fileBaseName: sub.subjectName,
                  title: `${sub.subjectName} — ${sub.className} (v${sub.version})`,
                  subtitle: `${sub.termLabel} • ${sub.academicYear} • Prof. ${sub.teacherName}`,
                  schoolName: school.name,
                  headers: ['Rang', 'Matricule', 'Nom & Prénoms', `Moyenne /${sub.gradingScale}`, 'Mention'],
                  rows: students.map((st, idx) => [
                    st.rank || `${idx + 1}`,
                    st.matricule || '—',
                    st.name,
                    st.average !== null ? st.average.toFixed(2) : '—',
                    st.mention || '—',
                  ]),
                  nameColumnIndex: 2,
                };
          return { sheetName: sub.subjectName, dataset: ds };
        });

        exportOfficialConsolidatedWorkbook({
          fileBaseName: summaryDataset.fileBaseName,
          summarySheetName: 'Synthese_Officielle',
          summaryDataset,
          subjectSheets,
        });
      }
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Selector & Export Controls */}
      <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Année scolaire
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Classe à consolider
            </label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
            >
              {classes.length === 0 ? (
                <option value="">Aucune classe</option>
              ) : (
                classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Période / Trimestre
            </label>
            <select
              value={selectedTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0c141b]"
            >
              {terms.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={validatedOnly}
              onChange={(e) => setValidatedOnly(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Inclure uniquement les relevés validés (recommandé avant transmission à l&apos;État)
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || Boolean(exporting)}
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exporting === 'xlsx' ? 'Génération...' : 'Excel Multi-Onglets (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || Boolean(exporting)}
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#00313d] hover:bg-[#004455] text-white disabled:opacity-40"
            >
              <FileText className="w-4 h-4" />
              {exporting === 'pdf' ? 'Génération...' : 'PDF Officiel'}
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || Boolean(exporting)}
              onClick={() => handleExport('docx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5 text-sky-600" /> Word (.docx)
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || Boolean(exporting)}
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c141b] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" /> CSV État
            </button>
          </div>
        </div>
      </div>

      {/* Completion Alert */}
      {missingSubjects.length > 0 && selectedClass && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Matières non encore consolidées pour {selectedClass} ({selectedTerm}) :</strong>{' '}
            {missingSubjects.map((m) => m.name).join(', ')}. Validez leurs relevés dans « Réceptions » pour une
            moyenne générale complète.
          </div>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Matières incluses</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {selectedSubjectSubmissions.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Élèves consolidés</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {consolidated.rows.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Moyenne générale classe</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
            {consolidated.classGeneralAvg !== null
              ? `${consolidated.classGeneralAvg.toFixed(2)} / ${consolidated.scale}`
              : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Taux de réussite</div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {consolidated.passRate !== null ? `${consolidated.passRate.toFixed(1)} %` : '—'}
          </div>
        </div>
      </div>

      {/* Consolidated Table */}
      <div className="bg-white dark:bg-[#101a22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {consolidated.rows.length === 0 ? (
          <div className="p-10 text-center">
            <Landmark className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
              Aucune donnée consolidable pour cette sélection
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Sélectionnez une classe ayant au moins un relevé {validatedOnly ? 'validé' : 'reçu'}, ou décochez le
              filtre « uniquement les relevés validés » pour prévisualiser les soumissions en attente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0c141b] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-3">Rang</th>
                  <th className="py-3 px-3">Matricule</th>
                  <th className="py-3 px-3">Élève</th>
                  {selectedSubjectSubmissions.map((s) => (
                    <th key={s.id} className="py-3 px-3 text-center whitespace-nowrap">
                      <div>{s.subjectName}</div>
                      <div className="text-[10px] font-normal text-slate-400">
                        Coeff {s.subjectCoefficient || 1}
                      </div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-center bg-teal-50/70 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200">
                    Moy. Gén. /{consolidated.scale}
                  </th>
                  <th className="py-3 px-3">Mention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                {consolidated.rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-300">{r.rank}</td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{r.matricule || '—'}</td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {r.name}
                    </td>
                    {selectedSubjectSubmissions.map((s) => {
                      const val = r.scoresBySubject[s.subjectName];
                      return (
                        <td key={s.id} className="py-2.5 px-3 text-center text-slate-700 dark:text-slate-300">
                          {val !== null && val !== undefined ? val.toFixed(2) : '—'}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-center font-bold bg-teal-50/40 dark:bg-teal-950/20 text-teal-900 dark:text-teal-200">
                      {r.generalAverage !== null ? r.generalAverage.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {r.mention}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSubjectSubmissions.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            Le classeur Excel Multi-Onglets inclut automatiquement la synthèse générale pondérée ainsi qu&apos;un onglet
            détaillé pour chacune des {selectedSubjectSubmissions.length} matière(s) consolidée(s).
          </span>
        </div>
      )}
    </div>
  );
};

export const SchoolOfficialExportsView: React.FC = () => {
  return (
    <SchoolWorkspaceShell
      title="Exports Officiels État"
      subtitle="Consolidez automatiquement les matières validées par classe et exportez vos bordereaux officiels (Excel, PDF, Word, CSV)."
    >
      {({ workspace }) => <InnerSchoolOfficialExports workspace={workspace} />}
    </SchoolWorkspaceShell>
  );
};
