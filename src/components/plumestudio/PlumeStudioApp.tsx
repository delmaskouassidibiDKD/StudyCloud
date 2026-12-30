import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Coins,
  Eye,
  Loader2,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Minimize2,
  Moon,
  PanelLeft,
  PenLine,
  RotateCw,
  Search,
  Sun,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import './plumeStudio.css';
import type {
  CreativeDocument,
  ProjectCategory,
  ProjectVersion,
  StudioAsset,
  StudioProject,
  WorkspaceTheme,
} from './types/studio';
import type { ReportSection, UserNote } from './types/notes';
import {
  extractDocxToEditableDocument,
  extractPdfToEditableDocument,
  renderPdfFirstPageThumbnail,
} from './utils/documentImporter';
import { applyFormatToRange, resolveBlockRuns } from './utils/richTextRuns';
import { triggerPdfDownload } from './utils/pdfPatchEngine';
import { PdfPageCanvas } from './components/PdfPageCanvas';
import { NavigationSidebar, type SidebarTab } from './components/NavigationSidebar';
import { ReviewPanel } from './components/ReviewPanel';
import {
  AssistantPanel,
  type PendingDocumentSelection,
  type PendingImageAttachment,
  type PendingVersionRequest,
} from './components/AssistantPanel';
import {
  DocumentSelectionPopover,
  type DocumentSelectionPayload,
  type QuickFormatTarget,
} from './components/DocumentSelectionPopover';
import { HomeScreen } from './components/HomeScreen';
import { CreativeDocumentWorkspace } from './components/CreativeDocumentWorkspace';
import { PdfFileIcon } from './components/FileFormatIcons';
import { VersionCreatePopover } from './components/VersionCreatePopover';
import type { StudioTemplate } from './data/studioTemplates';
import { plumeStudioApi, type PlumeCreditsInfo } from '../../services/plumeStudioApi';
import {
  getStarredDefaultModel,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import { useBackHandler } from '../../services/backNavigation';

if (typeof window !== 'undefined' && !(pdfjsLib as any).GlobalWorkerOptions?.workerSrc) {
  (pdfjsLib as any).GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
}

const WORKSPACE_THEME_STORAGE_KEY = 'plume-studio-workspace-theme-v1';

type ViewMode = 'single' | 'continuous';
type MobileStudioPane = 'assistant' | 'preview';
type ExpandStage = 0 | 1 | 2;
type CloudSyncState = 'idle' | 'saving' | 'saved' | 'error';

export interface PlumeStudioAppProps {
  onBack?: () => void;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
  user?: {
    id?: string;
    name?: string;
    fullName?: string;
    email?: string;
    avatarUrl?: string;
  } | null;
}

function loadSavedWorkspaceTheme(): WorkspaceTheme {
  try {
    const raw = localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function estimateCreativePageCount(project: StudioProject): number {
  const doc = project.document;
  if (!doc) return project.pageCount || 1;
  if (doc.category === 'certificat') return 1;
  if (doc.category === 'cv') return Math.max(1, Math.min(2, doc.sections.length > 4 ? 2 : 1));
  return (doc.showCover ? 1 : 0) + Math.max(1, doc.sections.length);
}

function normalizeServerModel(raw: any): AppAiModelOption | null {
  if (!raw) return null;
  const modelId = String(raw.model_id || raw.id || '').trim();
  if (!modelId) return null;
  const displayName = String(raw.nickname || raw.name || modelId).trim();
  return {
    id: String(raw.id || modelId).trim(),
    model_id: modelId,
    source: String(raw.source || 'robot_rouge'),
    provider: String(raw.provider || 'cloudflare'),
    name: displayName,
    nickname: displayName,
    technical_name: String(raw.technical_name || raw.name || modelId),
    is_default: Number(raw.is_default || 0) === 1 ? 1 : 0,
    billing_mode: String(raw.billing_mode || 'sum_tokens'),
    tokens_per_credit: Number(raw.tokens_per_credit || 0),
    min_credits_per_call: Number(raw.min_credits_per_call || 0),
    fixed_credits_per_call: Number(raw.fixed_credits_per_call || 0),
    supports_power_levels: Boolean(raw.supports_power_levels),
    direct_file_mode: Boolean(raw.direct_file_mode),
    paid_credits_only: Boolean(raw.paid_credits_only),
    detected_vision: Boolean(raw.detected_vision),
  };
}

export function PlumeStudioApp({ onBack, onOpenPricing, user }: PlumeStudioAppProps) {
  // 100 % D1 + R2 Cloud Projects state
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('idle');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [creatingProject, setCreatingProject] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [convertingPdfToEditable, setConvertingPdfToEditable] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const [creationErrorCode, setCreationErrorCode] = useState<string | null>(null);
  const [activeCreativeSectionIdx, setActiveCreativeSectionIdx] = useState(0);

  // StudyCloud Unified AI SDK Model & Credits state
  const [aiModels, setAiModels] = useState<AppAiModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>('standard');
  const [creditsInfo, setCreditsInfo] = useState<PlumeCreditsInfo | null>(null);

  // Split-screen studio layout state
  const [assistantWidth, setAssistantWidth] = useState(375);
  const [assistantOpen, setAssistantOpen] = useState(true);
  const [expandStage, setExpandStage] = useState<ExpandStage>(0);
  const [workspaceTheme, setWorkspaceTheme] = useState<WorkspaceTheme>(() =>
    loadSavedWorkspaceTheme()
  );
  const [mobilePane, setMobilePane] = useState<MobileStudioPane>('preview');
  const [pendingVersionRequest, setPendingVersionRequest] =
    useState<PendingVersionRequest | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingDocumentSelection | null>(null);
  const [versionCreating, setVersionCreating] = useState(false);
  const isResizingRef = useRef(false);
  const pdfUploadInputRef = useRef<HTMLInputElement | null>(null);
  const documentStageRef = useRef<HTMLDivElement | null>(null);

  // PDF viewer state (imported PDFs stored in R2)
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.0);
  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('sommaire');

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);
  const [notes, setNotes] = useState<UserNote[]>([]);

  // Full-text PDF search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchMatches, setSearchMatches] = useState<number[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const rawPageTextCacheRef = useRef<Map<number, string>>(new Map());
  const pdfMemoryCacheRef = useRef<Map<string, Uint8Array>>(new Map());

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const basePageWidthRef = useRef<number>(595);

  // Debounced cloud sync refs (D1 auto-save)
  const dirtyProjectTimersRef = useRef<Map<string, number>>(new Map());
  const notesTimerRef = useRef<number | null>(null);
  const notesHydratedForRef = useRef<string | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const isPdfProject = activeProject?.mode === 'pdf-imported';

  const activeCustomVersion = useMemo(() => {
    if (!activeProject?.activeCustomVersionId || !activeProject.customVersions) return null;
    return (
      activeProject.customVersions.find((v) => v.id === activeProject.activeCustomVersionId) ??
      null
    );
  }, [activeProject]);

  const activeEditableDocument: CreativeDocument | undefined =
    activeCustomVersion?.document ?? activeProject?.document;

  const isShowingCreativeView = Boolean(
    activeEditableDocument && (activeProject?.mode === 'creative' || activeCustomVersion)
  );

  const isLight = workspaceTheme === 'light';
  const isAssistantVisible = assistantOpen && expandStage < 2;
  const hideInternalNavigation = expandStage >= 1;

  // Android / iOS hardware & gesture back handler: Document -> Plume Home -> StudyCloud Dashboard
  useBackHandler(
    Boolean(activeProjectId),
    () => {
      if (notesDrawerOpen) {
        setNotesDrawerOpen(false);
        return;
      }
      if (mobileNavOpen) {
        setMobileNavOpen(false);
        return;
      }
      setExpandStage(0);
      setActiveProjectId(null);
    },
    'plume-studio-active-doc'
  );

  // Per-document Undo / Redo history stack
  const activeHistoryKey = activeProjectId
    ? `${activeProjectId}::${activeProject?.activeCustomVersionId ?? 'base'}`
    : '';
  const historyMapRef = useRef<
    Map<
      string,
      { past: CreativeDocument[]; future: CreativeDocument[]; lastTypedAt: number }
    >
  >(new Map());
  const [, setHistoryTick] = useState(0);
  const activeHistoryEntry = activeHistoryKey
    ? historyMapRef.current.get(activeHistoryKey)
    : undefined;
  const canUndoCreative = Boolean(activeHistoryEntry && activeHistoryEntry.past.length > 0);
  const canRedoCreative = Boolean(activeHistoryEntry && activeHistoryEntry.future.length > 0);

  // --------------------------------------------------------------------------
  // INITIAL CLOUD BOOT: Load user's D1 projects + Admin-assigned AI Models + Credits
  // --------------------------------------------------------------------------
  useEffect(() => {
    let active = true;
    setLoadingProjects(true);

    Promise.all([
      plumeStudioApi.listProjects().catch((err) => {
        if (active) {
          setCreationError(err?.message || 'Impossible de charger vos créations cloud.');
        }
        return { projects: [] as StudioProject[], credits: null as PlumeCreditsInfo | null };
      }),
      plumeStudioApi.getAiModels().catch(() => ({
        app_id: 'plume-studio',
        models: [] as any[],
        credits: null as PlumeCreditsInfo | null,
      })),
    ]).then(([projData, modelData]) => {
      if (!active) return;
      if (Array.isArray(projData.projects)) {
        setProjects(projData.projects);
      }
      const nextCredits = modelData.credits || projData.credits || null;
      if (nextCredits) setCreditsInfo(nextCredits);

      const normalizedModels = Array.isArray(modelData.models)
        ? modelData.models.map(normalizeServerModel).filter((m): m is AppAiModelOption => Boolean(m))
        : [];
      setAiModels(normalizedModels);

      const hasPaid = nextCredits ? nextCredits.paid > 0 : true;
      const initial = resolveInitialAppAiSelection('plume-studio', normalizedModels, hasPaid);
      if (initial.model) {
        setSelectedModelId(initial.model.model_id || initial.model.id);
        setPowerLevel(initial.powerLevel);
      }
      setLoadingProjects(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const handleSelectModel = useCallback(
    (model: AppAiModelOption, nextPower: AiPowerLevel) => {
      const id = model.model_id || model.id;
      setSelectedModelId(id);
      setPowerLevel(nextPower);
      const starred = getStarredDefaultModel(aiModels);
      saveAppAiSelection('plume-studio', id, nextPower, starred?.model_id || starred?.id || null);
    },
    [aiModels]
  );

  const handleSelectPowerLevel = useCallback(
    (nextPower: AiPowerLevel) => {
      setPowerLevel(nextPower);
      const starred = getStarredDefaultModel(aiModels);
      if (selectedModelId) {
        saveAppAiSelection(
          'plume-studio',
          selectedModelId,
          nextPower,
          starred?.model_id || starred?.id || null
        );
      }
    },
    [aiModels, selectedModelId]
  );

  const handleCreditsUpdated = useCallback((remaining: number | null) => {
    if (remaining === null || remaining === undefined) return;
    setCreditsInfo((prev) => ({
      remaining,
      paid: prev?.paid ?? 0,
      free: prev?.free ?? 0,
    }));
  }, []);

  // --------------------------------------------------------------------------
  // DEBOUNCED D1 CLOUD AUTO-SAVE FOR PROJECT EDITS
  // --------------------------------------------------------------------------
  const scheduleProjectCloudSync = useCallback((projectSnapshot: StudioProject) => {
    const pid = projectSnapshot.id;
    const prevTimer = dirtyProjectTimersRef.current.get(pid);
    if (prevTimer) window.clearTimeout(prevTimer);

    setCloudSyncState('saving');
    const timer = window.setTimeout(async () => {
      dirtyProjectTimersRef.current.delete(pid);
      try {
        await plumeStudioApi.updateProject(pid, {
          title: projectSnapshot.title,
          subtitle: projectSnapshot.subtitle,
          category: projectSnapshot.category,
          pageCount: projectSnapshot.pageCount,
          pinned: projectSnapshot.pinned,
          document: projectSnapshot.document,
          customVersions: projectSnapshot.customVersions,
          activeCustomVersionId: projectSnapshot.activeCustomVersionId,
        });
        setCloudSyncState('saved');
      } catch (err: any) {
        setCloudSyncState('error');
        if (err?.code === 'STORAGE_QUOTA_EXCEEDED') {
          setError(err.message || 'Quota de stockage StudyCloud atteint.');
        }
      }
    }, 850);

    dirtyProjectTimersRef.current.set(pid, timer);
  }, []);

  useEffect(() => {
    const timers = dirtyProjectTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      if (notesTimerRef.current) window.clearTimeout(notesTimerRef.current);
    };
  }, []);

  // Persist workspace light/dark UI preference only (non-user-data UI chrome)
  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_THEME_STORAGE_KEY, workspaceTheme);
    } catch {
      // Ignore storage errors
    }
  }, [workspaceTheme]);

  // --------------------------------------------------------------------------
  // D1 CLOUD SYNC FOR PER-PROJECT PDF REVIEW NOTES
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!activeProjectId) {
      setNotes([]);
      notesHydratedForRef.current = null;
      return;
    }
    let active = true;
    notesHydratedForRef.current = null;
    plumeStudioApi
      .loadNotes(activeProjectId)
      .then((res) => {
        if (!active) return;
        const mapped: UserNote[] = (res.notes || []).map((n) => ({
          id: n.id,
          pdfPage: n.page,
          text: n.text,
          resolved: Boolean(n.resolved),
          createdAt: n.createdAt || new Date().toISOString(),
        }));
        setNotes(mapped);
        notesHydratedForRef.current = activeProjectId;
      })
      .catch(() => {
        if (active) {
          setNotes([]);
          notesHydratedForRef.current = activeProjectId;
        }
      });
    return () => {
      active = false;
    };
  }, [activeProjectId]);

  const persistNotesToCloud = useCallback((projectId: string, nextNotes: UserNote[]) => {
    if (notesTimerRef.current) window.clearTimeout(notesTimerRef.current);
    notesTimerRef.current = window.setTimeout(() => {
      plumeStudioApi
        .saveNotes(
          projectId,
          nextNotes.map((n) => ({
            id: n.id,
            page: n.pdfPage,
            text: n.text,
            resolved: n.resolved,
            createdAt: n.createdAt,
          }))
        )
        .catch(() => {});
    }, 450);
  }, []);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Resizable vertical divider
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      const clamped = Math.max(290, Math.min(540, e.clientX));
      setAssistantWidth(clamped);
    };
    const onMouseUp = () => {
      if (isResizingRef.current) {
        isResizingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const startResize = () => {
    isResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  // --------------------------------------------------------------------------
  // PROJECT LIFECYCLE ACTIONS (100 % CLOUD D1 + R2)
  // --------------------------------------------------------------------------
  const handleOpenProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setCurrentPage(1);
    setActiveCreativeSectionIdx(0);
    setNotesDrawerOpen(false);
    setExpandStage(0);
    setAssistantOpen(true);
    setMobilePane('preview');
    setError(null);
  };

  const handleCreateFromPrompt = async (
    prompt: string,
    category?: Exclude<ProjectCategory, 'pdf'>
  ) => {
    setCreatingProject(true);
    setCreationError(null);
    setCreationErrorCode(null);
    try {
      const data = await plumeStudioApi.generateDoc({
        prompt,
        category,
        modelId: selectedModelId || undefined,
        powerLevel,
      });

      if (data.creditsRemaining !== undefined) {
        handleCreditsUpdated(data.creditsRemaining);
      }

      const now = new Date().toISOString();
      const draftProject: StudioProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: data.document.title,
        subtitle: data.document.subtitle || prompt.slice(0, 90),
        category: data.document.category,
        mode: 'creative',
        pageCount: 1,
        createdAt: now,
        updatedAt: now,
        document: data.document,
        assets: [],
      };
      draftProject.pageCount = estimateCreativePageCount(draftProject);

      const saved = await plumeStudioApi.saveProject(draftProject);
      const persisted = saved.project || draftProject;

      setProjects((prev) => [persisted, ...prev.filter((p) => p.id !== persisted.id)]);
      setActiveProjectId(persisted.id);
      setActiveCreativeSectionIdx(0);
      setExpandStage(0);
      setAssistantOpen(true);
      setMobilePane('preview');
      setCloudSyncState('saved');
    } catch (err: any) {
      setCreationError(err?.message || 'Impossible de créer le document.');
      setCreationErrorCode(err?.code || null);
    } finally {
      setCreatingProject(false);
    }
  };

  const handleCreateFromTemplate = async (template: StudioTemplate) => {
    setCreatingProject(true);
    setCreationError(null);
    setCreationErrorCode(null);
    try {
      const now = new Date().toISOString();
      const doc = template.createDocument();
      const draftProject: StudioProject = {
        id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: doc.title,
        subtitle: doc.subtitle || template.summary,
        category: doc.category,
        mode: 'creative',
        pageCount: 1,
        createdAt: now,
        updatedAt: now,
        document: doc,
        assets: [],
      };
      draftProject.pageCount = estimateCreativePageCount(draftProject);

      const saved = await plumeStudioApi.saveProject(draftProject);
      const persisted = saved.project || draftProject;

      setProjects((prev) => [persisted, ...prev.filter((p) => p.id !== persisted.id)]);
      setActiveProjectId(persisted.id);
      setActiveCreativeSectionIdx(0);
      setNotesDrawerOpen(false);
      setExpandStage(0);
      setAssistantOpen(true);
      setMobilePane('preview');
      setCloudSyncState('saved');
    } catch (err: any) {
      setCreationError(err?.message || 'Impossible de sauvegarder ce modèle dans votre espace cloud.');
      setCreationErrorCode(err?.code || null);
    } finally {
      setCreatingProject(false);
    }
  };

  const handleImportPdfFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isDocx =
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lower.endsWith('.docx');

    if (!isPdf && !isDocx) {
      setCreationError('Veuillez sélectionner un fichier PDF (.pdf) ou Word (.docx).');
      return;
    }

    setImportingFile(true);
    setCreationError(null);
    setCreationErrorCode(null);
    setError(null);

    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const now = new Date().toISOString();

      if (isPdf) {
        const probeTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
        const probeDoc = await probeTask.promise;
        const numPages = probeDoc.numPages;

        const [thumbnailDataUrl, extractedDoc] = await Promise.all([
          renderPdfFirstPageThumbnail(probeDoc),
          extractPdfToEditableDocument(probeDoc, file.name),
        ]);
        probeTask.destroy().catch(() => {});

        const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const editableVersion: ProjectVersion = {
          id: `ver_edit_${Date.now()}`,
          label: 'Version modifiable',
          description: 'Version légère modifiable extraite du PDF importé',
          createdAt: now,
          document: extractedDoc,
        };

        const cleanName = file.name.replace(/\.pdf$/i, '');
        const draftProject: StudioProject = {
          id,
          title: cleanName,
          subtitle: `${file.name} · Modifiable + Original R2`,
          category: 'pdf',
          mode: 'pdf-imported',
          sourceFormat: 'pdf',
          fileName: file.name,
          thumbnailDataUrl,
          pageCount: numPages,
          createdAt: now,
          updatedAt: now,
          customVersions: [editableVersion],
          activeCustomVersionId: editableVersion.id,
        };

        // 1. Save project & editable version in D1
        const saved = await plumeStudioApi.saveProject(draftProject);
        const persisted = saved.project || draftProject;

        // 2. Upload original PDF binary to Cloudflare R2 (quota checked + storage synced)
        try {
          await plumeStudioApi.uploadProjectBinary(persisted.id, file);
        } catch (binErr: any) {
          // Clean up shell project if R2 upload failed (e.g. quota exceeded)
          await plumeStudioApi.deleteProject(persisted.id).catch(() => {});
          throw binErr;
        }

        pdfMemoryCacheRef.current.set(persisted.id, bytes);
        setProjects((prev) => [persisted, ...prev.filter((p) => p.id !== persisted.id)]);
        setActiveProjectId(persisted.id);
        setCurrentPage(1);
        setActiveCreativeSectionIdx(0);
        setNotesDrawerOpen(false);
        setExpandStage(0);
        setAssistantOpen(true);
        setMobilePane('preview');
        setCloudSyncState('saved');
      } else {
        const parsedDoc = await extractDocxToEditableDocument(bytes, file.name);
        const id = `docx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        const editableVersion: ProjectVersion = {
          id: `ver_edit_${Date.now()}`,
          label: 'Version modifiable',
          description: 'Version modifiable issue du document Word importé',
          createdAt: now,
          document: structuredClone(parsedDoc),
        };

        const draftProject: StudioProject = {
          id,
          title: parsedDoc.title || file.name.replace(/\.docx$/i, ''),
          subtitle: `${file.name} · Modifiable + Original R2`,
          category: parsedDoc.category,
          mode: 'creative',
          sourceFormat: 'docx',
          fileName: file.name,
          pageCount: Math.max(1, parsedDoc.sections.length),
          createdAt: now,
          updatedAt: now,
          document: parsedDoc,
          assets: [],
          customVersions: [editableVersion],
          activeCustomVersionId: editableVersion.id,
        };

        const saved = await plumeStudioApi.saveProject(draftProject);
        const persisted = saved.project || draftProject;

        try {
          await plumeStudioApi.uploadProjectBinary(persisted.id, file);
        } catch (binErr: any) {
          await plumeStudioApi.deleteProject(persisted.id).catch(() => {});
          throw binErr;
        }

        setProjects((prev) => [persisted, ...prev.filter((p) => p.id !== persisted.id)]);
        setActiveProjectId(persisted.id);
        setActiveCreativeSectionIdx(0);
        setNotesDrawerOpen(false);
        setExpandStage(0);
        setAssistantOpen(true);
        setMobilePane('preview');
        setCloudSyncState('saved');
      }
    } catch (err: any) {
      const msg =
        err?.message ||
        (isDocx
          ? 'Impossible de lire ce fichier Word (.docx). Vérifiez que le fichier n’est pas corrompu.'
          : 'Impossible de lire ce fichier PDF. Vérifiez qu’il n’est pas protégé par mot de passe.');
      setCreationError(msg);
      setCreationErrorCode(err?.code || null);
      if (activeProjectId) setError(msg);
    } finally {
      setImportingFile(false);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    const prevList = projects;
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    pdfMemoryCacheRef.current.delete(projectId);
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
    }
    try {
      await plumeStudioApi.deleteProject(projectId);
    } catch (err: any) {
      setProjects(prevList);
      setCreationError(err?.message || 'Erreur lors de la suppression cloud du projet.');
    }
  };

  const handleDuplicateProject = async (projectId: string) => {
    const source = projects.find((p) => p.id === projectId);
    if (!source || source.mode !== 'creative' || !source.document) return;
    const now = new Date().toISOString();
    const copy: StudioProject = {
      ...source,
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: `${source.title} (copie)`,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      document: structuredClone(source.document),
      assets: [],
      customVersions: [],
      activeCustomVersionId: null,
    };
    try {
      const saved = await plumeStudioApi.saveProject(copy);
      const persisted = saved.project || copy;
      setProjects((prev) => [persisted, ...prev]);
    } catch (err: any) {
      setCreationError(err?.message || 'Impossible de dupliquer ce projet.');
      setCreationErrorCode(err?.code || null);
    }
  };

  const applyCreativeDocumentDirect = useCallback(
    (nextDoc: CreativeDocument) => {
      if (!activeProjectId) return;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProjectId) return p;
          let updated: StudioProject;
          if (p.activeCustomVersionId && p.customVersions?.length) {
            const nextVersions = p.customVersions.map((v) =>
              v.id === p.activeCustomVersionId ? { ...v, document: nextDoc } : v
            );
            updated = {
              ...p,
              customVersions: nextVersions,
              updatedAt: new Date().toISOString(),
            };
          } else {
            updated = {
              ...p,
              title: nextDoc.title || p.title,
              subtitle: nextDoc.subtitle || p.subtitle,
              category: nextDoc.category,
              updatedAt: new Date().toISOString(),
              document: nextDoc,
            };
            updated.pageCount = estimateCreativePageCount(updated);
          }
          scheduleProjectCloudSync(updated);
          return updated;
        })
      );
    },
    [activeProjectId, scheduleProjectCloudSync]
  );

  const updateActiveCreativeDocument = useCallback(
    (nextDoc: CreativeDocument, coalesceTyping = false) => {
      if (!activeProjectId) return;
      if (activeHistoryKey && activeEditableDocument) {
        let entry = historyMapRef.current.get(activeHistoryKey);
        if (!entry) {
          entry = { past: [], future: [], lastTypedAt: 0 };
          historyMapRef.current.set(activeHistoryKey, entry);
        }
        const now = Date.now();
        const shouldCoalesce =
          coalesceTyping && entry.past.length > 0 && now - entry.lastTypedAt < 650;
        if (!shouldCoalesce) {
          entry.past = [...entry.past.slice(-39), structuredClone(activeEditableDocument)];
        }
        entry.future = [];
        entry.lastTypedAt = coalesceTyping ? now : 0;
        setHistoryTick((t) => t + 1);
      }
      applyCreativeDocumentDirect(nextDoc);
    },
    [activeProjectId, activeHistoryKey, activeEditableDocument, applyCreativeDocumentDirect]
  );

  const handleUndoCreative = useCallback(() => {
    if (!activeHistoryKey || !activeEditableDocument) return;
    const entry = historyMapRef.current.get(activeHistoryKey);
    if (!entry || entry.past.length === 0) return;
    const previousDoc = entry.past[entry.past.length - 1];
    entry.past = entry.past.slice(0, -1);
    entry.future = [...entry.future.slice(-39), structuredClone(activeEditableDocument)];
    entry.lastTypedAt = 0;
    setHistoryTick((t) => t + 1);
    applyCreativeDocumentDirect(previousDoc);
  }, [activeHistoryKey, activeEditableDocument, applyCreativeDocumentDirect]);

  const handleRedoCreative = useCallback(() => {
    if (!activeHistoryKey || !activeEditableDocument) return;
    const entry = historyMapRef.current.get(activeHistoryKey);
    if (!entry || entry.future.length === 0) return;
    const nextDoc = entry.future[entry.future.length - 1];
    entry.future = entry.future.slice(0, -1);
    entry.past = [...entry.past.slice(-39), structuredClone(activeEditableDocument)];
    entry.lastTypedAt = 0;
    setHistoryTick((t) => t + 1);
    applyCreativeDocumentDirect(nextDoc);
  }, [activeHistoryKey, activeEditableDocument, applyCreativeDocumentDirect]);

  useEffect(() => {
    if (!isShowingCreativeView) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-assistant-panel="true"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndoCreative) {
          e.preventDefault();
          handleUndoCreative();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (canRedoCreative) {
          e.preventDefault();
          handleRedoCreative();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isShowingCreativeView, canUndoCreative, canRedoCreative, handleUndoCreative, handleRedoCreative]);

  const handleSelectCustomVersion = useCallback(
    (versionId: string | null) => {
      if (!activeProjectId) return;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProjectId) return p;
          const updated = { ...p, activeCustomVersionId: versionId };
          scheduleProjectCloudSync(updated);
          return updated;
        })
      );
      setActiveCreativeSectionIdx(0);
    },
    [activeProjectId, scheduleProjectCloudSync]
  );

  const handleDeleteCustomVersion = useCallback(
    (versionId: string) => {
      if (!activeProjectId) return;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProjectId) return p;
          const remaining = (p.customVersions ?? []).filter((v) => v.id !== versionId);
          const updated = {
            ...p,
            customVersions: remaining,
            activeCustomVersionId:
              p.activeCustomVersionId === versionId ? null : p.activeCustomVersionId,
            updatedAt: new Date().toISOString(),
          };
          scheduleProjectCloudSync(updated);
          return updated;
        })
      );
    },
    [activeProjectId, scheduleProjectCloudSync]
  );

  const handleVersionCreated = useCallback(
    (newVersion: ProjectVersion) => {
      if (!activeProjectId) return;
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProjectId) return p;
          const updated = {
            ...p,
            customVersions: [...(p.customVersions ?? []), newVersion],
            activeCustomVersionId: newVersion.id,
            updatedAt: new Date().toISOString(),
          };
          scheduleProjectCloudSync(updated);
          return updated;
        })
      );
      setActiveCreativeSectionIdx(0);
      setNotesDrawerOpen(false);
    },
    [activeProjectId, scheduleProjectCloudSync]
  );

  const handleRequestNewVersionFromPopover = useCallback(
    (instruction: string, label?: string) => {
      if (!assistantOpen) setAssistantOpen(true);
      if (expandStage === 2) setExpandStage(1);
      setMobilePane('assistant');
      setPendingVersionRequest({
        id: Date.now(),
        instruction,
        label,
      });
    },
    [assistantOpen, expandStage]
  );

  const handleSendDocumentSelection = useCallback(
    (payload: DocumentSelectionPayload) => {
      if (!assistantOpen) setAssistantOpen(true);
      if (expandStage === 2) setExpandStage(1);
      setMobilePane('assistant');
      setPendingSelection({
        id: Date.now(),
        text: payload.text,
        pageNumber: payload.pageNumber,
        sectionTitle: payload.sectionTitle,
        immediateAction: payload.immediateAction,
      });
    },
    [assistantOpen, expandStage]
  );

  const handleQuickFormatFromPopover = useCallback(
    (target: QuickFormatTarget) => {
      if (!activeEditableDocument) return;
      const sec = activeEditableDocument.sections[target.sectionIndex];
      const blk = sec?.blocks[target.blockIndex];
      if (!blk) return;
      const currentRuns = resolveBlockRuns(blk.text, blk.runs);
      const nextRuns = applyFormatToRange(currentRuns, target.start, target.end, target.patch);
      const nextSections = activeEditableDocument.sections.map((s, sIdx) =>
        sIdx === target.sectionIndex
          ? {
              ...s,
              blocks: s.blocks.map((b, bIdx) =>
                bIdx === target.blockIndex
                  ? { ...b, text: nextRuns.map((r) => r.text).join(''), runs: nextRuns }
                  : b
              ),
            }
          : s
      );
      updateActiveCreativeDocument(
        {
          ...activeEditableDocument,
          sections: nextSections,
        },
        false
      );
    },
    [activeEditableDocument, updateActiveCreativeDocument]
  );

  const handleConvertCurrentPdfToEditable = useCallback(async () => {
    if (!activeProject || !pdfDoc || convertingPdfToEditable) return;

    const existingEditable = activeProject.customVersions?.find(
      (v) => v.label.toLowerCase() === 'version modifiable'
    );
    if (existingEditable) {
      handleSelectCustomVersion(existingEditable.id);
      return;
    }

    setConvertingPdfToEditable(true);
    try {
      const extractedDoc = await extractPdfToEditableDocument(
        pdfDoc,
        activeProject.fileName || `${activeProject.title}.pdf`
      );
      const newVersion: ProjectVersion = {
        id: `ver_edit_${Date.now()}`,
        label: 'Version modifiable',
        description: 'Version légère modifiable extraite du PDF',
        createdAt: new Date().toISOString(),
        document: extractedDoc,
      };
      handleVersionCreated(newVersion);
    } catch {
      setError('Impossible de convertir ce PDF en version modifiable.');
    } finally {
      setConvertingPdfToEditable(false);
    }
  }, [
    activeProject,
    pdfDoc,
    convertingPdfToEditable,
    handleSelectCustomVersion,
    handleVersionCreated,
  ]);

  const handleCycleExpandStage = useCallback(() => {
    setExpandStage((prev) => {
      const next: ExpandStage = prev === 0 ? 1 : prev === 1 ? 2 : 0;
      if (next === 0) setAssistantOpen(true);
      return next;
    });
  }, []);

  const handleToggleTopFullscreen = useCallback(() => {
    if (isAssistantVisible) {
      setAssistantOpen(false);
      setExpandStage(2);
    } else {
      setAssistantOpen(true);
      setExpandStage(0);
    }
  }, [isAssistantVisible]);

  const handleAddAssetToActiveProject = useCallback(
    (asset: StudioAsset) => {
      if (!activeProjectId) return;
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProjectId
            ? { ...p, assets: [asset, ...(p.assets ?? []).filter((a) => a.id !== asset.id)], updatedAt: new Date().toISOString() }
            : p
        )
      );
    },
    [activeProjectId]
  );

  const handleUploadAssetFileToCloud = useCallback(
    async (file: File): Promise<StudioAsset | null> => {
      if (!activeProjectId) return null;
      try {
        setCloudSyncState('saving');
        const res = await plumeStudioApi.uploadProjectAsset(activeProjectId, file, '16:9', file.name);
        if (res.asset) {
          handleAddAssetToActiveProject(res.asset);
          setCloudSyncState('saved');
          return res.asset;
        }
        return null;
      } catch (err: any) {
        setCloudSyncState('error');
        setError(err?.message || 'Impossible de téléverser cette image dans le cloud.');
        return null;
      }
    },
    [activeProjectId, handleAddAssetToActiveProject]
  );

  const handleApplyAssetToCover = useCallback(
    (dataUrl: string) => {
      if (!activeEditableDocument) return;
      updateActiveCreativeDocument({
        ...activeEditableDocument,
        showCover: activeEditableDocument.category === 'certificat' ? false : true,
        coverImageUrl: dataUrl,
      });
    },
    [activeEditableDocument, updateActiveCreativeDocument]
  );

  const handleInsertAssetInSection = useCallback(
    (sectionIdx: number, dataUrl: string, caption: string) => {
      if (!activeEditableDocument) return;
      const targetIdx = Math.max(
        0,
        Math.min(sectionIdx, activeEditableDocument.sections.length - 1)
      );
      const nextSections = activeEditableDocument.sections.map((sec, idx) =>
        idx === targetIdx
          ? {
              ...sec,
              blocks: [
                ...sec.blocks,
                {
                  id: `blk-img-${Date.now()}`,
                  type: 'image' as const,
                  imageUrl: dataUrl,
                  caption,
                },
              ],
            }
          : sec
      );
      updateActiveCreativeDocument({
        ...activeEditableDocument,
        sections: nextSections,
      });
    },
    [activeEditableDocument, updateActiveCreativeDocument]
  );

  // --------------------------------------------------------------------------
  // PDF LOADING ENGINE FROM CLOUDFLARE R2 (MULTI-DEVICE SYNCED)
  // --------------------------------------------------------------------------
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const loadRequestIdRef = useRef(0);

  const loadPdfDocument = useCallback(async () => {
    if (!activeProject || !isPdfProject) return;
    const requestId = ++loadRequestIdRef.current;

    setLoadingPdf(true);
    setError(null);
    setPdfDoc(null);
    setSearchMatches([]);
    setActiveMatchIdx(0);
    pageTextCacheRef.current.clear();
    rawPageTextCacheRef.current.clear();

    const prevTask = loadingTaskRef.current;
    loadingTaskRef.current = null;
    if (prevTask) {
      queueMicrotask(() => {
        prevTask.destroy().catch(() => {});
      });
    }

    try {
      let bytes = pdfMemoryCacheRef.current.get(activeProject.id) || null;
      if (!bytes) {
        bytes = await plumeStudioApi.downloadProjectBinary(activeProject.id);
        if (bytes) {
          pdfMemoryCacheRef.current.set(activeProject.id, bytes);
        }
      }
      if (!bytes) {
        throw new Error('Fichier PDF original introuvable dans votre espace cloud. Réimportez-le.');
      }

      if (requestId !== loadRequestIdRef.current) return;
      setPdfBytes(bytes);

      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
      loadingTaskRef.current = loadingTask;
      const loadedDoc = await loadingTask.promise;

      if (requestId !== loadRequestIdRef.current) {
        loadingTask.destroy().catch(() => {});
        return;
      }

      setPdfDoc(loadedDoc);
      setTotalPages(loadedDoc.numPages);
      setCurrentPage((prev) => Math.max(1, Math.min(prev, loadedDoc.numPages)));
      setLoadingPdf(false);
    } catch (err: unknown) {
      if (requestId !== loadRequestIdRef.current) return;
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Transport destroyed') || msg.includes('Worker was destroyed')) return;
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement du PDF.');
      setLoadingPdf(false);
    }
  }, [activeProject, isPdfProject]);

  useEffect(() => {
    if (isPdfProject) {
      loadPdfDocument();
    }
    return () => {
      loadRequestIdRef.current += 1;
      const task = loadingTaskRef.current;
      loadingTaskRef.current = null;
      if (task) {
        queueMicrotask(() => {
          task.destroy().catch(() => {});
        });
      }
    };
  }, [isPdfProject, loadPdfDocument]);

  const goToPage = useCallback(
    (targetPage: number) => {
      if (isShowingCreativeView && activeEditableDocument) {
        const idx = Math.max(
          0,
          Math.min(activeEditableDocument.sections.length - 1, targetPage - 1)
        );
        setActiveCreativeSectionIdx(idx);
        return;
      }
      const clamped = Math.max(1, Math.min(totalPages, targetPage));
      setCurrentPage(clamped);

      if (viewMode === 'continuous') {
        const el = pageElementsRef.current.get(clamped);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (viewportRef.current) {
        viewportRef.current.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [isShowingCreativeView, activeEditableDocument, totalPages, viewMode]
  );

  const handleFitWidth = useCallback(() => {
    const container = viewportRef.current;
    if (!container) return;
    const availableWidth = Math.max(300, container.clientWidth - 56);
    const idealScale = Math.min(1.65, Math.max(0.55, availableWidth / basePageWidthRef.current));
    setScale(Number(idealScale.toFixed(2)));
  }, []);

  useEffect(() => {
    if (isPdfProject && !isShowingCreativeView && !loadingPdf && pdfDoc) {
      const timer = window.setTimeout(() => {
        const container = viewportRef.current;
        if (container) {
          const availableWidth = container.clientWidth - 56;
          if (availableWidth > 280) {
            const maxCap = expandStage === 2 ? 1.55 : expandStage === 1 ? 1.38 : 1.18;
            const initial = Math.min(maxCap, Math.max(0.62, availableWidth / basePageWidthRef.current));
            setScale(Number(initial.toFixed(2)));
          }
        }
      }, 70);
      return () => window.clearTimeout(timer);
    }
  }, [isPdfProject, isShowingCreativeView, loadingPdf, pdfDoc, assistantOpen, expandStage]);

  useEffect(() => {
    if (!isPdfProject || isShowingCreativeView) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        if (viewMode === 'single') {
          e.preventDefault();
          goToPage(currentPage + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        if (viewMode === 'single') {
          e.preventDefault();
          goToPage(currentPage - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPdfProject, isShowingCreativeView, currentPage, goToPage, viewMode]);

  const getCurrentPageText = useCallback(async (): Promise<string> => {
    if (isShowingCreativeView && activeEditableDocument) {
      const doc = activeEditableDocument;
      const idx = Math.max(0, Math.min(activeCreativeSectionIdx, doc.sections.length - 1));
      const sec = doc.sections[idx];
      if (!sec) return `${doc.title}\n${doc.subtitle}`;
      const lines = [sec.title];
      for (const b of sec.blocks) {
        if (b.text) lines.push(b.speaker ? `${b.speaker}: ${b.text}` : b.text);
        if (b.items) lines.push(b.items.map((i) => `- ${i}`).join('\n'));
        if (b.table) {
          lines.push(b.table.headers.join(' | '));
          b.table.rows.forEach((r) => lines.push(r.join(' | ')));
        }
      }
      return lines.join('\n');
    }

    if (!pdfDoc) return '';
    const pageNum = Math.min(currentPage, pdfDoc.numPages);
    const cached = rawPageTextCacheRef.current.get(pageNum);
    if (cached !== undefined) return cached;

    try {
      const page = await pdfDoc.getPage(pageNum);
      const content = await page.getTextContent();
      const raw = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      rawPageTextCacheRef.current.set(pageNum, raw);
      return raw;
    } catch {
      return '';
    }
  }, [isShowingCreativeView, activeEditableDocument, activeCreativeSectionIdx, pdfDoc, currentPage]);

  const captureCurrentPageImage = useCallback(async (): Promise<PendingImageAttachment | null> => {
    if (!pdfDoc) return null;
    const pageNum = Math.min(currentPage, pdfDoc.numPages);
    try {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.4 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return null;

      return {
        mimeType: 'image/jpeg',
        data: dataUrl.slice(commaIdx + 1),
        previewUrl: dataUrl,
        label: `Capture Page ${pageNum}`,
      };
    } catch {
      return null;
    }
  }, [pdfDoc, currentPage]);

  const runSearch = useCallback(
    async (query: string) => {
      const normalized = query.trim().toLowerCase();
      if (!normalized || !pdfDoc) {
        setSearchMatches([]);
        setActiveMatchIdx(0);
        return;
      }

      setSearching(true);
      const found: number[] = [];

      try {
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (pdfDoc.loadingTask.destroyed) return;
          let text = pageTextCacheRef.current.get(p);
          if (text === undefined) {
            const page = await pdfDoc.getPage(p);
            if (pdfDoc.loadingTask.destroyed) return;
            const content = await page.getTextContent();
            text = content.items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ')
              .toLowerCase();
            pageTextCacheRef.current.set(p, text);
          }
          if (text.includes(normalized)) found.push(p);
        }

        if (pdfDoc.loadingTask.destroyed) return;
        setSearchMatches(found);
        setActiveMatchIdx(0);
        if (found.length > 0) goToPage(found[0]);
      } finally {
        setSearching(false);
      }
    },
    [pdfDoc, goToPage]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(searchQuery);
  };

  const stepSearchMatch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(nextIdx);
    goToPage(searchMatches[nextIdx]);
  };

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) goToPage(parsed);
    else setPageInput(String(currentPage));
  };

  const handleAddNote = useCallback(
    (page: number, text: string) => {
      if (!activeProjectId) return;
      setNotes((prev) => {
        const next: UserNote[] = [
          {
            id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            pdfPage: page,
            text,
            createdAt: new Date().toISOString(),
            resolved: false,
          },
          ...prev,
        ];
        if (notesHydratedForRef.current === activeProjectId) {
          persistNotesToCloud(activeProjectId, next);
        }
        return next;
      });
    },
    [activeProjectId, persistNotesToCloud]
  );

  const handleToggleResolveNote = useCallback(
    (id: string) => {
      if (!activeProjectId) return;
      setNotes((prev) => {
        const next = prev.map((note) =>
          note.id === id ? { ...note, resolved: !note.resolved } : note
        );
        if (notesHydratedForRef.current === activeProjectId) {
          persistNotesToCloud(activeProjectId, next);
        }
        return next;
      });
    },
    [activeProjectId, persistNotesToCloud]
  );

  const handleDeleteNote = useCallback(
    (id: string) => {
      if (!activeProjectId) return;
      setNotes((prev) => {
        const next = prev.filter((note) => note.id !== id);
        if (notesHydratedForRef.current === activeProjectId) {
          persistNotesToCloud(activeProjectId, next);
        }
        return next;
      });
    },
    [activeProjectId, persistNotesToCloud]
  );

  const handleDownloadPdf = () => {
    if (!pdfBytes || !activeProject) return;
    const filename = activeProject.fileName || `${activeProject.title}.pdf`;
    triggerPdfDownload(pdfBytes, filename);
  };

  const activeSections: ReportSection[] = useMemo(() => {
    return Array.from({ length: totalPages }, (_, i) => ({
      id: `custom-p-${i + 1}`,
      title: `Page ${i + 1}`,
      pdfPage: i + 1,
      level: 0 as const,
    }));
  }, [totalPages]);

  const getSectionTitleForPdfPage = useCallback(
    (pageNum: number): string => {
      let matched = `Page ${pageNum}`;
      for (const sec of activeSections) {
        if (sec.pdfPage <= pageNum) matched = sec.title;
        else break;
      }
      return matched;
    },
    [activeSections]
  );

  const getDocumentOutline = useCallback(() => {
    if (!activeProject) return '';
    if (isShowingCreativeView && activeEditableDocument) {
      return activeEditableDocument.sections
        .map((s, idx) => `Page ${idx + 1} : ${s.title}`)
        .join('\n');
    }
    return `${activeProject.title} (${totalPages} pages PDF)`;
  }, [activeProject, isShowingCreativeView, activeEditableDocument, totalPages]);

  const handlePageDimensions = useCallback((dims: { width: number; height: number }) => {
    basePageWidthRef.current = dims.width;
  }, []);

  const handleVisibleInContinuous = useCallback(
    (pageNumber: number) => {
      if (viewMode === 'continuous') setCurrentPage(pageNumber);
    },
    [viewMode]
  );

  const openNotesCount = useMemo(() => notes.filter((n) => !n.resolved).length, [notes]);
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, i) => i + 1),
    [totalPages]
  );

  // --- VIEW 1: PLUME STUDIO HOME HUB ---
  if (!activeProject) {
    return (
      <div className="plume-studio-root h-full w-full overflow-hidden">
        <HomeScreen
          projects={projects}
          loadingProjects={loadingProjects}
          creating={creatingProject}
          importingFile={importingFile}
          creationError={creationError}
          creationErrorCode={creationErrorCode}
          onClearError={() => {
            setCreationError(null);
            setCreationErrorCode(null);
          }}
          onOpenProject={handleOpenProject}
          onCreateFromPrompt={handleCreateFromPrompt}
          onCreateFromTemplate={handleCreateFromTemplate}
          onImportPdfFile={handleImportPdfFile}
          onDeleteProject={handleDeleteProject}
          onDuplicateProject={handleDuplicateProject}
          aiModels={aiModels}
          selectedModelId={selectedModelId}
          powerLevel={powerLevel}
          onSelectModel={handleSelectModel}
          onSelectPowerLevel={handleSelectPowerLevel}
          creditsInfo={creditsInfo}
          onOpenPricing={onOpenPricing}
          userName={user?.fullName || user?.name}
          userEmail={user?.email}
          onBack={onBack}
        />
      </div>
    );
  }

  // --- VIEW 2: SPLIT-SCREEN STUDIO WORKSPACE ---
  const studioPageCount =
    isShowingCreativeView && activeEditableDocument
      ? activeEditableDocument.sections.length
      : totalPages;
  const studioCurrentPage = isShowingCreativeView
    ? Math.max(1, activeCreativeSectionIdx + 1)
    : currentPage;

  const customVersions = activeProject.customVersions ?? [];

  const versionTabActiveClass = isLight
    ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
    : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]';

  const versionTabIdleClass = isLight
    ? 'text-slate-600 hover:text-slate-950'
    : 'text-zinc-400 hover:text-zinc-100';

  const versionStrip = (
    <div
      className={`flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg border ${
        isLight
          ? 'bg-slate-200/75 border-slate-200'
          : 'bg-[#090C12] border-white/[0.08]'
      }`}
    >
      <button
        type="button"
        onClick={() => handleSelectCustomVersion(null)}
        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap ${
          !activeCustomVersion ? versionTabActiveClass : versionTabIdleClass
        }`}
      >
        {activeProject.mode === 'creative' ? 'Originale' : 'Original PDF'}
      </button>

      {customVersions.map((ver) => {
        const isActive = activeCustomVersion?.id === ver.id;
        return (
          <div
            key={ver.id}
            className={`group inline-flex items-center rounded-md transition-all ${
              isActive
                ? isLight
                  ? 'bg-white text-sky-700 border border-slate-200 shadow-xs'
                  : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-cyan-200 border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                : versionTabIdleClass
            }`}
          >
            <button
              type="button"
              onClick={() => handleSelectCustomVersion(ver.id)}
              title={ver.description}
              className="pl-2.5 pr-1 py-1 text-xs font-medium whitespace-nowrap max-w-[140px] truncate"
            >
              {ver.label}
            </button>
            <button
              type="button"
              onClick={() => handleDeleteCustomVersion(ver.id)}
              title="Supprimer cette version"
              aria-label={`Supprimer la version ${ver.label}`}
              className={`pr-1.5 pl-0.5 py-1 opacity-60 hover:opacity-100 transition-opacity ${
                isLight ? 'hover:text-red-600' : 'hover:text-red-400'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}

      <VersionCreatePopover
        theme={workspaceTheme}
        busy={versionCreating}
        onSubmitVersion={handleRequestNewVersionFromPopover}
      />
    </div>
  );

  const pdfPaperShadowClass = isLight
    ? 'shadow-[0_14px_38px_rgba(15,23,42,0.12),0_0_0_1px_rgba(15,23,42,0.08)]'
    : 'shadow-[0_24px_64px_rgba(0,0,0,0.8),0_0_0_1px_rgba(255,255,255,0.12)]';

  return (
    <div
      className={`plume-studio-root h-full w-full p-1.5 sm:p-2 flex flex-col overflow-hidden transition-colors ${
        isLight ? 'bg-slate-200/80 text-slate-900' : 'bg-[#080A0F] text-[#E6E9F0]'
      }`}
    >
      <input
        ref={pdfUploadInputRef}
        type="file"
        accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) handleImportPdfFile(file);
        }}
        className="hidden"
      />

      <div
        className={`flex-1 min-h-0 rounded-[20px] border flex flex-col overflow-hidden relative transition-colors ${
          isLight
            ? 'bg-slate-100 border-slate-300/80 shadow-[0_18px_48px_rgba(15,23,42,0.12)]'
            : 'bg-[#0E1118] border-white/[0.08] shadow-[0_28px_80px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.09)]'
        }`}
      >
        {!isLight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[180px] z-0"
            style={{
              background:
                'radial-gradient(ellipse 62% 55% at 54% -25%, rgba(28, 178, 198, 0.22) 0%, rgba(16, 128, 154, 0.08) 45%, transparent 78%), radial-gradient(ellipse 46% 45% at 88% -20%, rgba(164, 158, 72, 0.14) 0%, rgba(112, 124, 58, 0.04) 48%, transparent 75%)',
            }}
          />
        )}

        {/* Top Studio Header Bar */}
        <div
          className={`relative z-20 h-12 shrink-0 backdrop-blur-md border-b px-3 flex items-center justify-between gap-3 transition-colors ${
            isLight ? 'bg-white/95 border-slate-200' : 'bg-[#0C0F16]/85 border-white/[0.08]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setExpandStage(0);
                setActiveProjectId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                isLight
                  ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800 hover:text-slate-950 shadow-xs'
                  : 'bg-gradient-to-b from-[#1A202D] to-[#121620] hover:from-[#222939] hover:to-[#171C28] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_12px_rgba(0,0,0,0.45)] text-zinc-100 hover:text-white'
              }`}
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              <span>Plume</span>
            </button>

            <div
              className={`flex lg:hidden items-center p-0.5 rounded-xl border ml-1 ${
                isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#090C12] border-white/[0.08]'
              }`}
            >
              <button
                type="button"
                onClick={() => setMobilePane('assistant')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all whitespace-nowrap ${
                  mobilePane === 'assistant'
                    ? isLight
                      ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                      : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.10]'
                    : isLight
                      ? 'text-slate-600 hover:text-slate-900'
                      : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Assistant</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all whitespace-nowrap ${
                  mobilePane === 'preview'
                    ? isLight
                      ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                      : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.10]'
                    : isLight
                      ? 'text-slate-600 hover:text-slate-900'
                      : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Aperçu</span>
              </button>
            </div>
          </div>

          <div className="hidden sm:flex items-center justify-center gap-2 min-w-0 flex-1">
            <span
              className={`text-[13.5px] font-semibold tracking-tight truncate ${
                isLight ? 'text-slate-900' : 'text-white'
              }`}
            >
              {activeProject.title}
            </span>
            <span
              title={
                cloudSyncState === 'saving'
                  ? 'Sauvegarde dans votre espace cloud StudyCloud…'
                  : cloudSyncState === 'error'
                    ? 'Erreur de synchronisation cloud'
                    : 'Synchronisé dans votre espace cloud StudyCloud'
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 ${
                cloudSyncState === 'error'
                  ? 'bg-red-500/15 border-red-500/30 text-red-400'
                  : isLight
                    ? 'bg-slate-100 border-slate-200 text-slate-600'
                    : 'bg-white/[0.04] border-white/[0.08] text-zinc-400'
              }`}
            >
              {cloudSyncState === 'saving' ? (
                <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />
              ) : cloudSyncState === 'error' ? (
                <CloudOff className="w-3 h-3 text-red-400" />
              ) : (
                <Cloud className="w-3 h-3 text-emerald-400" />
              )}
              <span className="hidden md:inline">
                {cloudSyncState === 'saving'
                  ? 'Sync…'
                  : cloudSyncState === 'error'
                    ? 'Hors sync'
                    : 'Cloud'}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {creditsInfo?.remaining !== null && creditsInfo?.remaining !== undefined && (
              <button
                type="button"
                onClick={() => onOpenPricing?.('ai')}
                title="Crédits IA StudyCloud — Cliquer pour recharger"
                className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold tabular-nums transition-colors ${
                  isLight
                    ? 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                    : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-400/25 text-amber-200'
                }`}
              >
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>{creditsInfo.remaining.toLocaleString('fr-FR')} cr.</span>
              </button>
            )}
            <button
              type="button"
              disabled={importingFile}
              onClick={() => pdfUploadInputRef.current?.click()}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-medium transition-all whitespace-nowrap shrink-0 disabled:opacity-50 ${
                isLight
                  ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800 hover:text-slate-950 shadow-xs'
                  : 'bg-gradient-to-b from-[#1A202D] to-[#121620] hover:from-[#222939] hover:to-[#171C28] border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_12px_rgba(0,0,0,0.45)] text-zinc-100 hover:text-white'
              }`}
            >
              {importingFile ? (
                <Loader2 className={`w-3.5 h-3.5 animate-spin ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              ) : (
                <Upload className={`w-3.5 h-3.5 ${isLight ? 'text-slate-600' : 'text-zinc-300'}`} />
              )}
              <span className="hidden xs:inline">{importingFile ? 'Traitement…' : 'Importer'}</span>
            </button>
            <button
              type="button"
              onClick={handleToggleTopFullscreen}
              className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 hover:text-slate-950'
                  : 'bg-white/[0.05] hover:bg-white/[0.10] border-white/[0.09] text-zinc-300 hover:text-white'
              }`}
            >
              {isAssistantVisible ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Plein écran</span>
                </>
              ) : (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Assistant</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Main Split-Screen Body */}
        <div className="relative z-10 flex-1 flex min-h-0 overflow-hidden">
          {isAssistantVisible && (
            <div
              data-assistant-panel="true"
              style={{ '--assistant-w': `${assistantWidth}px` } as CSSProperties}
              className={`${
                mobilePane === 'assistant' ? 'flex w-full' : 'hidden'
              } lg:flex lg:w-[var(--assistant-w)] lg:shrink-0 flex-col h-full min-h-0 border-r transition-colors ${
                isLight
                  ? 'bg-white border-slate-200'
                  : 'bg-[#0B0E14]/90 border-white/[0.08]'
              }`}
            >
              <AssistantPanel
                mode={isShowingCreativeView ? 'creative' : 'pdf'}
                theme={workspaceTheme}
                documentId={activeProject.id}
                documentTitle={activeProject.title}
                currentPage={studioCurrentPage}
                totalPages={studioPageCount}
                getCurrentPageText={getCurrentPageText}
                getDocumentOutline={getDocumentOutline}
                captureCurrentPageImage={
                  isPdfProject && !isShowingCreativeView ? captureCurrentPageImage : undefined
                }
                onJumpToPage={(page) => {
                  goToPage(page);
                  setMobilePane('preview');
                }}
                onAddNoteFromAssistant={
                  isPdfProject && !isShowingCreativeView
                    ? (page, text) => {
                        handleAddNote(page, text);
                        setNotesDrawerOpen(true);
                      }
                    : undefined
                }
                creativeDocument={activeEditableDocument}
                onApplyCreativeDocument={updateActiveCreativeDocument}
                onSaveGeneratedAsset={handleAddAssetToActiveProject}
                onApplyVisualToCover={handleApplyAssetToCover}
                onInsertVisualInCurrentSection={(dataUrl, caption) =>
                  handleInsertAssetInSection(
                    Math.max(0, activeCreativeSectionIdx),
                    dataUrl,
                    caption
                  )
                }
                pendingVersionRequest={pendingVersionRequest}
                onConsumePendingVersionRequest={() => setPendingVersionRequest(null)}
                onCreateVersionReady={handleVersionCreated}
                onVersionCreatingChange={setVersionCreating}
                pendingSelection={pendingSelection}
                onConsumePendingSelection={() => setPendingSelection(null)}
                aiModels={aiModels}
                selectedModelId={selectedModelId}
                powerLevel={powerLevel}
                onSelectModel={handleSelectModel}
                onSelectPowerLevel={handleSelectPowerLevel}
                creditsInfo={creditsInfo}
                onCreditsUpdated={handleCreditsUpdated}
                onOpenPricing={onOpenPricing}
              />
            </div>
          )}

          {isAssistantVisible && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionner le panneau assistant"
              onMouseDown={startResize}
              className={`hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center group transition-colors ${
                isLight
                  ? 'bg-slate-200/80 hover:bg-sky-200'
                  : 'bg-[#0A0D13] hover:bg-cyan-400/20'
              }`}
            >
              <div
                className={`w-[2px] h-10 rounded-full transition-colors ${
                  isLight
                    ? 'bg-slate-400/50 group-hover:bg-sky-600'
                    : 'bg-white/15 group-hover:bg-cyan-300'
                }`}
              />
            </div>
          )}

          {/* RIGHT PANE — Preview Chrome + Document Workspace Shell */}
          <div
            className={`${
              mobilePane === 'preview' ? 'flex' : 'hidden'
            } lg:flex flex-1 flex-col min-w-0 min-h-0 p-2 sm:p-2.5 transition-colors ${
              isLight ? 'bg-slate-100' : 'bg-[#0A0D13]/70'
            }`}
          >
            <div className="h-9 px-1 mb-2 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <div
                  className={`flex items-center gap-1 p-0.5 rounded-xl border ${
                    isLight
                      ? 'bg-slate-200/75 border-slate-200'
                      : 'bg-[#090C12] border-white/[0.08]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setNotesDrawerOpen(false)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                      !notesDrawerOpen
                        ? isLight
                          ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                          : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : isLight
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    <Eye className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
                    <span>Aperçu</span>
                  </button>
                  {isPdfProject && !isShowingCreativeView && (
                    <button
                      type="button"
                      onClick={() => setNotesDrawerOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                        notesDrawerOpen
                          ? isLight
                            ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                            : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                          : isLight
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Notes{openNotesCount > 0 ? ` (${openNotesCount})` : ''}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setWorkspaceTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                  }
                  title={isLight ? 'Passer en mode sombre' : 'Passer en mode clair'}
                  aria-label={isLight ? 'Passer en mode sombre' : 'Passer en mode clair'}
                  className={`inline-flex items-center gap-1 p-1 rounded-xl border transition-all shrink-0 ${
                    isLight
                      ? 'bg-white border-slate-200 shadow-xs hover:border-slate-300'
                      : 'bg-[#090C12] border-white/[0.09] hover:border-white/[0.18]'
                  }`}
                >
                  <span
                    className={`p-1 rounded-lg transition-all ${
                      !isLight
                        ? 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-cyan-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-slate-400'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                  </span>
                  <span
                    className={`p-1 rounded-lg transition-all ${
                      isLight ? 'bg-amber-100 text-amber-600 shadow-xs' : 'text-zinc-500'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>

              <div
                className={`flex items-center gap-1.5 shrink-0 ${
                  isLight ? 'text-slate-600' : 'text-zinc-400'
                }`}
              >
                <span
                  className={`hidden sm:inline text-[11px] font-mono tabular-nums pr-1.5 ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}
                >
                  {isShowingCreativeView && activeEditableDocument
                    ? `${activeEditableDocument.sections.length + (activeEditableDocument.showCover && activeEditableDocument.category !== 'certificat' ? 1 : 0)} p.`
                    : `${totalPages} pages`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (isPdfProject && !isShowingCreativeView) {
                      loadPdfDocument();
                    }
                  }}
                  title="Recharger l’aperçu"
                  aria-label="Recharger l’aperçu"
                  className={`p-1.5 rounded-full border transition-colors ${
                    isLight
                      ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 shadow-xs'
                      : 'bg-white/[0.04] hover:bg-white/[0.10] border-white/[0.08] text-zinc-300 hover:text-white'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCycleExpandStage}
                  title={
                    expandStage === 0
                      ? 'Agrandir le document (1/2 : masque la navigation)'
                      : expandStage === 1
                        ? 'Agrandir au maximum (2/2 : masque aussi l’assistant)'
                        : 'Revenir à l’affichage normal'
                  }
                  aria-label="Changer la taille d’affichage"
                  className={`inline-flex items-center gap-1 p-1.5 rounded-lg border transition-all ${
                    expandStage > 0
                      ? isLight
                        ? 'bg-sky-50 border-sky-300 text-sky-700 shadow-xs'
                        : 'bg-cyan-400/15 border-cyan-300/35 text-cyan-200'
                      : isLight
                        ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 shadow-xs'
                        : 'bg-white/[0.04] hover:bg-white/[0.10] border-white/[0.08] text-zinc-300 hover:text-white'
                  }`}
                >
                  {expandStage === 2 ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                  {expandStage > 0 && (
                    <span className="text-[10px] font-mono font-semibold leading-none pr-0.5">
                      {expandStage}/2
                    </span>
                  )}
                </button>
              </div>
            </div>

            <div
              ref={documentStageRef}
              className={`flex-1 min-h-0 rounded-[18px] overflow-hidden border flex flex-col relative transition-colors ${
                isLight
                  ? 'bg-white text-slate-900 border-slate-200 shadow-[0_12px_32px_rgba(15,23,42,0.08)]'
                  : 'bg-[#0F131B] text-[#E6E9F0] border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_20px_50px_rgba(0,0,0,0.65)]'
              }`}
            >
              <DocumentSelectionPopover
                theme={workspaceTheme}
                containerRef={documentStageRef}
                fallbackPageNumber={studioCurrentPage}
                onSendSelection={handleSendDocumentSelection}
                onQuickFormat={isShowingCreativeView ? handleQuickFormatFromPopover : undefined}
              />

              {isShowingCreativeView && activeEditableDocument ? (
                <CreativeDocumentWorkspace
                  theme={workspaceTheme}
                  hideNavigation={hideInternalNavigation}
                  versionBar={versionStrip}
                  canUndo={canUndoCreative}
                  canRedo={canRedoCreative}
                  onUndo={handleUndoCreative}
                  onRedo={handleRedoCreative}
                  document={activeEditableDocument}
                  assets={activeProject.assets ?? []}
                  activeSectionIndex={activeCreativeSectionIdx}
                  onSelectSection={setActiveCreativeSectionIdx}
                  onChangeDocument={updateActiveCreativeDocument}
                  onUploadAsset={handleAddAssetToActiveProject}
                  onUploadAssetFile={handleUploadAssetFileToCloud}
                  onApplyAssetToCover={handleApplyAssetToCover}
                  onInsertAssetInSection={handleInsertAssetInSection}
                />
              ) : (
                <>
                  <header
                    className={`h-13 shrink-0 border-b px-3.5 lg:px-4 flex items-center justify-between gap-3 transition-colors ${
                      isLight
                        ? 'bg-white border-slate-200'
                        : 'bg-[#121722]/95 border-white/[0.08]'
                    }`}
                  >
                    <span
                      className={`text-sm font-bold tracking-tight whitespace-nowrap shrink-0 truncate max-w-[220px] ${
                        isLight ? 'text-slate-900' : 'text-white'
                      }`}
                    >
                      {activeProject.title}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleConvertCurrentPdfToEditable}
                        disabled={!pdfDoc || convertingPdfToEditable}
                        title="Ouvrir une version légère modifiable tout en conservant le PDF original"
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border disabled:opacity-45 transition-all whitespace-nowrap shrink-0 ${
                          isLight
                            ? 'text-sky-800 bg-sky-50 hover:bg-sky-100 border-sky-200 shadow-xs'
                            : 'text-cyan-100 bg-cyan-400/15 hover:bg-cyan-400/25 border-cyan-300/35'
                        }`}
                      >
                        {convertingPdfToEditable ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <PenLine className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{convertingPdfToEditable ? 'Conversion…' : 'Modifier le texte'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPdf}
                        disabled={!pdfBytes}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-xl disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 ${
                          isLight
                            ? 'text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 shadow-xs'
                            : 'text-[#0B0E14] bg-white hover:bg-zinc-100 shadow-[0_6px_18px_rgba(255,255,255,0.16)]'
                        }`}
                      >
                        <PdfFileIcon className="w-4 h-4 shrink-0" />
                        <span>Télécharger le PDF</span>
                      </button>
                    </div>
                  </header>

                  <div className="flex-1 flex min-h-0 relative">
                    {!hideInternalNavigation && (
                      <div className="hidden md:flex h-full">
                        <NavigationSidebar
                          theme={workspaceTheme}
                          pdfDoc={loadingPdf ? null : pdfDoc}
                          totalPages={totalPages}
                          currentPage={currentPage}
                          sections={activeSections}
                          onSelectPage={goToPage}
                          notes={notes}
                          activeTab={sidebarTab}
                          onTabChange={setSidebarTab}
                        />
                      </div>
                    )}

                    {mobileNavOpen && (
                      <div
                        className={`absolute inset-0 z-40 ${
                          hideInternalNavigation ? 'flex' : 'md:hidden flex'
                        }`}
                      >
                        <div className="relative z-10 h-full shadow-2xl">
                          <NavigationSidebar
                            theme={workspaceTheme}
                            pdfDoc={loadingPdf ? null : pdfDoc}
                            totalPages={totalPages}
                            currentPage={currentPage}
                            sections={activeSections}
                            onSelectPage={goToPage}
                            notes={notes}
                            activeTab={sidebarTab}
                            onTabChange={setSidebarTab}
                            onCloseMobile={() => setMobileNavOpen(false)}
                          />
                        </div>
                        <button
                          type="button"
                          aria-label="Fermer le panneau"
                          onClick={() => setMobileNavOpen(false)}
                          className={`flex-1 backdrop-blur-xs ${
                            isLight ? 'bg-slate-900/25' : 'bg-black/60'
                          }`}
                        />
                      </div>
                    )}

                    <main
                      className={`flex-1 flex flex-col min-w-0 min-h-0 ${
                        isLight ? 'bg-slate-100' : 'bg-[#0A0D13]'
                      }`}
                    >
                      <div
                        className={`shrink-0 border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-200'
                            : 'bg-[#0F141E] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setMobileNavOpen(true)}
                            aria-label="Ouvrir le sommaire"
                            className={`${
                              hideInternalNavigation ? 'inline-flex' : 'md:hidden inline-flex'
                            } items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                              isLight
                                ? 'text-slate-700 bg-white border-slate-200 hover:bg-slate-100'
                                : 'text-zinc-200 bg-white/[0.06] border-white/[0.09] hover:bg-white/[0.11]'
                            }`}
                          >
                            <PanelLeft className="w-3.5 h-3.5" />
                            <span>Pages</span>
                          </button>

                          <div
                            className={`flex items-center border rounded-lg ${
                              isLight
                                ? 'border-slate-200 bg-white'
                                : 'border-white/[0.10] bg-[#141924]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => goToPage(currentPage - 1)}
                              disabled={currentPage <= 1}
                              aria-label="Page précédente"
                              className={`p-1.5 disabled:opacity-30 transition-colors ${
                                isLight
                                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                              }`}
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <form
                              onSubmit={handlePageInputSubmit}
                              className={`flex items-center px-1.5 border-x text-xs ${
                                isLight ? 'border-slate-200' : 'border-white/[0.08]'
                              }`}
                            >
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label="Numéro de page PDF"
                                value={pageInput}
                                onChange={(e) => setPageInput(e.target.value)}
                                onBlur={() => {
                                  const parsed = parseInt(pageInput, 10);
                                  if (!Number.isNaN(parsed) && parsed !== currentPage) {
                                    goToPage(parsed);
                                  } else {
                                    setPageInput(String(currentPage));
                                  }
                                }}
                                className={`w-9 text-center font-mono font-medium tabular-nums bg-transparent focus:outline-none ${
                                  isLight ? 'text-slate-900' : 'text-white'
                                }`}
                              />
                              <span
                                className={`font-mono tabular-nums pr-1 ${
                                  isLight ? 'text-slate-400' : 'text-zinc-500'
                                }`}
                              >
                                / {totalPages}
                              </span>
                            </form>
                            <button
                              type="button"
                              onClick={() => goToPage(currentPage + 1)}
                              disabled={currentPage >= totalPages}
                              aria-label="Page suivante"
                              className={`p-1.5 disabled:opacity-30 transition-colors ${
                                isLight
                                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                              }`}
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <form
                          onSubmit={handleSearchSubmit}
                          className="flex items-center gap-1 flex-1 max-w-[220px] min-w-[140px]"
                        >
                          <div className="relative flex-1">
                            <Search
                              className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                                isLight ? 'text-slate-400' : 'text-zinc-500'
                              }`}
                            />
                            <input
                              type="text"
                              value={searchQuery}
                              onChange={(e) => {
                                setSearchQuery(e.target.value);
                                if (e.target.value.trim() === '') setSearchMatches([]);
                              }}
                              placeholder="Chercher dans le PDF…"
                              className={`w-full pl-8 pr-7 py-1.5 text-xs border rounded-lg focus:outline-none transition-colors ${
                                isLight
                                  ? 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-sky-500'
                                  : 'bg-[#141924] border-white/[0.10] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50'
                              }`}
                            />
                            {searchQuery && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSearchQuery('');
                                  setSearchMatches([]);
                                }}
                                aria-label="Effacer la recherche"
                                className={`absolute right-2 top-1/2 -translate-y-1/2 ${
                                  isLight
                                    ? 'text-slate-400 hover:text-slate-700'
                                    : 'text-zinc-400 hover:text-white'
                                }`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {searching ? (
                            <span className="text-[11px] font-mono px-1">…</span>
                          ) : searchMatches.length > 0 ? (
                            <div className="flex items-center gap-0.5 text-[11px] font-mono tabular-nums shrink-0">
                              <span className="px-1">
                                {activeMatchIdx + 1}/{searchMatches.length}
                              </span>
                              <button
                                type="button"
                                onClick={() => stepSearchMatch(-1)}
                                aria-label="Résultat précédent"
                                className="p-1 rounded hover:bg-white/[0.08]"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => stepSearchMatch(1)}
                                aria-label="Résultat suivant"
                                className="p-1 rounded hover:bg-white/[0.08]"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : null}
                        </form>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {versionStrip}

                          <div
                            className={`flex items-center border rounded-lg ${
                              isLight
                                ? 'border-slate-200 bg-white'
                                : 'border-white/[0.10] bg-[#141924]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setScale((s) => Math.max(0.55, Number((s - 0.15).toFixed(2))))
                              }
                              aria-label="Zoom arrière"
                              className="p-1.5 hover:bg-white/[0.06]"
                            >
                              <ZoomOut className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-1.5 text-xs font-mono tabular-nums border-x border-white/[0.08] select-none">
                              {Math.round(scale * 100)}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))
                              }
                              aria-label="Zoom avant"
                              className="p-1.5 hover:bg-white/[0.06]"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handleFitWidth}
                              title="Ajuster à la largeur"
                              aria-label="Ajuster à la largeur"
                              className="p-1.5 border-l border-white/[0.08] hover:bg-white/[0.06]"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div
                            className={`hidden sm:flex items-center p-0.5 rounded-lg border ${
                              isLight
                                ? 'bg-slate-200/75 border-slate-200'
                                : 'bg-[#090C12] border-white/[0.08]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setViewMode('single')}
                              className={`px-2 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap ${
                                viewMode === 'single' ? versionTabActiveClass : versionTabIdleClass
                              }`}
                            >
                              Page
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewMode('continuous')}
                              className={`px-2 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap ${
                                viewMode === 'continuous'
                                  ? versionTabActiveClass
                                  : versionTabIdleClass
                              }`}
                            >
                              Continu
                            </button>
                          </div>
                        </div>
                      </div>

                      <div
                        ref={viewportRef}
                        className={`flex-1 overflow-auto px-4 py-5 lg:px-6 lg:py-6 ${
                          isLight ? 'bg-[#ECEFF4]' : 'dark-scroll bg-[#090C12]'
                        }`}
                      >
                        {loadingPdf && (
                          <div
                            className={`max-w-[640px] mx-auto rounded-xl border shadow-2xl p-10 space-y-5 ${
                              isLight ? 'bg-white border-slate-200' : 'bg-[#121722] border-white/[0.09]'
                            }`}
                          >
                            <div className="h-4 w-44 rounded animate-pulse mx-auto bg-white/[0.08]" />
                            <div className="h-28 w-full rounded animate-pulse bg-white/[0.05]" />
                            <p className="text-center text-xs pt-4 text-zinc-400">
                              Chargement du document PDF depuis le cloud StudyCloud…
                            </p>
                          </div>
                        )}

                        {error && !loadingPdf && (
                          <div
                            className={`max-w-md mx-auto border rounded-2xl p-6 text-center space-y-3 shadow-2xl ${
                              isLight ? 'bg-white border-slate-200' : 'bg-[#141924] border-white/[0.11]'
                            }`}
                          >
                            <p className="text-sm font-semibold text-red-400">
                              Impossible d’afficher le PDF
                            </p>
                            <p className="text-xs leading-relaxed text-zinc-400">{error}</p>
                            <button
                              type="button"
                              onClick={loadPdfDocument}
                              className="px-4 py-2 text-xs font-semibold rounded-xl bg-white text-[#0B0E14] hover:bg-zinc-100"
                            >
                              Réessayer
                            </button>
                          </div>
                        )}

                        {!loadingPdf && !error && pdfDoc && viewMode === 'single' && (
                          <div className="flex flex-col items-center">
                            <div className="mb-3 text-xs font-mono tabular-nums text-zinc-400">
                              Page PDF {currentPage} / {totalPages}
                            </div>
                            <div className={`${pdfPaperShadowClass} rounded-xs overflow-hidden`}>
                              <PdfPageCanvas
                                key={`${activeProject.id}-single-${Math.min(currentPage, pdfDoc.numPages)}`}
                                pdfDoc={pdfDoc}
                                pageNumber={Math.min(currentPage, pdfDoc.numPages)}
                                sectionTitle={getSectionTitleForPdfPage(
                                  Math.min(currentPage, pdfDoc.numPages)
                                )}
                                scale={scale}
                                onPageDimensions={handlePageDimensions}
                              />
                            </div>
                            <div className="mt-6 flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => goToPage(currentPage - 1)}
                                disabled={currentPage <= 1}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border rounded-xl disabled:opacity-35 bg-[#151B27] border-white/[0.11] text-zinc-100"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>Page précédente</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => goToPage(currentPage + 1)}
                                disabled={currentPage >= totalPages}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border rounded-xl disabled:opacity-35 bg-[#151B27] border-white/[0.11] text-zinc-100"
                              >
                                <span>Page suivante</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        {!loadingPdf && !error && pdfDoc && viewMode === 'continuous' && (
                          <div className="flex flex-col items-center gap-7">
                            {pageNumbers.map((pageNum) => (
                              <div
                                key={`${activeProject.id}-${pageNum}`}
                                ref={(el) => {
                                  if (el) pageElementsRef.current.set(pageNum, el);
                                  else pageElementsRef.current.delete(pageNum);
                                }}
                                className="flex flex-col items-center scroll-mt-4"
                              >
                                <div className="mb-2 text-[11px] font-mono tabular-nums text-zinc-400">
                                  Page PDF {pageNum}
                                </div>
                                <div className={`${pdfPaperShadowClass} rounded-xs overflow-hidden`}>
                                  <PdfPageCanvas
                                    pdfDoc={pdfDoc}
                                    pageNumber={pageNum}
                                    sectionTitle={getSectionTitleForPdfPage(pageNum)}
                                    scale={scale}
                                    lazy
                                    onVisible={handleVisibleInContinuous}
                                    onPageDimensions={
                                      pageNum === 1 ? handlePageDimensions : undefined
                                    }
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </main>

                    {notesDrawerOpen && (
                      <div className="absolute inset-0 z-30 flex justify-end">
                        <button
                          type="button"
                          aria-label="Fermer le panneau de notes"
                          onClick={() => setNotesDrawerOpen(false)}
                          className={`flex-1 backdrop-blur-[1px] ${
                            isLight ? 'bg-slate-900/20' : 'bg-black/50'
                          }`}
                        />
                        <div className="relative z-10 h-full">
                          <ReviewPanel
                            theme={workspaceTheme}
                            currentPage={currentPage}
                            sections={activeSections}
                            notes={notes}
                            onAddNote={handleAddNote}
                            onToggleResolveNote={handleToggleResolveNote}
                            onDeleteNote={handleDeleteNote}
                            onSelectPage={(p) => {
                              goToPage(p);
                              setNotesDrawerOpen(false);
                            }}
                            onCloseMobile={() => setNotesDrawerOpen(false)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PlumeStudioApp;
