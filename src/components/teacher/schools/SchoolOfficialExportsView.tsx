/**
 * StudyCloud — NoteFlow Établissements : Onglet « Exports État »
 * Consolidation officielle par classe & période des relevés reçus des professeurs :
 * - Barre latérale gauche : sélection de la Classe, de la Période, option Validés uniquement + matières manquantes
 * - 4 indicateurs officiels bordurés (Effectif, Moyenne classe, Taux réussite, Matières consolidées)
 * - Matrice consolidée officielle à lignes de cellules nettes (Rang, Matricule, Élève, Matières, Moy. Gén., Mention)
 * - Exports officiels en 1 clic : Excel Multi-Onglets (.xlsx), PDF Officiel, Word (.docx), CSV État
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Loader2,
  Table2,
} from 'lucide-react';
import {
  exportGradebookToPdf,
  exportGradebookToWord,
  exportOfficialConsolidatedWorkbook,
  exportOfficialCsvFile,
  type GradebookExportDataset,
} from '../../../utils/gradebookExportUtils';
import type { GradeSubmissionItem } from '../../../services/noteflowSchoolsApi';
import { SchoolWorkspaceShell, type SchoolShellRenderProps } from './SchoolWorkspaceShell';
import { getNfTokens } from './noteflowSchoolTheme';

function computeMention(avg: number | null, scale: number): string {
  if (avg === null || !Number.isFinite(avg)) return '—';
  const ratio = (avg / (scale || 20)) * 20;
  if (ratio >= 16) return 'Très Bien';
  if (ratio >= 14) return 'Bien';
  if (ratio >= 12) return 'Assez Bien';
  if (ratio >= 10) return 'Passable';
  return 'Insuffisant';
}

function normalizeStudentKey(name: string, matricule?: string): string {
  if (matricule && matricule.trim()) return `m:${matricule.trim().toUpperCase()}`;
  return `n:${name.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

export const SchoolOfficialExportsView: React.FC = () => {
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [selectedTerm, setSelectedTerm] = useState<string>('');
  const [validatedOnly, setValidatedOnly] = useState<boolean>(true);
  const [exporting, setExporting] = useState<string | null>(null);

  return (
    <SchoolWorkspaceShell
      sectionTitle="Exports Officiels État"
      sectionSubtitle="Consolidez automatiquement les moyennes de chaque classe et générez vos fichiers officiels Excel, PDF, Word et CSV."
      allowDirectoryView={false}
      renderSidebar={({ workspace, isBlack, closeMobileSidebar }) => {
        const tk = getNfTokens(isBlack);
        const classesList = Array.from(
          new Set([
            ...workspace.structure.filter((i) => i.kind === 'class').map((i) => i.name),
            ...workspace.submissions.map((s) => s.className),
          ])
        ).filter(Boolean);

        const termsList = Array.from(
          new Set([
            ...workspace.structure.filter((i) => i.kind === 'term').map((i) => i.name),
            ...workspace.submissions.map((s) => s.termLabel),
          ])
        ).filter(Boolean);

        const effectiveClass = selectedClass || classesList[0] || '';
        const effectiveTerm = selectedTerm || termsList[0] || '';

        return (
          <div className="p-2.5 space-y-4">
            <div className="space-y-1.5">
              <div className={`px-1.5 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                Période officielle
              </div>
              <select
                value={effectiveTerm}
                onChange={(e) => setSelectedTerm(e.target.value)}
                className={`w-full h-8 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
              >
                {termsList.length === 0 ? (
                  <option value="">Aucune période</option>
                ) : (
                  termsList.map((tm) => (
                    <option key={tm} value={tm}>
                      {tm}
                    </option>
                  ))
                )}
              </select>

              <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-bold cursor-pointer ${tk.cardMuted}`}>
                <input
                  type="checkbox"
                  checked={validatedOnly}
                  onChange={(e) => setValidatedOnly(e.target.checked)}
                  className="accent-[#0051c3]"
                />
                <span>Validés uniquement</span>
              </label>
            </div>

            <div className={`pt-3 border-t space-y-1 ${tk.border}`}>
              <div className={`px-1.5 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                Classes à consolider ({classesList.length})
              </div>
              {classesList.length === 0 ? (
                <p className={`px-2 text-xs ${tk.muted}`}>Aucune classe disponible.</p>
              ) : (
                classesList.map((cls) => {
                  const active = effectiveClass === cls;
                  const valCount = workspace.submissions.filter(
                    (s) => s.className === cls && (!effectiveTerm || s.termLabel === effectiveTerm) && s.status === 'validated'
                  ).length;
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => {
                        setSelectedClass(cls);
                        closeMobileSidebar();
                      }}
                      className={`w-full h-8 px-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                        active
                          ? isBlack
                            ? 'bg-[#172554]/55 border-[#3b82f6] text-white font-bold'
                            : 'bg-[#eff6ff] border-[#0051c3] text-[#0051c3] font-bold'
                          : isBlack
                          ? 'bg-[#0e1118] border-[#262d3b] hover:border-[#475569] text-slate-200 font-medium'
                          : 'bg-white border-slate-300 hover:border-slate-500 text-slate-800 font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <GraduationCap className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className="truncate">{cls}</span>
                      </span>
                      <span className="text-[10.5px] font-bold tabular-nums">{valCount}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      }}
    >
      {(shell) => (
        <SchoolOfficialExportsBody
          shell={shell}
          selectedClass={selectedClass}
          selectedTerm={selectedTerm}
          validatedOnly={validatedOnly}
          exporting={exporting}
          setExporting={setExporting}
        />
      )}
    </SchoolWorkspaceShell>
  );
};

interface ExportsBodyProps {
  shell: SchoolShellRenderProps;
  selectedClass: string;
  selectedTerm: string;
  validatedOnly: boolean;
  exporting: string | null;
  setExporting: React.Dispatch<React.SetStateAction<string | null>>;
}

const SchoolOfficialExportsBody: React.FC<ExportsBodyProps> = ({
  shell,
  selectedClass,
  selectedTerm,
  validatedOnly,
  exporting,
  setExporting,
}) => {
  const { workspace, isBlack } = shell;
  const tk = getNfTokens(isBlack);
  const school = workspace.school;
  const scale = school.gradingScale || 20;

  const classesList = useMemo(
    () =>
      Array.from(
        new Set([
          ...workspace.structure.filter((i) => i.kind === 'class').map((i) => i.name),
          ...workspace.submissions.map((s) => s.className),
        ])
      ).filter(Boolean),
    [workspace.structure, workspace.submissions]
  );

  const termsList = useMemo(
    () =>
      Array.from(
        new Set([
          ...workspace.structure.filter((i) => i.kind === 'term').map((i) => i.name),
          ...workspace.submissions.map((s) => s.termLabel),
        ])
      ).filter(Boolean),
    [workspace.structure, workspace.submissions]
  );

  const activeClass = selectedClass || classesList[0] || '';
  const activeTerm = selectedTerm || termsList[0] || '';

  // Garder la version la plus récente par matière pour la classe & période actives
  const latestSubjectSubs = useMemo(() => {
    const map = new Map<string, GradeSubmissionItem>();
    for (const s of workspace.submissions) {
      if (activeClass && s.className !== activeClass) continue;
      if (activeTerm && s.termLabel !== activeTerm) continue;
      if (validatedOnly && s.status !== 'validated') continue;
      const key = s.subjectName.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing || s.version > existing.version || (s.version === existing.version && s.createdAt > existing.createdAt)) {
        map.set(key, s);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  }, [workspace.submissions, activeClass, activeTerm, validatedOnly]);

  // Matières attendues vs manquantes
  const missingSubjects = useMemo(() => {
    const expected = Array.from(new Set(workspace.structure.filter((i) => i.kind === 'subject').map((i) => i.name)));
    const presentSet = new Set(latestSubjectSubs.map((s) => s.subjectName.trim().toLowerCase()));
    return expected.filter((name) => !presentSet.has(name.trim().toLowerCase()));
  }, [workspace.structure, latestSubjectSubs]);

  // Matrice consolidée élèves × matières
  const consolidated = useMemo(() => {
    const studentMap = new Map<
      string,
      {
        name: string;
        matricule: string;
        scores: Record<string, number | null>;
      }
    >();

    for (const sub of latestSubjectSubs) {
      const students = sub.structuredData?.students || [];
      for (const st of students) {
        if (!st.name?.trim()) continue;
        const key = normalizeStudentKey(st.name, st.matricule);
        let row = studentMap.get(key);
        if (!row) {
          row = { name: st.name.trim(), matricule: (st.matricule || '').trim(), scores: {} };
          studentMap.set(key, row);
        }
        if (!row.matricule && st.matricule) row.matricule = st.matricule.trim();
        row.scores[sub.subjectName] = st.average !== null && st.average !== undefined ? Number(st.average) : null;
      }
    }

    const rows = Array.from(studentMap.values()).map((r) => {
      let weightedSum = 0;
      let coeffSum = 0;
      for (const sub of latestSubjectSubs) {
        const val = r.scores[sub.subjectName];
        if (val !== null && val !== undefined && Number.isFinite(val)) {
          const coef = Number(sub.subjectCoefficient ?? 1) || 1;
          weightedSum += val * coef;
          coeffSum += coef;
        }
      }
      const generalAverage = coeffSum > 0 ? weightedSum / coeffSum : null;
      return { ...r, generalAverage };
    });

    rows.sort((a, b) => {
      if (a.generalAverage === null && b.generalAverage === null) return a.name.localeCompare(b.name);
      if (a.generalAverage === null) return 1;
      if (b.generalAverage === null) return -1;
      return b.generalAverage - a.generalAverage;
    });

    const ranked = rows.map((r, idx) => ({
      ...r,
      rank: r.generalAverage !== null ? `${idx + 1}${idx === 0 ? 'er' : 'e'}` : '—',
      mention: computeMention(r.generalAverage, scale),
    }));

    const validAvgs = ranked.map((r) => r.generalAverage).filter((v): v is number => v !== null);
    const classAvg = validAvgs.length > 0 ? validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length : null;
    const passCount = validAvgs.filter((v) => v >= scale / 2).length;
    const passRate = validAvgs.length > 0 ? (passCount / validAvgs.length) * 100 : null;

    return { rows: ranked, classAvg, passRate };
  }, [latestSubjectSubs, scale]);

  const buildSummaryDataset = (): GradebookExportDataset => {
    const subjectHeaders = latestSubjectSubs.map(
      (s) => `${s.subjectName} (C${s.subjectCoefficient ?? 1})`
    );
    const headers = ['Rang', 'Matricule', 'Nom & Prénoms', ...subjectHeaders, `Moy. Gén. /${scale}`, 'Mention'];
    const rows = consolidated.rows.map((r) => [
      r.rank,
      r.matricule || '—',
      r.name,
      ...latestSubjectSubs.map((s) => {
        const v = r.scores[s.subjectName];
        return v !== null && v !== undefined ? v.toFixed(2) : '—';
      }),
      r.generalAverage !== null ? r.generalAverage.toFixed(2) : '—',
      r.mention,
    ]);

    return {
      title: `RELEVÉ CONSOLIDÉ OFFICIEL — ${activeClass || 'Classe'}`,
      subtitle: `${activeTerm || 'Période'} · Année scolaire ${school.activeAcademicYear}`,
      schoolName: school.name,
      metaBadges: [
        `Code : ${school.schoolCode}`,
        school.ministryCode ? `DREN/Code État : ${school.ministryCode}` : '',
        `Effectif : ${consolidated.rows.length}`,
        consolidated.classAvg !== null ? `Moy. Classe : ${consolidated.classAvg.toFixed(2)}/${scale}` : '',
      ].filter(Boolean),
      headers,
      rows,
      nameColumnIndex: 2,
      fileBaseName: `${school.shortName || school.schoolCode}_${activeClass}_${activeTerm}_Etat`,
    };
  };

  const handleExport = async (fmt: 'xlsx' | 'pdf' | 'docx' | 'csv') => {
    if (consolidated.rows.length === 0) return;
    setExporting(fmt);
    try {
      const summaryDataset = buildSummaryDataset();
      if (fmt === 'xlsx') {
        exportOfficialConsolidatedWorkbook({
          fileBaseName: summaryDataset.fileBaseName,
          summarySheetName: 'Synthese_Etat',
          summaryDataset,
          subjectSheets: latestSubjectSubs.map((sub) => ({
            sheetName: sub.subjectName,
            dataset: {
              title: `${sub.subjectName} — ${sub.className}`,
              subtitle: `${sub.termLabel} · Professeur : ${sub.teacherName}`,
              schoolName: school.name,
              headers: sub.structuredData?.headers?.length
                ? sub.structuredData.headers
                : ['Matricule', 'Nom & Prénoms', `Moyenne /${sub.gradingScale}`],
              rows: sub.structuredData?.rows?.length
                ? sub.structuredData.rows
                : (sub.structuredData?.students || []).map((st) => [
                    st.matricule || '—',
                    st.name,
                    st.average !== null && st.average !== undefined ? st.average.toFixed(2) : '—',
                  ]),
              nameColumnIndex: 1,
              fileBaseName: `${sub.className}_${sub.subjectName}`,
            },
          })),
        });
      } else if (fmt === 'pdf') {
        await exportGradebookToPdf(summaryDataset);
      } else if (fmt === 'docx') {
        await exportGradebookToWord(summaryDataset);
      } else if (fmt === 'csv') {
        exportOfficialCsvFile(summaryDataset);
      }
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Sous-en-tête + Barre d'export officielle */}
      <div className={`shrink-0 border-b px-3 sm:px-7 py-3 ${tk.subheader}`}>
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-extrabold tracking-tight truncate ${tk.heading}`}>
              Consolidation officielle — {activeClass || 'Sélectionnez une classe'}{' '}
              {activeTerm ? `· ${activeTerm}` : ''}
            </h2>
            <p className={`text-xs mt-0.5 ${tk.muted}`}>
              Moyenne générale pondérée automatiquement calculée à partir des relevés{' '}
              {validatedOnly ? 'validés par la Direction' : 'reçus'}.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || exporting !== null}
              onClick={() => handleExport('xlsx')}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnPrimary}`}
            >
              {exporting === 'xlsx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              <span>Excel Multi-Onglets</span>
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || exporting !== null}
              onClick={() => handleExport('pdf')}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnSecondary}`}
            >
              {exporting === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>PDF Officiel</span>
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || exporting !== null}
              onClick={() => handleExport('docx')}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnSecondary}`}
            >
              {exporting === 'docx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span>Word</span>
            </button>
            <button
              type="button"
              disabled={consolidated.rows.length === 0 || exporting !== null}
              onClick={() => handleExport('csv')}
              className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap ${tk.btnSecondary}`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>CSV État</span>
            </button>
          </div>
        </div>
      </div>

      {/* Corps */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-5 pb-20 md:pb-8">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* 4 Tuiles KPI avec lignes franches */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Effectif consolidé', value: `${consolidated.rows.length}`, sub: 'élève(s) classé(s)' },
              {
                label: 'Moyenne générale classe',
                value: consolidated.classAvg !== null ? `${consolidated.classAvg.toFixed(2)} / ${scale}` : '—',
                sub: 'pondérée par coeff.',
              },
              {
                label: 'Taux de réussite',
                value: consolidated.passRate !== null ? `${consolidated.passRate.toFixed(1)} %` : '—',
                sub: `seuil >= ${scale / 2}/${scale}`,
              },
              {
                label: 'Matières consolidées',
                value: `${latestSubjectSubs.length}`,
                sub: validatedOnly ? 'validées uniquement' : 'toutes réceptions',
              },
            ].map((kpi) => (
              <div key={kpi.label} className={`rounded-xl border p-4 ${tk.card}`}>
                <div className={`text-[10.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>{kpi.label}</div>
                <div className={`text-xl font-black mt-1 tabular-nums ${tk.heading}`}>{kpi.value}</div>
                <div className={`text-[11px] mt-0.5 ${tk.subtle}`}>{kpi.sub}</div>
              </div>
            ))}
          </div>

          {/* Alerte matières manquantes */}
          {missingSubjects.length > 0 && activeClass && (
            <div
              className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs ${
                isBlack
                  ? 'bg-amber-950/40 border-amber-700/70 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <span className="font-extrabold">Matières en attente pour {activeClass} : </span>
                <span>{missingSubjects.join(', ')}</span>
              </div>
            </div>
          )}

          {/* Matrice officielle consolidée */}
          {consolidated.rows.length === 0 ? (
            <div className={`rounded-2xl border-2 border-dashed p-10 text-center space-y-2.5 ${tk.card}`}>
              <Award className={`w-8 h-8 mx-auto ${tk.muted}`} />
              <h3 className={`text-sm font-extrabold ${tk.heading}`}>Aucune donnée consolidée pour cette sélection</h3>
              <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                {validatedOnly
                  ? "Validez d'abord au moins un relevé dans l'onglet « Réceptions », ou décochez « Validés uniquement » dans la barre latérale."
                  : "En attente des relevés transmis par les professeurs pour cette classe et cette période."}
              </p>
            </div>
          ) : (
            <div className={`rounded-2xl border overflow-hidden shadow-xs ${tk.card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className={tk.tableHead}>
                      <th className={`px-3 py-3 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Rang</th>
                      <th className={`px-3 py-3 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Matricule</th>
                      <th className={`px-3 py-3 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Nom & Prénoms</th>
                      {latestSubjectSubs.map((s) => (
                        <th
                          key={s.id}
                          className={`px-3 py-3 border-r font-extrabold text-right whitespace-nowrap ${tk.border}`}
                        >
                          {s.subjectName} <span className="opacity-70">(C{s.subjectCoefficient ?? 1})</span>
                        </th>
                      ))}
                      <th className={`px-3 py-3 border-r font-extrabold text-right whitespace-nowrap ${tk.border}`}>
                        Moy. Gén. /{scale}
                      </th>
                      <th className="px-3 py-3 font-extrabold whitespace-nowrap">Mention</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${tk.divide}`}>
                    {consolidated.rows.map((r, idx) => (
                      <tr key={idx} className={tk.tableRowHover}>
                        <td className={`px-3 py-2.5 border-r font-extrabold tabular-nums ${tk.border}`}>{r.rank}</td>
                        <td className={`px-3 py-2.5 border-r font-mono ${tk.border}`}>{r.matricule || '—'}</td>
                        <td className={`px-3 py-2.5 border-r font-bold whitespace-nowrap ${tk.border} ${tk.heading}`}>
                          {r.name}
                        </td>
                        {latestSubjectSubs.map((s) => {
                          const v = r.scores[s.subjectName];
                          return (
                            <td key={s.id} className={`px-3 py-2.5 border-r text-right tabular-nums ${tk.border}`}>
                              {v !== null && v !== undefined ? v.toFixed(2) : '—'}
                            </td>
                          );
                        })}
                        <td
                          className={`px-3 py-2.5 border-r text-right font-black tabular-nums ${tk.border} ${
                            r.generalAverage !== null && r.generalAverage >= scale / 2
                              ? isBlack
                                ? 'text-emerald-400'
                                : 'text-emerald-700'
                              : isBlack
                              ? 'text-red-400'
                              : 'text-red-700'
                          }`}
                        >
                          {r.generalAverage !== null ? r.generalAverage.toFixed(2) : '—'}
                        </td>
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap">{r.mention}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
