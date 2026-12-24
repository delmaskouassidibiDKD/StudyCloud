/**
 * StudyCloud — NoteFlow École : Envoi à l'État & Packs Officiels (Style MaintPro)
 * - Zéro double barre latérale
 * - Liste verticale hiérarchique Niveau -> Classes avec cases à cocher par niveau et par classe
 * - Choix des formats : Excel consolidé multi-onglets (.xlsx), PDF officiel (.pdf), Word (.docx), CSV (.csv) ou Tout
 * - Téléchargement local + publication d'un lien de partage officiel public (R2 + D1 : /?noteflow_export=<token>)
 * - Historique & révocation des liens officiels déjà publiés
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Landmark,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Share2,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildMultiDatasetDocxBytes,
  buildMultiDatasetPdfBytes,
  buildOfficialConsolidatedXlsxBytes,
  exportMultiDatasetToPdf,
  exportMultiDatasetToWord,
  exportOfficialConsolidatedWorkbook,
  exportOfficialCsvFile,
  sanitizeExportFileName,
  uint8ArrayToBase64,
  type GradebookExportDataset,
} from '../../../utils/gradebookExportUtils';
import {
  buildOfficialExportShareUrl,
  createOfficialExportPack,
  deleteOfficialExportPack,
  listOfficialExportPacks,
  resolveNoteFlowMediaUrl,
  type GradeSubmissionItem,
  type OfficialExportPackItem,
  type SchoolWorkspaceResponse,
} from '../../../services/noteflowSchoolsApi';
import { DriveProFileIcon } from '../../drive-pro/DriveProFileIcons';
import { NoteFlowSectionHeader } from './NoteFlowUnifiedSidebar';
import { NoteFlowCompactFileCard, NoteFlowConfirmModal } from './NoteFlowActionComponents';
import {
  formatBytesFr,
  formatDateTimeFr,
  getNfTokens,
  useNoteFlowSchoolTheme,
} from './noteflowSchoolTheme';

interface SchoolOfficialExportsViewProps {
  workspace: SchoolWorkspaceResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenCreateSchool: () => void;
  onOpenMobileMenu: () => void;
}

interface ConsolidatedStudentRow {
  rank: string;
  name: string;
  matricule: string;
  scores: Record<string, number | null>;
  generalAverage: number | null;
  mention: string;
}

interface ConsolidatedClassSummary {
  className: string;
  levelName: string;
  submissions: GradeSubmissionItem[];
  rows: ConsolidatedStudentRow[];
  studentCount: number;
  classAvg: number | null;
  passRate: number | null;
}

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

function consolidateClassSubmissions(
  className: string,
  levelName: string,
  subs: GradeSubmissionItem[],
  scale: number
): ConsolidatedClassSummary {
  // Garder uniquement la dernière version par matière
  const latestBySubject = new Map<string, GradeSubmissionItem>();
  for (const s of subs) {
    const key = s.subjectName.trim().toLowerCase();
    const existing = latestBySubject.get(key);
    if (
      !existing ||
      s.version > existing.version ||
      (s.version === existing.version && s.createdAt > existing.createdAt)
    ) {
      latestBySubject.set(key, s);
    }
  }
  const latestSubs = Array.from(latestBySubject.values()).sort((a, b) =>
    a.subjectName.localeCompare(b.subjectName)
  );

  const studentMap = new Map<
    string,
    { name: string; matricule: string; scores: Record<string, number | null> }
  >();

  for (const sub of latestSubs) {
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
      row.scores[sub.subjectName] =
        st.average !== null && st.average !== undefined && Number.isFinite(Number(st.average))
          ? Number(st.average)
          : null;
    }
  }

  const rawRows = Array.from(studentMap.values()).map((r) => {
    let weightedSum = 0;
    let coeffSum = 0;
    for (const sub of latestSubs) {
      const val = r.scores[sub.subjectName];
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        const coef = Number(sub.subjectCoefficient ?? 1) || 1;
        weightedSum += val * coef;
        coeffSum += coef;
      }
    }
    return {
      ...r,
      generalAverage: coeffSum > 0 ? weightedSum / coeffSum : null,
    };
  });

  rawRows.sort((a, b) => {
    if (a.generalAverage === null && b.generalAverage === null) return a.name.localeCompare(b.name);
    if (a.generalAverage === null) return 1;
    if (b.generalAverage === null) return -1;
    return b.generalAverage - a.generalAverage;
  });

  const rows: ConsolidatedStudentRow[] = rawRows.map((r, idx) => ({
    ...r,
    rank: r.generalAverage !== null ? `${idx + 1}${idx === 0 ? 'er' : 'e'}` : '—',
    mention: computeMention(r.generalAverage, scale),
  }));

  const validAvgs = rows.map((r) => r.generalAverage).filter((v): v is number => v !== null);
  const classAvg =
    validAvgs.length > 0 ? validAvgs.reduce((a, b) => a + b, 0) / validAvgs.length : null;
  const passCount = validAvgs.filter((v) => v >= scale / 2).length;
  const passRate = validAvgs.length > 0 ? (passCount / validAvgs.length) * 100 : null;

  return {
    className,
    levelName,
    submissions: latestSubs,
    rows,
    studentCount: rows.length,
    classAvg,
    passRate,
  };
}

export const SchoolOfficialExportsView: React.FC<SchoolOfficialExportsViewProps> = ({
  workspace,
  loading,
  onRefresh,
  onOpenCreateSchool,
  onOpenMobileMenu,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const school = workspace?.school || null;
  const scale = school?.gradingScale || 20;

  const [selectedTerm, setSelectedTerm] = useState<string>('');
  const [validatedOnly, setValidatedOnly] = useState<boolean>(true);
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [selectionInitializedFor, setSelectionInitializedFor] = useState<string>('');
  const [previewClassName, setPreviewClassName] = useState<string | null>(null);

  // Formats sélectionnés
  const [fmtExcel, setFmtExcel] = useState<boolean>(true);
  const [fmtPdf, setFmtPdf] = useState<boolean>(true);
  const [fmtWord, setFmtWord] = useState<boolean>(false);
  const [fmtCsv, setFmtCsv] = useState<boolean>(false);

  // Lien officiel
  const [packTitle, setPackTitle] = useState<string>('');
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [busyAction, setBusyAction] = useState<'download' | 'publish' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [latestPublishedPack, setLatestPublishedPack] = useState<OfficialExportPackItem | null>(
    null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Packs publiés existants
  const [exportPacks, setExportPacks] = useState<OfficialExportPackItem[]>([]);
  const [loadingPacks, setLoadingPacks] = useState<boolean>(false);
  const [deletingPackId, setDeletingPackId] = useState<string | null>(null);
  const [packPendingDelete, setPackPendingDelete] = useState<OfficialExportPackItem | null>(null);

  const loadExportPacks = async (schoolId: string) => {
    setLoadingPacks(true);
    try {
      const list = await listOfficialExportPacks(schoolId);
      setExportPacks(list);
    } catch {
      // silencieux
    } finally {
      setLoadingPacks(false);
    }
  };

  useEffect(() => {
    if (school?.id) {
      loadExportPacks(school.id);
    } else {
      setExportPacks([]);
    }
  }, [school?.id]);

  // Liste des périodes disponibles
  const termsList = useMemo(() => {
    if (!workspace) return [];
    return Array.from(
      new Set([
        ...workspace.structure.filter((i) => i.kind === 'term').map((i) => i.name),
        ...workspace.submissions.map((s) => s.termLabel),
      ])
    ).filter(Boolean);
  }, [workspace]);

  const activeTerm = selectedTerm && termsList.includes(selectedTerm) ? selectedTerm : termsList[0] || '';

  // Construction de l'arborescence Niveaux -> Classes consolidées
  const levelGroups = useMemo(() => {
    if (!workspace) return [];
    const levels = workspace.structure
      .filter((i) => i.kind === 'level')
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
    const levelById = new Map(levels.map((l) => [l.id, l.name]));

    const classToLevel = new Map<string, string>();
    const orderedLevelNames: string[] = levels.map((l) => l.name);

    for (const cls of workspace.structure.filter((i) => i.kind === 'class')) {
      const lvName = (cls.parent_id && levelById.get(cls.parent_id)) || 'Autres classes';
      classToLevel.set(cls.name, lvName);
      if (!orderedLevelNames.includes(lvName)) orderedLevelNames.push(lvName);
    }
    for (const sub of workspace.submissions) {
      if (!classToLevel.has(sub.className)) {
        const lvName = sub.levelName?.trim() || 'Autres classes';
        classToLevel.set(sub.className, lvName);
        if (!orderedLevelNames.includes(lvName)) orderedLevelNames.push(lvName);
      }
    }

    const filteredSubs = workspace.submissions.filter((s) => {
      if (activeTerm && s.termLabel !== activeTerm) return false;
      if (validatedOnly && s.status !== 'validated') return false;
      return true;
    });

    const subsByClass = new Map<string, GradeSubmissionItem[]>();
    for (const sub of filteredSubs) {
      const arr = subsByClass.get(sub.className) || [];
      arr.push(sub);
      subsByClass.set(sub.className, arr);
    }

    const classesByLevel = new Map<string, ConsolidatedClassSummary[]>();
    for (const [className, lvName] of classToLevel.entries()) {
      const summary = consolidateClassSubmissions(
        className,
        lvName,
        subsByClass.get(className) || [],
        scale
      );
      const list = classesByLevel.get(lvName) || [];
      list.push(summary);
      classesByLevel.set(lvName, list);
    }

    return orderedLevelNames
      .map((levelName) => {
        const classes = (classesByLevel.get(levelName) || []).sort((a, b) =>
          a.className.localeCompare(b.className, 'fr', { numeric: true })
        );
        const readyCount = classes.filter((c) => c.studentCount > 0).length;
        const avgs = classes.map((c) => c.classAvg).filter((v): v is number => v !== null);
        const levelAvg = avgs.length > 0 ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
        return {
          levelName,
          classes,
          readyCount,
          levelAvg,
        };
      })
      .filter((g) => g.classes.length > 0);
  }, [workspace, activeTerm, validatedOnly, scale]);

  const allClassesFlat = useMemo(
    () => levelGroups.flatMap((g) => g.classes),
    [levelGroups]
  );

  // Initialiser automatiquement la sélection sur toutes les classes qui ont des données
  useEffect(() => {
    if (!school?.id) return;
    const initKey = `${school.id}::${activeTerm}::${validatedOnly}`;
    if (selectionInitializedFor === initKey) return;
    const withData = allClassesFlat.filter((c) => c.studentCount > 0).map((c) => c.className);
    setSelectedClasses(withData.length > 0 ? withData : allClassesFlat.map((c) => c.className));
    setSelectionInitializedFor(initKey);
  }, [school?.id, activeTerm, validatedOnly, allClassesFlat, selectionInitializedFor]);

  const selectedSummaries = useMemo(
    () =>
      allClassesFlat.filter((c) => selectedClasses.includes(c.className) && c.studentCount > 0),
    [allClassesFlat, selectedClasses]
  );

  // Statistiques globales de la sélection cochée
  const selectionStats = useMemo(() => {
    const totalClasses = selectedSummaries.length;
    const totalStudents = selectedSummaries.reduce((acc, c) => acc + c.studentCount, 0);
    const allStudentAvgs: number[] = [];
    for (const c of selectedSummaries) {
      for (const r of c.rows) {
        if (r.generalAverage !== null) allStudentAvgs.push(r.generalAverage);
      }
    }
    const globalAvg =
      allStudentAvgs.length > 0
        ? allStudentAvgs.reduce((a, b) => a + b, 0) / allStudentAvgs.length
        : null;
    const passCount = allStudentAvgs.filter((v) => v >= scale / 2).length;
    const globalPassRate =
      allStudentAvgs.length > 0 ? (passCount / allStudentAvgs.length) * 100 : null;

    return {
      totalClasses,
      totalStudents,
      globalAvg,
      globalPassRate,
    };
  }, [selectedSummaries, scale]);

  const toggleClassSelection = (className: string) => {
    setSelectedClasses((prev) =>
      prev.includes(className) ? prev.filter((c) => c !== className) : [...prev, className]
    );
  };

  const toggleLevelSelection = (levelClassNames: string[]) => {
    const allChecked = levelClassNames.every((c) => selectedClasses.includes(c));
    setSelectedClasses((prev) => {
      if (allChecked) {
        return prev.filter((c) => !levelClassNames.includes(c));
      }
      const next = new Set(prev);
      for (const c of levelClassNames) next.add(c);
      return Array.from(next);
    });
  };

  const selectAllClasses = () => setSelectedClasses(allClassesFlat.map((c) => c.className));
  const clearAllClasses = () => setSelectedClasses([]);

  const allFormatsSelected = fmtExcel && fmtPdf && fmtWord && fmtCsv;
  const toggleAllFormats = () => {
    const next = !allFormatsSelected;
    setFmtExcel(next);
    setFmtPdf(next);
    setFmtWord(next);
    setFmtCsv(next);
  };

  // Construction des datasets officiels (Synthèse globale + 1 dataset par classe cochée)
  const buildDatasetsForSelection = (): {
    fileBaseName: string;
    globalSummaryDataset: GradebookExportDataset;
    classDatasets: Array<{ sheetName: string; dataset: GradebookExportDataset }>;
  } => {
    const schoolLabel = school?.shortName || school?.schoolCode || 'Etablissement';
    const classPart = (() => {
      if (selectedSummaries.length === 1) {
        const only = selectedSummaries[0];
        const subjects = Array.from(new Set(only.submissions.map((s) => s.subjectName).filter(Boolean)));
        if (subjects.length === 1) {
          return `${only.className}_${subjects[0]}`;
        }
        return only.className;
      }
      if (selectedSummaries.length > 1 && selectedSummaries.length <= 3) {
        return selectedSummaries.map((c) => c.className).join('-');
      }
      return `${selectedSummaries.length}_Classes`;
    })();
    const fileBaseName = sanitizeExportFileName(
      `${classPart}_${activeTerm || 'Periode'}_Ministere_${schoolLabel}`
    );

    const globalSummaryDataset: GradebookExportDataset = {
      fileBaseName: `${fileBaseName}_Synthese`,
      title: `SYNTHÈSE OFFICIELLE MINISTÈRE — ${activeTerm || 'Période'}`,
      subtitle: `Année scolaire ${school?.activeAcademicYear || ''} · ${selectedSummaries.length} classe(s) sélectionnée(s)`,
      schoolName: school?.name || '',
      metaBadges: [
        school?.schoolCode ? `Code : ${school.schoolCode}` : '',
        school?.ministryCode ? `Code Ministère / DREN : ${school.ministryCode}` : '',
        `Effectif total : ${selectionStats.totalStudents}`,
        selectionStats.globalAvg !== null
          ? `Moyenne globale : ${selectionStats.globalAvg.toFixed(2)}/${scale}`
          : '',
        selectionStats.globalPassRate !== null
          ? `Taux réussite : ${selectionStats.globalPassRate.toFixed(1)}%`
          : '',
      ].filter(Boolean),
      headers: [
        'Niveau',
        'Classe',
        'Matières',
        'Effectif',
        `Moy. Classe /${scale}`,
        'Taux Réussite',
      ],
      rows: selectedSummaries.map((c) => [
        c.levelName,
        c.className,
        String(c.submissions.length),
        String(c.studentCount),
        c.classAvg !== null ? c.classAvg.toFixed(2) : '—',
        c.passRate !== null ? `${c.passRate.toFixed(1)}%` : '—',
      ]),
      footerRow: [
        'TOTAL',
        `${selectedSummaries.length} classe(s)`,
        '—',
        String(selectionStats.totalStudents),
        selectionStats.globalAvg !== null ? selectionStats.globalAvg.toFixed(2) : '—',
        selectionStats.globalPassRate !== null
          ? `${selectionStats.globalPassRate.toFixed(1)}%`
          : '—',
      ],
      nameColumnIndex: 1,
    };

    const classDatasets = selectedSummaries.map((c) => {
      const subjectHeaders = c.submissions.map(
        (s) => `${s.subjectName} (C${s.subjectCoefficient ?? 1})`
      );
      const ds: GradebookExportDataset = {
        fileBaseName: `${fileBaseName}_${sanitizeExportFileName(c.className)}`,
        title: `RELEVÉ CONSOLIDÉ OFFICIEL — ${c.className} (${c.levelName})`,
        subtitle: `${activeTerm || 'Période'} · Année scolaire ${school?.activeAcademicYear || ''}`,
        schoolName: school?.name || '',
        metaBadges: [
          school?.ministryCode ? `Code Ministère / DREN : ${school.ministryCode}` : '',
          `Effectif : ${c.studentCount}`,
          c.classAvg !== null ? `Moy. Classe : ${c.classAvg.toFixed(2)}/${scale}` : '',
          c.passRate !== null ? `Réussite : ${c.passRate.toFixed(1)}%` : '',
        ].filter(Boolean),
        headers: [
          'Rang',
          'Matricule',
          'Nom & Prénoms',
          ...subjectHeaders,
          `Moy. Gén. /${scale}`,
          'Mention',
        ],
        rows: c.rows.map((r) => [
          r.rank,
          r.matricule || '—',
          r.name,
          ...c.submissions.map((s) => {
            const v = r.scores[s.subjectName];
            return v !== null && v !== undefined ? v.toFixed(2) : '—';
          }),
          r.generalAverage !== null ? r.generalAverage.toFixed(2) : '—',
          r.mention,
        ]),
        nameColumnIndex: 2,
      };
      return {
        sheetName: c.className,
        dataset: ds,
      };
    });

    return { fileBaseName, globalSummaryDataset, classDatasets };
  };

  const handleDownloadSelectedFormats = async () => {
    if (!school || selectedSummaries.length === 0) return;
    if (!fmtExcel && !fmtPdf && !fmtWord && !fmtCsv) {
      setFeedback({ type: 'err', text: 'Cochez au moins un format de fichier à exporter.' });
      return;
    }

    setBusyAction('download');
    setFeedback(null);
    try {
      const { fileBaseName, globalSummaryDataset, classDatasets } = buildDatasetsForSelection();
      const allDatasets = [globalSummaryDataset, ...classDatasets.map((x) => x.dataset)];
      const downloaded: string[] = [];

      if (fmtExcel) {
        exportOfficialConsolidatedWorkbook({
          fileBaseName,
          summarySheetName: 'Synthese_Ministere',
          summaryDataset: globalSummaryDataset,
          subjectSheets: classDatasets,
        });
        downloaded.push('Excel (.xlsx)');
      }
      if (fmtPdf) {
        await exportMultiDatasetToPdf(allDatasets, fileBaseName);
        downloaded.push('PDF (.pdf)');
      }
      if (fmtWord) {
        await exportMultiDatasetToWord(allDatasets, fileBaseName);
        downloaded.push('Word (.docx)');
      }
      if (fmtCsv) {
        exportOfficialCsvFile(globalSummaryDataset);
        downloaded.push('CSV (.csv)');
      }

      setFeedback({
        type: 'ok',
        text: `Téléchargement lancé : ${downloaded.join(', ')} (${selectedSummaries.length} classe(s)).`,
      });
    } catch (e: any) {
      setFeedback({ type: 'err', text: e?.message || "Erreur lors de l'exportation des fichiers." });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishOfficialLink = async () => {
    if (!school || selectedSummaries.length === 0) return;
    const includeExcel = fmtExcel || (!fmtPdf && !fmtWord);
    const includePdf = fmtPdf;
    const includeWord = fmtWord;

    setBusyAction('publish');
    setFeedback(null);
    try {
      const { fileBaseName, globalSummaryDataset, classDatasets } = buildDatasetsForSelection();
      const allDatasets = [globalSummaryDataset, ...classDatasets.map((x) => x.dataset)];

      let excelBase64: string | undefined;
      let pdfBase64: string | undefined;
      let wordBase64: string | undefined;

      if (includeExcel) {
        const bytes = buildOfficialConsolidatedXlsxBytes({
          fileBaseName,
          summarySheetName: 'Synthese_Ministere',
          summaryDataset: globalSummaryDataset,
          subjectSheets: classDatasets,
        });
        excelBase64 = uint8ArrayToBase64(bytes);
      }
      if (includePdf) {
        const bytes = await buildMultiDatasetPdfBytes(allDatasets);
        pdfBase64 = uint8ArrayToBase64(bytes);
      }
      if (includeWord) {
        const bytes = await buildMultiDatasetDocxBytes(allDatasets);
        wordBase64 = uint8ArrayToBase64(bytes);
      }

      const defaultTitle = `Dossier officiel ${activeTerm || 'Période'} — ${school.activeAcademicYear}`;
      const pack = await createOfficialExportPack(school.id, {
        title: packTitle.trim() || defaultTitle,
        academicYear: school.activeAcademicYear,
        termLabel: activeTerm || 'Période',
        validatedOnly,
        selectedClasses: selectedSummaries.map((c) => ({
          levelName: c.levelName,
          className: c.className,
          studentCount: c.studentCount,
          average: c.classAvg !== null ? Number(c.classAvg.toFixed(2)) : null,
          passRate: c.passRate !== null ? Number(c.passRate.toFixed(1)) : null,
        })),
        summary: {
          totalClasses: selectionStats.totalClasses,
          totalStudents: selectionStats.totalStudents,
          globalAverage:
            selectionStats.globalAvg !== null ? Number(selectionStats.globalAvg.toFixed(2)) : null,
          globalPassRate:
            selectionStats.globalPassRate !== null
              ? Number(selectionStats.globalPassRate.toFixed(1))
              : null,
          gradingScale: scale,
        },
        excelBase64,
        excelFileName: includeExcel ? `${fileBaseName}.xlsx` : undefined,
        pdfBase64,
        pdfFileName: includePdf ? `${fileBaseName}.pdf` : undefined,
        wordBase64,
        wordFileName: includeWord ? `${fileBaseName}.docx` : undefined,
        expiresInDays: expiresInDays > 0 ? expiresInDays : undefined,
      });

      setLatestPublishedPack(pack);
      setPackTitle('');
      setExportPacks((prev) => [pack, ...prev.filter((p) => p.id !== pack.id)]);
      setFeedback({
        type: 'ok',
        text: 'Lien officiel de partage créé et hébergé sur StudyCloud ! Vous pouvez le transmettre directement.',
      });
    } catch (e: any) {
      setFeedback({
        type: 'err',
        text: e?.message || 'Impossible de publier le lien de partage officiel.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {}
  };

  const handleDeletePack = async (packId: string) => {
    if (!school) return;
    setDeletingPackId(packId);
    try {
      await deleteOfficialExportPack(school.id, packId);
      setExportPacks((prev) => prev.filter((p) => p.id !== packId));
      if (latestPublishedPack?.id === packId) setLatestPublishedPack(null);
    } catch (e: any) {
      setFeedback({ type: 'err', text: e?.message || 'Suppression impossible.' });
    } finally {
      setDeletingPackId(null);
    }
  };

  const previewSummary = useMemo(
    () => (previewClassName ? allClassesFlat.find((c) => c.className === previewClassName) || null : null),
    [allClassesFlat, previewClassName]
  );

  // Chargement / aucune école
  if (loading && !workspace) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 ${tk.page}`}>
        <NoteFlowSectionHeader
          title="Envoi au Ministère & Dossiers officiels"
          subtitle="Sélectionnez les niveaux et classes à consolider."
          onOpenMobileMenu={onOpenMobileMenu}
        />
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#0051c3]" />
        </div>
      </div>
    );
  }

  if (!school) {
    return (
      <div className={`flex-1 flex flex-col min-h-0 ${tk.page}`}>
        <NoteFlowSectionHeader
          title="Envoi au Ministère & Dossiers officiels"
          subtitle="Consolidez les moyennes de vos classes pour transmission au Ministère de l'Éducation."
          onOpenMobileMenu={onOpenMobileMenu}
        />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className={`max-w-md w-full rounded-2xl border p-8 text-center space-y-4 ${tk.card}`}>
            <div className="w-12 h-12 rounded-xl bg-[#0051c3]/10 text-[#0051c3] flex items-center justify-center mx-auto">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className={`text-base font-extrabold ${tk.heading}`}>Aucun établissement actif</h2>
            <p className={`text-xs leading-relaxed ${tk.muted}`}>
              Créez votre établissement pour centraliser les notes de vos professeurs et générer vos dossiers officiels.
            </p>
            <button
              type="button"
              onClick={onOpenCreateSchool}
              className={`h-9 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnPrimary}`}
            >
              <Plus className="w-4 h-4" />
              <span>Créer mon établissement</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex-1 flex flex-col min-h-0 overflow-hidden ${tk.page}`}>
      <NoteFlowSectionHeader
        title="Envoi au Ministère & Dossiers officiels"
        subtitle={`${school.name} · Cochez les niveaux et classes, choisissez vos formats ou publiez un lien officiel`}
        onOpenMobileMenu={onOpenMobileMenu}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={activeTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              className={`h-8 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
            >
              {termsList.length === 0 ? (
                <option value="">Toutes périodes</option>
              ) : (
                termsList.map((tm) => (
                  <option key={tm} value={tm}>
                    {tm}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={onRefresh}
              className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
              title="Actualiser"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 pb-20 md:pb-8">
        <div className="max-w-7xl mx-auto space-y-5">
          {/* Feedback banner */}
          {feedback && (
            <div
              className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold ${
                feedback.type === 'ok'
                  ? isBlack
                    ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : isBlack
                  ? 'bg-red-950/50 border-red-800 text-red-300'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
              <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Bannière de lien officiel fraîchement publié */}
          {latestPublishedPack && (
            <div
              className={`rounded-2xl border p-4 space-y-3 ${
                isBlack
                  ? 'bg-[#0c1a36] border-[#1d4ed8]/60'
                  : 'bg-[#eff6ff] border-[#bfdbfe]'
              }`}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#0051c3] text-white flex items-center justify-center shrink-0">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <div className={`text-xs font-extrabold ${tk.heading}`}>
                      Lien officiel prêt à être transmis — {latestPublishedPack.title}
                    </div>
                    <div className={`text-[11px] ${tk.muted}`}>
                      {latestPublishedPack.selectedClasses.length} classe(s) ·{' '}
                      {latestPublishedPack.summary.totalStudents || 0} élève(s) · Accès direct lecture/téléchargement sans compte
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLatestPublishedPack(null)}
                  className={`p-1 rounded-lg ${tk.muted}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={buildOfficialExportShareUrl(latestPublishedPack.shareToken)}
                  className={`flex-1 h-9 px-3 rounded-lg text-xs font-mono ${tk.input}`}
                />
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      `latest_${latestPublishedPack.id}`,
                      buildOfficialExportShareUrl(latestPublishedPack.shareToken)
                    )
                  }
                  className={`h-9 px-3.5 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnPrimary}`}
                >
                  {copiedId === `latest_${latestPublishedPack.id}` ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Lien copié</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copier le lien</span>
                    </>
                  )}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `${latestPublishedPack.title} (${school.name})\nLien officiel de téléchargement : ${buildOfficialExportShareUrl(
                      latestPublishedPack.shareToken
                    )}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`h-9 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnSecondary}`}
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={buildOfficialExportShareUrl(latestPublishedPack.shareToken)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`h-9 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 ${tk.btnSecondary}`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ouvrir</span>
                </a>
              </div>
            </div>
          )}

          {/* 4 KPIs synthétiques de la sélection */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: 'Classes prêtes cochées',
                value: `${selectionStats.totalClasses} / ${allClassesFlat.length}`,
                sub: 'dans le dossier Ministère',
              },
              {
                label: 'Élèves consolidés',
                value: `${selectionStats.totalStudents}`,
                sub: 'moyennes calculées',
              },
              {
                label: 'Moyenne globale',
                value:
                  selectionStats.globalAvg !== null
                    ? `${selectionStats.globalAvg.toFixed(2)} / ${scale}`
                    : '—',
                sub: 'pondérée par coeff.',
              },
              {
                label: 'Taux de réussite',
                value:
                  selectionStats.globalPassRate !== null
                    ? `${selectionStats.globalPassRate.toFixed(1)} %`
                    : '—',
                sub: `seuil >= ${scale / 2}/${scale}`,
              },
            ].map((kpi) => (
              <div key={kpi.label} className={`rounded-xl border p-4 ${tk.card}`}>
                <div className={`text-[10.5px] font-extrabold uppercase tracking-wider ${tk.muted}`}>
                  {kpi.label}
                </div>
                <div className={`text-xl font-black mt-1 tabular-nums ${tk.heading}`}>
                  {kpi.value}
                </div>
                <div className={`text-[11px] mt-0.5 ${tk.subtle}`}>{kpi.sub}</div>
              </div>
            ))}
          </div>

          {/* Grille 2 colonnes : Checklist Niveau -> Classes (gauche) | Panneau Formats & Partage (droite) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* COLONNE GAUCHE : Checklist verticale Niveaux -> Classes */}
            <div className="xl:col-span-7 space-y-4">
              {/* Barre d'outils checklist */}
              <div className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 flex-wrap ${tk.card}`}>
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={validatedOnly}
                    onChange={(e) => setValidatedOnly(e.target.checked)}
                    className="w-4 h-4 accent-[#0051c3] rounded"
                  />
                  <span className={tk.heading}>Relevés validés par la Direction uniquement</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectAllClasses}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold ${tk.btnSecondary}`}
                  >
                    Tout cocher
                  </button>
                  <button
                    type="button"
                    onClick={clearAllClasses}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold ${tk.btnSecondary}`}
                  >
                    Tout décocher
                  </button>
                </div>
              </div>

              {levelGroups.length === 0 ? (
                <div className={`rounded-2xl border-2 border-dashed p-10 text-center space-y-2.5 ${tk.card}`}>
                  <Landmark className={`w-8 h-8 mx-auto ${tk.muted}`} />
                  <h3 className={`text-sm font-extrabold ${tk.heading}`}>Aucune classe enregistrée</h3>
                  <p className={`text-xs max-w-md mx-auto ${tk.muted}`}>
                    Ajoutez vos niveaux et classes dans « Structure & Matières » ou attendez la réception des premiers relevés.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {levelGroups.map((group) => {
                    const groupClassNames = group.classes.map((c) => c.className);
                    const checkedCount = groupClassNames.filter((c) =>
                      selectedClasses.includes(c)
                    ).length;
                    const allChecked =
                      groupClassNames.length > 0 && checkedCount === groupClassNames.length;
                    const someChecked = checkedCount > 0 && !allChecked;

                    return (
                      <div key={group.levelName} className={`rounded-2xl border overflow-hidden ${tk.card}`}>
                        {/* En-tête Niveau avec case à cocher maître */}
                        <div
                          className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${tk.cardMuted} ${tk.border}`}
                        >
                          <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              ref={(el) => {
                                if (el) el.indeterminate = someChecked;
                              }}
                              onChange={() => toggleLevelSelection(groupClassNames)}
                              className="w-4 h-4 accent-[#0051c3] rounded shrink-0"
                            />
                            <span className={`text-sm font-extrabold truncate ${tk.heading}`}>
                              {group.levelName}
                            </span>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                                checkedCount > 0 ? tk.badgeBlue : tk.badgeNeutral
                              }`}
                            >
                              {checkedCount} / {group.classes.length} classe(s)
                            </span>
                          </label>

                          <div className={`text-xs font-bold tabular-nums shrink-0 ${tk.muted}`}>
                            {group.levelAvg !== null
                              ? `Moy. ${group.levelAvg.toFixed(2)}/${scale}`
                              : `${group.readyCount} prête(s)`}
                          </div>
                        </div>

                        {/* Liste verticale des classes du niveau */}
                        <div className={`divide-y ${tk.divide}`}>
                          {group.classes.map((cls) => {
                            const isChecked = selectedClasses.includes(cls.className);
                            const hasData = cls.studentCount > 0;
                            const isPreviewed = previewClassName === cls.className;

                            return (
                              <div
                                key={cls.className}
                                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition ${
                                  isPreviewed
                                    ? isBlack
                                      ? 'bg-[#172554]/30'
                                      : 'bg-[#eff6ff]/70'
                                    : tk.tableRowHover
                                }`}
                              >
                                <label className="flex items-center gap-3 cursor-pointer min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleClassSelection(cls.className)}
                                    className="w-4 h-4 accent-[#0051c3] rounded shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className={`text-xs font-extrabold ${tk.heading}`}>
                                        {cls.className}
                                      </span>
                                      {hasData ? (
                                        <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${tk.badgeGreen}`}>
                                          {cls.submissions.length} matière(s)
                                        </span>
                                      ) : (
                                        <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${tk.badgeAmber}`}>
                                          Aucun relevé {validatedOnly ? 'validé' : ''}
                                        </span>
                                      )}
                                    </div>
                                    <div className={`text-[11px] mt-0.5 tabular-nums ${tk.muted}`}>
                                      {hasData
                                        ? `${cls.studentCount} élève(s) · Moy. ${
                                            cls.classAvg !== null ? cls.classAvg.toFixed(2) : '—'
                                          }/${scale} · Réussite ${
                                            cls.passRate !== null ? `${cls.passRate.toFixed(1)}%` : '—'
                                          }`
                                        : "En attente d'envoi ou de validation dans Réception des notes"}
                                    </div>
                                  </div>
                                </label>

                                {hasData && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewClassName((curr) =>
                                        curr === cls.className ? null : cls.className
                                      )
                                    }
                                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                                      isPreviewed ? tk.btnPrimary : tk.btnSecondary
                                    }`}
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>{isPreviewed ? 'Masquer' : 'Aperçu'}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* COLONNE DROITE : Choix des formats & Actions d'export + lien officiel */}
            <div className="xl:col-span-5 space-y-4">
              <div className={`rounded-2xl border p-5 space-y-4 ${tk.card}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className={`text-sm font-extrabold ${tk.heading}`}>
                      Formats du dossier officiel
                    </h3>
                    <p className={`text-[11.5px] mt-0.5 ${tk.muted}`}>
                      Cochez les formats souhaités pour vos {selectionStats.totalClasses} classe(s) prête(s).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleAllFormats}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 ${tk.btnSecondary}`}
                  >
                    {allFormatsSelected ? 'Décocher tout' : 'Tout cocher'}
                  </button>
                </div>

                {/* Cases à cocher formats (vrais logos Espace Cloud Pro compacts) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
                  {[
                    {
                      id: 'xlsx',
                      checked: fmtExcel,
                      set: setFmtExcel,
                      label: 'Excel consolidé (.xlsx)',
                      desc: '1 onglet Synthèse globale + 1 onglet par classe',
                    },
                    {
                      id: 'pdf',
                      checked: fmtPdf,
                      set: setFmtPdf,
                      label: 'PDF officiel (.pdf)',
                      desc: 'Dossier multi-classes prêt à imprimer ou envoyer',
                    },
                    {
                      id: 'docx',
                      checked: fmtWord,
                      set: setFmtWord,
                      label: 'Word officiel (.docx)',
                      desc: 'Document éditable avec saut de page par classe',
                    },
                    {
                      id: 'csv',
                      checked: fmtCsv,
                      set: setFmtCsv,
                      label: 'CSV Ministère (.csv)',
                      desc: 'Synthèse tabulaire locale (téléchargement direct)',
                    },
                  ].map((item) => (
                    <label
                      key={item.id}
                      className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition ${
                        item.checked
                          ? isBlack
                            ? 'bg-[#172554]/40 border-[#3b82f6]'
                            : 'bg-[#eff6ff] border-[#0051c3]'
                          : `${tk.cardMuted} ${tk.border}`
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => item.set(e.target.checked)}
                        className="w-4 h-4 accent-[#0051c3] rounded shrink-0"
                      />
                      <DriveProFileIcon extension={item.id} size={24} />
                      <div className="min-w-0">
                        <div className={`text-xs font-extrabold ${tk.heading}`}>{item.label}</div>
                        <div className={`text-[11px] ${tk.muted}`}>{item.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>

                {/* Action 1 : Téléchargement local */}
                <button
                  type="button"
                  disabled={
                    selectedSummaries.length === 0 ||
                    (!fmtExcel && !fmtPdf && !fmtWord && !fmtCsv) ||
                    busyAction !== null
                  }
                  onClick={handleDownloadSelectedFormats}
                  className={`w-full h-10 px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 ${tk.btnPrimary}`}
                >
                  {busyAction === 'download' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>Télécharger les formats cochés</span>
                </button>

                {/* Séparateur */}
                <div className={`border-t pt-4 space-y-3 ${tk.border}`}>
                  <div className="flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-[#0051c3]" />
                    <h4 className={`text-xs font-extrabold ${tk.heading}`}>
                      Créer un lien de partage officiel (Ministère / DREN / Inspection)
                    </h4>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${tk.muted}`}>
                    Héberge les fichiers cochés (Excel, PDF et/ou Word) sur une page officielle en lecture seule accessible sans compte StudyCloud.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={packTitle}
                      onChange={(e) => setPackTitle(e.target.value)}
                      placeholder={`Dossier ${activeTerm || 'Trimestre'} ${school.activeAcademicYear}`}
                      className={`sm:col-span-2 h-9 px-3 rounded-lg text-xs ${tk.input}`}
                    />
                    <select
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(Number(e.target.value))}
                      className={`h-9 px-2.5 rounded-lg text-xs font-bold ${tk.input}`}
                    >
                      <option value={30}>Valide 30 j</option>
                      <option value={90}>Valide 90 j</option>
                      <option value={180}>Valide 6 mois</option>
                      <option value={0}>Sans expiration</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={selectedSummaries.length === 0 || busyAction !== null}
                    onClick={handlePublishOfficialLink}
                    className={`w-full h-10 px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 ${tk.btnSecondary}`}
                  >
                    {busyAction === 'publish' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />
                    ) : (
                      <Link2 className="w-4 h-4 text-[#0051c3]" />
                    )}
                    <span>Publier un lien de partage officiel</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Aperçu détaillé d'une classe sélectionnée */}
          {previewSummary && (
            <div className={`rounded-2xl border overflow-hidden ${tk.card}`}>
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-3 flex-wrap ${tk.cardMuted} ${tk.border}`}
              >
                <div>
                  <div className={`text-sm font-extrabold ${tk.heading}`}>
                    Aperçu consolidé — {previewSummary.className} ({previewSummary.levelName})
                  </div>
                  <div className={`text-[11px] tabular-nums ${tk.muted}`}>
                    {previewSummary.studentCount} élève(s) · {previewSummary.submissions.length}{' '}
                    matière(s) · Moyenne classe :{' '}
                    {previewSummary.classAvg !== null
                      ? `${previewSummary.classAvg.toFixed(2)}/${scale}`
                      : '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewClassName(null)}
                  className={`h-7 px-2.5 rounded-lg text-xs inline-flex items-center gap-1 ${tk.btnSecondary}`}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Fermer l'aperçu</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className={tk.tableHead}>
                      <th className={`px-3 py-2.5 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Rang</th>
                      <th className={`px-3 py-2.5 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Matricule</th>
                      <th className={`px-3 py-2.5 border-r font-extrabold whitespace-nowrap ${tk.border}`}>Nom & Prénoms</th>
                      {previewSummary.submissions.map((s) => (
                        <th
                          key={s.id}
                          className={`px-3 py-2.5 border-r font-extrabold text-right whitespace-nowrap ${tk.border}`}
                        >
                          {s.subjectName} <span className="opacity-70">(C{s.subjectCoefficient ?? 1})</span>
                        </th>
                      ))}
                      <th className={`px-3 py-2.5 border-r font-extrabold text-right whitespace-nowrap ${tk.border}`}>
                        Moy. Gén. /{scale}
                      </th>
                      <th className="px-3 py-2.5 font-extrabold whitespace-nowrap">Mention</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${tk.divide}`}>
                    {previewSummary.rows.map((r, idx) => (
                      <tr key={idx} className={tk.tableRowHover}>
                        <td className={`px-3 py-2 border-r font-extrabold tabular-nums ${tk.border}`}>{r.rank}</td>
                        <td className={`px-3 py-2 border-r font-mono ${tk.border}`}>{r.matricule || '—'}</td>
                        <td className={`px-3 py-2 border-r font-bold whitespace-nowrap ${tk.border} ${tk.heading}`}>
                          {r.name}
                        </td>
                        {previewSummary.submissions.map((s) => {
                          const v = r.scores[s.subjectName];
                          return (
                            <td key={s.id} className={`px-3 py-2 border-r text-right tabular-nums ${tk.border}`}>
                              {v !== null && v !== undefined ? v.toFixed(2) : '—'}
                            </td>
                          );
                        })}
                        <td
                          className={`px-3 py-2 border-r text-right font-black tabular-nums ${tk.border} ${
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
                        <td className="px-3 py-2 font-semibold whitespace-nowrap">{r.mention}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Historique des liens de partage officiels publiés */}
          <div className={`rounded-2xl border overflow-hidden ${tk.card}`}>
            <div className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${tk.cardMuted} ${tk.border}`}>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#0051c3]" />
                <h3 className={`text-xs font-extrabold uppercase tracking-wider ${tk.heading}`}>
                  Liens de partage officiels publiés ({exportPacks.length})
                </h3>
              </div>
              {loadingPacks && <Loader2 className="w-4 h-4 animate-spin text-[#0051c3]" />}
            </div>

            {exportPacks.length === 0 ? (
              <div className={`p-6 text-center text-xs ${tk.muted}`}>
                Aucun lien de partage officiel publié pour cet établissement. Utilisez « Publier un lien de partage officiel » ci-dessus pour générer un portail de téléchargement officiel.
              </div>
            ) : (
              <div className={`divide-y ${tk.divide}`}>
                {exportPacks.map((pack) => {
                  const shareUrl = buildOfficialExportShareUrl(pack.shareToken);
                  return (
                    <div
                      key={pack.id}
                      className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-xs font-extrabold ${tk.heading}`}>{pack.title}</span>
                          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded ${tk.badgeBlue}`}>
                            {pack.termLabel} · {pack.academicYear}
                          </span>
                          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded ${tk.badgeNeutral}`}>
                            {pack.selectedClasses.length} classe(s) · {pack.summary.totalStudents || 0} élève(s)
                          </span>
                        </div>
                        <div className={`text-[11px] flex items-center gap-2 flex-wrap ${tk.muted}`}>
                          <span>Créé le {formatDateTimeFr(pack.createdAt)}</span>
                          {pack.expiresAt && <span>· Expire le {formatDateTimeFr(pack.expiresAt)}</span>}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap pt-1">
                          {pack.files.excelUrl && (
                            <NoteFlowCompactFileCard
                              extension="xlsx"
                              title={pack.files.excelFileName || 'Dossier_Officiel.xlsx'}
                              meta={formatBytesFr(pack.files.excelSizeBytes)}
                              href={resolveNoteFlowMediaUrl(pack.files.excelUrl)}
                              fileName={pack.files.excelFileName || undefined}
                            />
                          )}
                          {pack.files.pdfUrl && (
                            <NoteFlowCompactFileCard
                              extension="pdf"
                              title={pack.files.pdfFileName || 'Dossier_Officiel.pdf'}
                              meta={formatBytesFr(pack.files.pdfSizeBytes)}
                              href={resolveNoteFlowMediaUrl(pack.files.pdfUrl)}
                              fileName={pack.files.pdfFileName || undefined}
                            />
                          )}
                          {pack.files.wordUrl && (
                            <NoteFlowCompactFileCard
                              extension="docx"
                              title={pack.files.wordFileName || 'Dossier_Officiel.docx'}
                              meta={formatBytesFr(pack.files.wordSizeBytes)}
                              href={resolveNoteFlowMediaUrl(pack.files.wordUrl)}
                              fileName={pack.files.wordFileName || undefined}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleCopyText(pack.id, shareUrl)}
                          className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          {copiedId === pack.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copié</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copier lien</span>
                            </>
                          )}
                        </button>
                        <a
                          href={shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 ${tk.btnSecondary}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ouvrir</span>
                        </a>
                        <button
                          type="button"
                          disabled={deletingPackId === pack.id}
                          onClick={() => setPackPendingDelete(pack)}
                          className={`h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1 ${tk.btnDanger}`}
                          title="Révoquer et supprimer ce lien officiel"
                        >
                          {deletingPackId === pack.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <NoteFlowConfirmModal
        open={Boolean(packPendingDelete)}
        title="Révoquer et supprimer ce lien officiel ?"
        message={`Le lien « ${packPendingDelete?.title || ''} » et ses fichiers associés ne seront plus accessibles. Confirmez avec OK.`}
        confirmLabel="OK, supprimer"
        busy={Boolean(deletingPackId)}
        onCancel={() => setPackPendingDelete(null)}
        onConfirm={async () => {
          if (!packPendingDelete) return;
          await handleDeletePack(packPendingDelete.id);
          setPackPendingDelete(null);
        }}
      />
    </div>
  );
};
