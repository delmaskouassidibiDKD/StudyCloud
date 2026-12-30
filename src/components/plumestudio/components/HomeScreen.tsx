import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Briefcase,
  ChevronDown,
  Cloud,
  Coins,
  Copy,
  Feather,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Store,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  type CoverDesignStyle,
  type ProjectCategory,
  type StudioProject,
} from '../types/studio';
import { STUDIO_TEMPLATES, type StudioTemplate } from '../data/studioTemplates';
import {
  PROMPT_IDEAS,
  type PromptIdea,
  type PromptIdeaGroup,
} from '../data/promptIdeas';
import { TemplateArtworkPreview } from './TemplateArtworkPreview';
import { AiModelPowerSelector } from '../../AiModelPowerSelector';
import type { AiPowerLevel, AppAiModelOption } from '../../../services/appAiModelsService';
import type { PlumeCreditsInfo } from '../../../services/plumeStudioApi';
import heroFeatherImg from '../assets/images/plume_hero_feather_1798568092867.jpg';
import userAvatarImg from '../assets/images/avatar_plume_user_1798568092040.jpg';

const HERO_FEATHER_SRC = heroFeatherImg;
const USER_AVATAR_SRC = userAvatarImg;

const FORMAT_PREFIX_MAP: Record<Exclude<ProjectCategory, 'pdf'>, string> = {
  ebook: 'E-book : ',
  fiction: 'Roman / Théâtre : ',
  certificat: 'Certificat : ',
  cv: 'CV : ',
  rapport: 'Rapport : ',
  devis: 'Devis : ',
};

const FORMAT_PREFIX_REGEX = /^(?:E-book|Roman \/ Théâtre|Certificat|CV|Rapport|Devis)\s*:\s*/i;

function defaultCoverStyleForCategory(cat: Exclude<ProjectCategory, 'pdf'>): CoverDesignStyle {
  switch (cat) {
    case 'rapport':
      return 'rapport-bts-tricolore';
    case 'ebook':
      return 'ebook-luxe-or';
    case 'cv':
      return 'cv-sidebar-sombre';
    case 'certificat':
      return 'cert-royal-or';
    case 'fiction':
      return 'fiction-classique-gal';
    case 'devis':
      return 'devis-technique-tableau';
  }
}

function ProjectPageSheet({ project }: { project: StudioProject }) {
  if (project.document?.coverImageUrl) {
    return (
      <div className="w-[114px] h-[156px] bg-white shadow-[0_10px_22px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col shrink-0">
        <div className="flex-1 bg-slate-100 overflow-hidden">
          <img
            src={project.document.coverImageUrl}
            alt={project.title}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="px-2 py-1.5 bg-white border-t border-slate-200">
          <p className="text-[5.5px] font-bold text-slate-900 truncate">{project.title}</p>
          <p className="text-[4.2px] text-slate-500 truncate">{project.document.author}</p>
        </div>
      </div>
    );
  }

  if (project.document) {
    const doc = project.document;
    const isBlankDocument =
      !doc.coverImageUrl &&
      doc.sections.length === 0 &&
      !doc.title.trim() &&
      !doc.subtitle.trim();

    if (isBlankDocument) {
      return (
        <div className="w-[114px] h-[156px] bg-white border border-slate-200 shadow-[0_10px_22px_rgba(0,0,0,0.6)] shrink-0" />
      );
    }

    return (
      <TemplateArtworkPreview
        styleId={doc.coverStyle ?? defaultCoverStyleForCategory(doc.category)}
        accentColor={doc.accentColor || '#1E3A8A'}
        secondaryColor={doc.secondaryColor || '#C59B38'}
        header={doc.organization || CATEGORY_LABELS[doc.category]}
        title={doc.title || project.title}
        subtitle={doc.subtitle || project.subtitle}
        leftLogo={doc.leftLogoLabel || doc.author || 'PLUME STUDIO'}
        rightLogo={doc.rightLogoLabel || `${project.pageCount} p.`}
        badgeText={doc.badgeText || doc.dateLabel || '2026'}
      />
    );
  }

  // Imported documents without cover use the thumbnail or fallback card below

  // Imported PDF with real Page-1 thumbnail capture
  if (project.thumbnailDataUrl) {
    return (
      <div className="w-[114px] h-[156px] bg-white shadow-[0_10px_22px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col shrink-0 select-none relative">
        <img
          src={project.thumbnailDataUrl}
          alt={project.title}
          className="w-full h-full object-cover object-top"
        />
        <span className="absolute top-1 right-1 px-1 py-[1px] bg-[#DC2626] text-white text-[4.5px] font-bold uppercase tracking-wider">
          PDF
        </span>
      </div>
    );
  }

  // Imported Word (.docx) faithful miniature first page
  if (project.sourceFormat === 'docx' || project.mode === 'docx-imported') {
    return (
      <div className="w-[114px] h-[156px] bg-white text-slate-900 shadow-[0_10px_22px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col shrink-0 select-none">
        <div className="bg-[#1D4ED8] px-2.5 py-1.5 flex items-center justify-between text-white shrink-0">
          <span className="text-[5px] font-black uppercase tracking-wider">DOCUMENT WORD</span>
          <span className="text-[4.5px] font-mono">{project.pageCount} p.</span>
        </div>
        <div className="flex-1 p-2.5 flex flex-col justify-between">
          <div className="space-y-1">
            <p className="text-[6.5px] font-bold text-slate-900 leading-tight line-clamp-3">
              {project.title}
            </p>
            <div className="w-8 h-[1.5px] bg-blue-600" />
            <p className="text-[4.4px] text-slate-500 line-clamp-2">{project.subtitle}</p>
          </div>
          <div className="space-y-1 py-1">
            <div className="h-[2px] w-full bg-slate-200" />
            <div className="h-[2px] w-11/12 bg-slate-200" />
            <div className="h-[2px] w-4/5 bg-slate-200" />
            <div className="h-[2px] w-full bg-slate-100" />
          </div>
          <div className="pt-1 border-t border-slate-200 flex items-center justify-between text-[4px] font-mono text-slate-400">
            <span className="truncate max-w-[70px]">{project.fileName || 'document.docx'}</span>
            <span className="font-bold text-blue-600">DOCX</span>
          </div>
        </div>
      </div>
    );
  }

  // Imported PDF fallback miniature first page
  return (
    <div className="w-[114px] h-[156px] bg-white text-slate-900 shadow-[0_10px_22px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col shrink-0 select-none">
      <div className="bg-[#DC2626] px-2.5 py-1.5 flex items-center justify-between text-white shrink-0">
        <span className="text-[5px] font-black uppercase tracking-wider">DOCUMENT PDF</span>
        <span className="text-[4.5px] font-mono">{project.pageCount} p.</span>
      </div>
      <div className="flex-1 p-2.5 flex flex-col justify-between">
        <div className="space-y-1">
          <p className="text-[6.5px] font-bold text-slate-900 leading-tight line-clamp-3">
            {project.title}
          </p>
          <div className="w-8 h-[1.5px] bg-red-600" />
          <p className="text-[4.4px] text-slate-500 line-clamp-2">{project.subtitle}</p>
        </div>
        <div className="space-y-1 py-1">
          <div className="h-[2px] w-full bg-slate-200" />
          <div className="h-[2px] w-11/12 bg-slate-200" />
          <div className="h-[2px] w-4/5 bg-slate-200" />
          <div className="h-[2px] w-full bg-slate-100" />
        </div>
        <div className="pt-1 border-t border-slate-200 flex items-center justify-between text-[4px] font-mono text-slate-400">
          <span className="truncate max-w-[70px]">{project.fileName || 'fichier.pdf'}</span>
          <span>PDF</span>
        </div>
      </div>
    </div>
  );
}

/** Miniature live capture of the project's actual workspace screen (header + chat + first page) */
function ProjectWorkspaceCapturePreview({ project }: { project: StudioProject }) {
  const navItems =
    project.document && project.document.sections.length > 0
        ? [
            project.document.showCover ? 'Couverture' : 'Page 1',
            ...project.document.sections.slice(0, 3).map((s) => s.title),
          ]
        : ['Page 1'];

  return (
    <div className="w-full h-full bg-[#090C12] flex flex-col overflow-hidden select-none text-left">
      {/* Mini Workspace Top Bar */}
      <div className="h-[21px] bg-[#0D111A] border-b border-white/[0.08] px-2 flex items-center justify-between gap-1.5 shrink-0">
        <span className="text-[5.5px] text-zinc-400 font-medium whitespace-nowrap">← Accueil</span>
        <span className="text-[6px] font-semibold text-zinc-200 truncate max-w-[120px]">
          {project.title}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <span className="px-1.5 py-[1px] bg-white/[0.12] text-white text-[5px] font-medium">
            Aperçu
          </span>
          <span className="text-[5px] text-zinc-500">Notes</span>
        </div>
      </div>

      {/* Mini Workspace Body: Left Assistant Chat + Right Document Stage */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Assistant Panel Capture */}
        <div className="w-[31%] bg-[#0E131D] border-r border-white/[0.08] p-1.5 flex flex-col justify-between shrink-0">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-1">
            <span className="text-[5.5px] font-semibold text-zinc-200">Assistant</span>
            <span className="text-[4.8px] font-mono text-zinc-500">
              1/{project.pageCount}
            </span>
          </div>

          <div className="flex-1 flex flex-col justify-center py-1.5 space-y-1 overflow-hidden">
            {project.subtitle ? (
              <div className="bg-[#151B27] border border-white/[0.07] px-1.5 py-1">
                <p className="text-[4.8px] text-zinc-400 leading-tight line-clamp-3">
                  {project.subtitle}
                </p>
              </div>
            ) : (
              <div className="h-3" />
            )}
          </div>

          {/* Mini Composer Input */}
          <div className="bg-[#141925] border border-white/[0.09] px-1.5 py-1 flex items-center justify-between gap-1">
            <span className="text-[4.5px] text-zinc-500 truncate">Demandez…</span>
            <span className="w-2 h-2 rounded-full bg-white shrink-0" />
          </div>
        </div>

        {/* Right Viewer Panel Capture */}
        <div className="flex-1 bg-[#131925] flex flex-col min-w-0">
          {/* Mini Document Toolbar */}
          <div className="h-[15px] bg-[#0F141F] border-b border-white/[0.07] px-1.5 flex items-center justify-between shrink-0">
            <span className="text-[4.8px] font-mono text-zinc-400">
              Page 1 / {project.pageCount}
            </span>
            <div className="flex items-center gap-1">
              <span className="px-1 py-[1px] bg-white/[0.06] text-[4.5px] text-zinc-300">
                Word
              </span>
              <span className="px-1 py-[1px] bg-blue-600/85 text-[4.5px] text-white font-semibold">
                PDF
              </span>
            </div>
          </div>

          {/* Mini Navigation + First Page Sheet */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <div className="w-[33%] bg-[#101520] border-r border-white/[0.06] p-1.5 space-y-1 hidden sm:flex flex-col shrink-0 overflow-hidden">
              <span className="text-[4.5px] font-semibold uppercase tracking-wider text-zinc-500">
                Sommaire
              </span>
              {navItems.map((label, idx) => (
                <div
                  key={`${label}-${idx}`}
                  className={`px-1 py-[2px] text-[4.8px] truncate ${
                    idx === 0
                      ? 'bg-cyan-400/15 text-cyan-200 border-l border-cyan-300'
                      : 'text-zinc-400'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Live First Page Rendered Directly Inside the Workspace Viewer */}
            <div className="flex-1 bg-[#181F2D] flex items-center justify-center overflow-hidden p-1 relative">
              <div
                className={`origin-center transition-transform duration-300 ${
                  project.category === 'certificat'
                    ? 'scale-[0.68] group-hover:scale-[0.72]'
                    : 'scale-[0.78] group-hover:scale-[0.82]'
                }`}
              >
                <ProjectPageSheet project={project} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface HomeScreenProps {
  projects: StudioProject[];
  loadingProjects?: boolean;
  creating: boolean;
  importingFile?: boolean;
  creationError: string | null;
  creationErrorCode?: string | null;
  onClearError: () => void;
  onOpenProject: (projectId: string) => void;
  onCreateFromPrompt: (prompt: string, category?: Exclude<ProjectCategory, 'pdf'>) => void;
  onCreateFromTemplate: (template: StudioTemplate) => void;
  onImportPdfFile: (file: File) => void;
  onDeleteProject: (projectId: string) => void;
  onDuplicateProject: (projectId: string) => void;
  aiModels?: AppAiModelOption[];
  selectedModelId?: string;
  powerLevel?: AiPowerLevel;
  onSelectModel?: (model: AppAiModelOption, nextPowerLevel: AiPowerLevel) => void;
  onSelectPowerLevel?: (level: AiPowerLevel) => void;
  creditsInfo?: PlumeCreditsInfo | null;
  onOpenPricing?: (tab?: 'storage' | 'ai') => void;
  userName?: string;
  userEmail?: string;
  onBack?: () => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;
type ActiveHomeTab = 'dashboard' | 'models' | 'ideas' | 'projects';

const CATEGORY_FILTER_TABS: Array<{ id: PromptIdeaGroup | 'all'; label: string }> = [
  { id: 'all', label: 'Tous' },
  { id: 'rapport', label: 'Rapports & Mémoires' },
  { id: 'ebook', label: 'E-books & Guides' },
  { id: 'cv', label: 'CV & Certificats' },
  { id: 'fiction', label: 'Romans & Théâtre' },
  { id: 'devis', label: 'Devis & Dossiers' },
];

const MODE_OPTIONS: Array<{ id: Exclude<ProjectCategory, 'pdf'> | 'auto'; label: string }> = [
  { id: 'auto', label: 'Plume Studio · Auto' },
  { id: 'ebook', label: 'E-book & Guide' },
  { id: 'fiction', label: 'Roman, Conte & Théâtre' },
  { id: 'certificat', label: 'Certificat & Diplôme' },
  { id: 'cv', label: 'CV Moderne' },
  { id: 'rapport', label: 'Rapport & Mémoire' },
  { id: 'devis', label: 'Devis & Dossier' },
];

const FEATURE_NAV: Array<{
  id: Exclude<ProjectCategory, 'pdf'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rapport', label: 'Rapports & Mémoires', icon: FileText },
  { id: 'ebook', label: 'E-books & Guides', icon: BookOpen },
  { id: 'cv', label: 'CV & Certificats', icon: Award },
  { id: 'fiction', label: 'Romans & Théâtre', icon: Feather },
  { id: 'devis', label: 'Devis & Dossiers', icon: FileSpreadsheet },
];

const HERO_CARDS: Array<{
  id: string;
  category: Exclude<ProjectCategory, 'pdf'>;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  quickPrompt: string;
}> = [
  {
    id: 'card-commerce',
    category: 'devis',
    title: 'Lancer un commerce',
    description:
      'Créez un business plan complet, budget de démarrage et stratégie de vente pour ouvrir votre boutique.',
    icon: Store,
    quickPrompt:
      'Devis : Élabore un business plan complet pour lancer une boutique moderne de commerce et vente en ligne, avec concept, étude de marché, stratégie clients, budget de démarrage en FCFA et prévisionnel sur 3 ans.',
  },
  {
    id: 'card-ebook',
    category: 'ebook',
    title: 'E-book & Guide à vendre',
    description:
      'Rédigez un livre numérique illustré et prêt à commercialiser en PDF avec chapitres et checklists.',
    icon: BookOpen,
    quickPrompt:
      'E-book : Écris un e-book complet et structuré prêt à vendre intitulé « Lancer et réussir son activité rentable en 30 jours », avec 4 chapitres pratiques, exemples concrets, checklists et plan d’action.',
  },
  {
    id: 'card-cv',
    category: 'cv',
    title: 'CV Moderne & Candidature',
    description:
      'Concevez un CV clair, élégant et percutant adapté à votre métier pour décrocher des entretiens.',
    icon: Briefcase,
    quickPrompt:
      'CV : Crée un CV moderne, clair et percutant pour un Responsable Commercial & Marketing Digital avec 4 ans d’expérience, incluant profil résumé, réalisations chiffrées, compétences clés et formations.',
  },
  {
    id: 'card-fiction',
    category: 'fiction',
    title: 'Roman, Conte & Théâtre',
    description:
      'Écrivez une histoire captivante, un conte illustré ou une pièce de théâtre avec dialogues vivants.',
    icon: Feather,
    quickPrompt:
      'Roman / Théâtre : Écris le prologue et les 3 premiers chapitres d’un roman contemporain captivant mêlant ambition, secrets de famille et nouveaux départs, dans un style littéraire fluide et immersif.',
  },
  {
    id: 'card-cert',
    category: 'certificat',
    title: 'Certificat & Diplôme',
    description:
      'Dessinez des diplômes encadrés officiels et attestations de formation prêts à imprimer.',
    icon: Award,
    quickPrompt:
      'Certificat : Crée un certificat officiel d’excellence et de réussite au format paysage encadré pour une formation professionnelle en Gestion d’Entreprise & Leadership, avec mention Très Bien et double signature.',
  },
  {
    id: 'card-devis',
    category: 'devis',
    title: 'Devis & Offre Client',
    description:
      'Préparez une proposition commerciale chiffrée en FCFA avec tableau de tarifs et conditions.',
    icon: FileSpreadsheet,
    quickPrompt:
      'Devis : Rédige une proposition commerciale et un devis détaillé en FCFA pour une prestation de création de site web, identité visuelle et campagne de lancement pour une PME, avec tableau chiffré et délais.',
  },
];

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}



export function HomeScreen({
  projects,
  loadingProjects = false,
  creating,
  importingFile = false,
  creationError,
  creationErrorCode = null,
  onClearError,
  onOpenProject,
  onCreateFromPrompt,
  onCreateFromTemplate,
  onImportPdfFile,
  onDeleteProject,
  onDuplicateProject,
  aiModels = [],
  selectedModelId = '',
  powerLevel = 'standard',
  onSelectModel,
  onSelectPowerLevel,
  creditsInfo = null,
  onOpenPricing,
  userName,
  userEmail,
  onBack,
}: HomeScreenProps) {
  const [activeTab, setActiveTab] = useState<ActiveHomeTab>('dashboard');
  const [selectedCategory, setSelectedCategory] = useState<
    Exclude<ProjectCategory, 'pdf'> | 'auto'
  >('auto');
  const [deepMode, setDeepMode] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const hasPurchasedCredits = creditsInfo ? creditsInfo.paid > 0 : true;
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [focusedModelCategory, setFocusedModelCategory] = useState<PromptIdeaGroup | 'all'>('all');
  const [ideasCategory, setIdeasCategory] = useState<PromptIdeaGroup | 'all'>('all');
  const [ideasSearch, setIdeasSearch] = useState('');
  const [projectsSearch, setProjectsSearch] = useState('');
  const [listening, setListening] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  // Reset scroll to top whenever the user changes tab or category
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeTab, focusedModelCategory, ideasCategory]);

  // Close floating dropdown menus when clicking outside or pressing Escape
  useEffect(() => {
    if (!modeMenuOpen && !toolsMenuOpen && !profileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (modeMenuOpen && modeMenuRef.current && !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }
      if (toolsMenuOpen && toolsMenuRef.current && !toolsMenuRef.current.contains(target)) {
        setToolsMenuOpen(false);
      }
      if (profileMenuOpen && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModeMenuOpen(false);
        setToolsMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [modeMenuOpen, toolsMenuOpen, profileMenuOpen]);

  const visibleTemplates = useMemo(() => {
    return STUDIO_TEMPLATES.filter((tpl) => {
      if (focusedModelCategory === 'all') return true;
      if (focusedModelCategory === 'cv') {
        return tpl.category === 'cv' || tpl.category === 'certificat';
      }
      return tpl.category === focusedModelCategory;
    });
  }, [focusedModelCategory]);

  const filteredPromptIdeas = useMemo(() => {
    const q = ideasSearch.trim().toLowerCase();
    return PROMPT_IDEAS.filter((idea) => {
      if (ideasCategory !== 'all' && idea.group !== ideasCategory) return false;
      if (!q) return true;
      return (
        idea.title.toLowerCase().includes(q) ||
        idea.prompt.toLowerCase().includes(q) ||
        idea.groupLabel.toLowerCase().includes(q) ||
        idea.tag.toLowerCase().includes(q)
      );
    });
  }, [ideasCategory, ideasSearch]);

  const sortedProjects = useMemo(() => {
    return [...projects].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return sortedProjects;
    return sortedProjects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        CATEGORY_LABELS[p.category].toLowerCase().includes(q) ||
        (p.fileName?.toLowerCase().includes(q) ?? false)
    );
  }, [sortedProjects, sidebarSearch]);

  const visibleCreations = useMemo(() => {
    const q = projectsSearch.trim().toLowerCase();
    if (!q) return sortedProjects;
    return sortedProjects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        CATEGORY_LABELS[p.category].toLowerCase().includes(q) ||
        (p.fileName?.toLowerCase().includes(q) ?? false)
    );
  }, [sortedProjects, projectsSearch]);

  const activeModeLabel =
    MODE_OPTIONS.find((m) => m.id === selectedCategory)?.label ?? 'Plume Studio · Auto';

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
          .webkitSpeechRecognition
    );

  const toggleVoice = () => {
    if (!speechSupported) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript?.trim();
      if (text) setPrompt((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = prompt.trim();
    if (!cleaned || creating) return;
    const enrichedPrompt = deepMode
      ? `${cleaned}\n(Rédaction approfondie, structurée et prête à imprimer ou publier.)`
      : cleaned;
    onCreateFromPrompt(
      enrichedPrompt,
      selectedCategory === 'auto' ? undefined : selectedCategory
    );
  };

  const handlePrefillHomeIdea = (
    examplePrompt: string,
    category: Exclude<ProjectCategory, 'pdf'>
  ) => {
    setPrompt(examplePrompt);
    setSelectedCategory(category);
    onClearError();
    window.setTimeout(() => {
      const el = composerRef.current;
      if (el) {
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    }, 35);
  };

  const handleSelectFormat = (
    nextCategory: Exclude<ProjectCategory, 'pdf'> | 'auto',
    switchToDashboard = false
  ) => {
    setSelectedCategory(nextCategory);
    setModeMenuOpen(false);
    setToolsMenuOpen(false);
    if (switchToDashboard) setActiveTab('dashboard');

    setPrompt((prev) => {
      const stripped = prev.replace(FORMAT_PREFIX_REGEX, '');
      if (nextCategory === 'auto') return stripped;
      const prefix = FORMAT_PREFIX_MAP[nextCategory];
      return `${prefix}${stripped}`;
    });

    window.setTimeout(() => {
      const el = composerRef.current;
      if (el) {
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    }, 35);
  };

  const handleSelectPromptIdea = (idea: PromptIdea) => {
    setPrompt(idea.prompt);
    setSelectedCategory(idea.category);
    onClearError();
    setActiveTab('dashboard');
    window.setTimeout(() => {
      const el = composerRef.current;
      if (el) {
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    }, 45);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onImportPdfFile(file);
  };

  return (
    <div className="h-full w-full bg-[#080A0F] text-[#ECEEF2] p-0 sm:p-2 flex overflow-hidden select-none">
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Sculpted Heavy Obsidian Outer Chassis */}
      <div className="flex-1 flex min-w-0 min-h-0 sm:rounded-[26px] bg-[#0E1118] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_28px_70px_rgba(0,0,0,0.82)] overflow-hidden">
        {/* LEFT SIDEBAR — Solid Dark Navigation Column */}
        <aside className="hidden md:flex w-[244px] shrink-0 flex-col bg-[#0F1219] border-r border-white/[0.06] select-none">
          {/* Brand Row: Real Feather Emblem + Plume Studio + Search */}
          <div className="h-15 px-4 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('dashboard');
                setFocusedModelCategory('all');
              }}
              className="flex items-center gap-2.5 text-left group"
            >
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-cyan-400/20 via-sky-500/15 to-emerald-400/10 border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_16px_rgba(34,211,238,0.22)] flex items-center justify-center overflow-hidden shrink-0">
                <img
                  src={HERO_FEATHER_SRC}
                  alt="Plume Studio"
                  className="w-7 h-7 object-contain mix-blend-screen scale-110"
                />
              </div>
              <span className="text-[14.5px] font-semibold tracking-tight text-white group-hover:text-cyan-100 transition-colors whitespace-nowrap">
                Plume Studio
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSidebarSearch('');
              }}
              title="Rechercher dans vos créations"
              aria-label="Rechercher dans vos créations"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <Search className="w-4 h-4" />
            </button>
          </div>

          {/* Inline Search Bar when toggled */}
          {searchOpen && (
            <div className="px-3 pb-2.5 shrink-0">
              <div className="relative">
                <input
                  type="text"
                  autoFocus
                  value={sidebarSearch}
                  onChange={(e) => setSidebarSearch(e.target.value)}
                  placeholder="Filtrer vos créations…"
                  className="w-full pl-3 pr-7 py-1.5 text-xs rounded-lg bg-[#161B25] border border-white/[0.10] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400/50"
                />
                {sidebarSearch && (
                  <button
                    type="button"
                    onClick={() => setSidebarSearch('')}
                    aria-label="Effacer"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Sculpted 3D Beveled "Nouvelle création" Button */}
          <div className="px-3 pb-4 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('dashboard');
                setPrompt('');
                setSelectedCategory('auto');
                onClearError();
                window.setTimeout(() => composerRef.current?.focus(), 40);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-b from-[#232A37] to-[#171C26] hover:from-[#2A3343] hover:to-[#1C222E] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_6px_16px_rgba(0,0,0,0.45)] text-[12.5px] font-medium text-zinc-100 transition-all whitespace-nowrap"
            >
              <span className="w-5 h-5 rounded-full border border-white/25 flex items-center justify-center text-zinc-200 shrink-0">
                <Plus className="w-3 h-3" />
              </span>
              <span>Nouvelle création</span>
            </button>
          </div>

          {/* Scrollable Sidebar Body: CRÉATIONS + VOS PROJETS */}
          <div className="flex-1 overflow-y-auto dark-scroll px-3 space-y-5 pb-3">
            {/* CRÉATIONS (matching FEATURES section) */}
            <div className="space-y-1">
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Créations
              </p>
              {FEATURE_NAV.map((item) => {
                const Icon = item.icon;
                const isSelected =
                  activeTab === 'models' && focusedModelCategory === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setFocusedModelCategory(item.id as PromptIdeaGroup);
                      setSelectedCategory(item.id);
                      setActiveTab('models');
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[12.5px] font-medium transition-colors ${
                      isSelected
                        ? 'bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-zinc-400 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* VOS PROJETS (matching YOUR CHATS section) */}
            <div className="space-y-0.5">
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Vos créations
              </p>
              {loadingProjects ? (
                <div className="px-2 py-2 flex items-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                  <span>Chargement cloud…</span>
                </div>
              ) : filteredProjects.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-500">Aucune création enregistrée.</p>
              ) : (
                filteredProjects.map((project) => (
                  <div
                    key={project.id}
                    className="group relative rounded-lg hover:bg-white/[0.05] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="w-full text-left px-2.5 py-2 pr-10"
                    >
                      <p className="text-[12.5px] text-zinc-300 group-hover:text-white truncate transition-colors">
                        {project.title}
                      </p>
                    </button>

                    {!project.pinned && (
                      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 bg-[#171C25] rounded-md p-0.5 border border-white/[0.08]">
                        {project.mode === 'creative' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateProject(project.id);
                            }}
                            title="Dupliquer"
                            aria-label="Dupliquer"
                            className="p-1 text-zinc-400 hover:text-white rounded"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(project.id);
                          }}
                          title="Supprimer"
                          aria-label="Supprimer"
                          className="p-1 text-zinc-400 hover:text-red-400 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Bottom Sculpted Card — Exact Heavy Bevel + Glow + Crisp White CTA */}
          <div className="p-3 shrink-0">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#132934] via-[#131822] to-[#0F131B] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_14px_30px_rgba(0,0,0,0.55)] p-3.5 space-y-3">
              {/* Soft internal cyan glow matching bottom-left card */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-8 -left-8 w-28 h-28 rounded-full bg-cyan-400/20 blur-2xl"
              />

              <div className="relative space-y-2">
                <div className="w-8 h-8 rounded-full bg-[#0E1821] border border-cyan-300/25 shadow-[0_0_18px_rgba(34,211,238,0.28)] flex items-center justify-center overflow-hidden">
                  <img
                    src={HERO_FEATHER_SRC}
                    alt=""
                    className="w-7 h-7 object-contain mix-blend-screen scale-110"
                  />
                </div>
                <div>
                  <p className="text-[13px] font-semibold text-white">Importer PDF / Word</p>
                  <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                    Transformez un PDF ou Word (.docx) en document modifiable, puis exportez-le.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={importingFile}
                onClick={() => pdfInputRef.current?.click()}
                className="relative w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white hover:bg-zinc-100 disabled:opacity-60 text-[#0B0D12] text-xs font-semibold shadow-[0_6px_18px_rgba(255,255,255,0.16)] transition-colors whitespace-nowrap"
              >
                {importingFile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Traitement en cours…</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>Importer maintenant</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* RIGHT MAIN SCULPTED CANVAS — Exact Aurora Lighting & Solid Depth */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 sm:m-2 sm:rounded-[20px] bg-[#0F131B] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_20px_50px_rgba(0,0,0,0.55)] relative overflow-hidden select-none">
          {/* Atmospheric Top Aurora Illumination (exact cyan-teal + warm gold-olive wash) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[340px]"
            style={{
              background:
                'radial-gradient(58% 72% at 72% -10%, rgba(34, 211, 238, 0.25) 0%, rgba(16, 185, 129, 0.11) 42%, rgba(15, 19, 27, 0) 78%), radial-gradient(46% 62% at 22% -12%, rgba(176, 196, 122, 0.15) 0%, rgba(15, 19, 27, 0) 74%)',
            }}
          />

          {/* Top Navigation Bar Inside the Sculpted Stage */}
          <header className="relative z-20 h-16 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
            {/* Left: StudyCloud Return + Sculpted Glass Mode Selector Dropdown */}
            <div className="flex items-center gap-2 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  title="Retour à StudyCloud"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-medium text-zinc-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-cyan-300" />
                  <span className="hidden sm:inline">StudyCloud</span>
                </button>
              )}
              <div ref={modeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setModeMenuOpen((v) => !v);
                  setToolsMenuOpen(false);
                  setProfileMenuOpen(false);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.11] border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_4px_14px_rgba(0,0,0,0.28)] text-xs font-medium text-zinc-100 transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
                <span>{activeModeLabel}</span>
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              </button>

              {modeMenuOpen && (
                <div className="absolute left-0 mt-2 w-56 rounded-2xl bg-[#151A24] border border-white/[0.11] shadow-[0_18px_42px_rgba(0,0,0,0.72)] p-1.5 z-40">
                  {MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectFormat(opt.id, true)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                        selectedCategory === opt.id
                          ? 'bg-white/[0.10] text-white'
                          : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
              </div>
            </div>

            {/* Right: Clean Single-Line Nav Links + Credits + Profile Popover Menu */}
            <div className="flex items-center gap-3 sm:gap-5 shrink-0">
              <nav className="flex items-center gap-4 sm:gap-5 text-xs font-medium">
                {(
                  [
                    ['dashboard', 'Accueil'],
                    ['models', 'Modèles'],
                    ['ideas', 'Idées de prompts'],
                    ['projects', 'Mes créations'],
                  ] as const
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => {
                      setActiveTab(tabId);
                      if (tabId === 'models') setFocusedModelCategory('all');
                    }}
                    className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b ${
                      activeTab === tabId
                        ? 'text-white border-white/80'
                        : 'text-zinc-400 hover:text-zinc-100 border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              {creditsInfo?.remaining !== null && creditsInfo?.remaining !== undefined && (
                <button
                  type="button"
                  onClick={() => onOpenPricing?.('ai')}
                  title="Crédits IA StudyCloud — Cliquer pour recharger"
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/25 text-[11px] font-semibold text-amber-200 tabular-nums transition-colors whitespace-nowrap"
                >
                  <Coins className="w-3.5 h-3.5 text-amber-400" />
                  <span>{creditsInfo.remaining.toLocaleString('fr-FR')} cr.</span>
                </button>
              )}

              <div ref={profileMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setModeMenuOpen(false);
                    setToolsMenuOpen(false);
                  }}
                  title="Compte StudyCloud"
                  aria-label="Ouvrir le menu profil"
                  className={`w-8 h-8 rounded-full border shadow-[0_4px_14px_rgba(0,0,0,0.45)] overflow-hidden bg-[#1A202C] shrink-0 flex items-center justify-center transition-all ${
                    profileMenuOpen
                      ? 'border-cyan-300/70 ring-2 ring-cyan-400/25'
                      : 'border-white/20 hover:border-white/40'
                  }`}
                >
                  {!avatarFailed ? (
                    <img
                      src={USER_AVATAR_SRC}
                      alt="Profil utilisateur"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-4 h-4 text-zinc-300" />
                  )}
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-[#151A24] border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_18px_42px_rgba(0,0,0,0.78)] p-2 z-50 space-y-1.5">
                    <div className="px-2.5 py-2 border-b border-white/[0.08]">
                      <p className="text-xs font-semibold text-white truncate">
                        {userName || 'Compte StudyCloud'}
                      </p>
                      {userEmail && (
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">{userEmail}</p>
                      )}
                      <p className="inline-flex items-center gap-1 text-[10.5px] text-emerald-300 mt-1">
                        <Cloud className="w-3 h-3" />
                        <span>Synchronisé Cloud StudyCloud</span>
                      </p>
                    </div>

                    {onOpenPricing && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onOpenPricing('ai');
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-amber-200 hover:bg-amber-500/15 transition-colors"
                      >
                        <Coins className="w-3.5 h-3.5 shrink-0" />
                        <span>Recharger mes crédits IA</span>
                      </button>
                    )}

                    {onBack && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          onBack();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-zinc-200 hover:bg-white/[0.08] transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                        <span>Retour au tableau de bord</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Scrollable Main Content Stage */}
          <div
            ref={mainScrollRef}
            className="relative z-10 flex-1 overflow-y-auto dark-scroll px-5 sm:px-8 pb-8"
          >
            {activeTab === 'dashboard' && (
              <div className="min-h-full flex flex-col items-center justify-center max-w-[840px] mx-auto py-4 sm:py-6 space-y-7">
                {/* HERO REAL ANIMATED FEATHER + HEADLINE */}
                <div className="flex flex-col items-center text-center space-y-3">
                  <div className="relative w-32 h-32 sm:w-36 sm:h-36 flex items-center justify-center">
                    {/* Luminous subtle aurora halo behind the feather */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-3 rounded-full bg-gradient-to-tr from-cyan-400/25 via-sky-300/15 to-amber-200/15 blur-2xl"
                    />
                    {/* Real White Iridescent Quill Feather with Smooth Left-Right Writing Motion */}
                    <img
                      src={HERO_FEATHER_SRC}
                      alt="Plume d’écriture Plume Studio"
                      referrerPolicy="no-referrer"
                      className="relative z-10 w-28 h-28 sm:w-32 sm:h-32 object-contain mix-blend-screen animate-plume-write drop-shadow-[0_10px_24px_rgba(34,211,238,0.28)]"
                    />
                    {/* Subtle luminous calligraphy stroke trace under the nib */}
                    <div
                      aria-hidden="true"
                      className="absolute bottom-2.5 left-6 w-14 h-[2px] rounded-full bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent blur-[0.5px] animate-plume-trail"
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-zinc-400">
                      Bienvenue
                    </p>
                    <h1 className="text-2xl sm:text-[32px] font-semibold tracking-tight text-white [text-wrap:balance] leading-tight">
                      Donnez vie à vos écrits aujourd’hui
                    </h1>
                  </div>
                </div>

                {/* CENTRAL HEAVY SCULPTED PROMPT BOX */}
                <form
                  onSubmit={handleSubmit}
                  className="w-full rounded-[20px] bg-gradient-to-b from-[#181D27]/95 to-[#131720]/95 backdrop-blur-md border border-white/[0.11] focus-within:border-cyan-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_20px_50px_rgba(0,0,0,0.55)] px-5 py-4 space-y-4 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <Feather className="w-4 h-4 text-cyan-300 mt-1 shrink-0" />
                    <textarea
                      ref={composerRef}
                      rows={prompt.length > 120 ? 4 : 2}
                      value={prompt}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setPrompt(nextVal);
                        if (!nextVal.trim()) setSelectedCategory('auto');
                        if (creationError) onClearError();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSubmit();
                        }
                      }}
                      placeholder="Demandez-moi d’écrire un bouquin, un e-book, un roman, un certificat, un CV, un rapport ou un devis…"
                      className="w-full resize-none bg-transparent text-[14px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none leading-relaxed"
                    />
                  </div>

                  {creationError && (
                    <div className="text-xs text-red-300 bg-red-950/40 border border-red-500/30 rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span>{creationError}</span>
                      {onOpenPricing &&
                        (creationErrorCode === 'INSUFFICIENT_CREDITS' ||
                          creationErrorCode === 'PAID_CREDITS_REQUIRED' ||
                          creationErrorCode === 'STORAGE_QUOTA_EXCEEDED') && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPricing(
                                creationErrorCode === 'STORAGE_QUOTA_EXCEEDED' ? 'storage' : 'ai'
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-semibold text-[11px] hover:bg-amber-300 transition-colors shrink-0"
                          >
                            {creationErrorCode === 'STORAGE_QUOTA_EXCEEDED'
                              ? 'Augmenter mon stockage'
                              : 'Recharger mes crédits IA'}
                          </button>
                        )}
                    </div>
                  )}

                  {/* Bottom Control Row — Exact Symmetry of Reference */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2 relative">
                      {/* Circular + button (Import PDF / Word) */}
                      <button
                        type="button"
                        disabled={importingFile}
                        onClick={() => pdfInputRef.current?.click()}
                        title="Importer un fichier PDF ou Word (.docx)"
                        aria-label="Importer un fichier PDF ou Word"
                        className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] flex items-center justify-center text-zinc-300 hover:text-white transition-colors shrink-0 disabled:opacity-50"
                      >
                        {importingFile ? (
                          <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                      </button>

                      {/* Sculpted "Formats" dropdown pill */}
                      <div ref={toolsMenuRef} className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setToolsMenuOpen((v) => !v);
                            setModeMenuOpen(false);
                            setProfileMenuOpen(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                          <span>Formats</span>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                        </button>

                        {toolsMenuOpen && (
                          <div className="absolute left-0 bottom-11 w-56 rounded-2xl bg-[#151A24] border border-white/[0.11] shadow-[0_18px_42px_rgba(0,0,0,0.75)] p-1.5 z-40">
                            {MODE_OPTIONS.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleSelectFormat(opt.id, false)}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                                  selectedCategory === opt.id
                                    ? 'bg-white/[0.10] text-white'
                                    : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Sculpted "Rédaction détaillée" toggle */}
                      <button
                        type="button"
                        onClick={() => setDeepMode((v) => !v)}
                        title="Rédaction plus riche, plus détaillée et prête à imprimer ou publier"
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] text-xs font-medium transition-colors whitespace-nowrap ${
                          deepMode
                            ? 'bg-cyan-400/15 border-cyan-300/35 text-cyan-100'
                            : 'bg-white/[0.06] border-white/[0.10] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Feather className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Rédaction détaillée</span>
                        <span className="sm:hidden">Détaillé</span>
                      </button>

                      {/* Sélecteur de modèle IA StudyCloud (Tableau de bord Admin) */}
                      {aiModels.length > 0 && onSelectModel && onSelectPowerLevel && (
                        <AiModelPowerSelector
                          models={aiModels}
                          selectedModelId={selectedModelId}
                          powerLevel={powerLevel}
                          onSelectModel={onSelectModel}
                          onSelectPowerLevel={onSelectPowerLevel}
                          hasPurchasedCredits={hasPurchasedCredits}
                          onRequirePaidCredits={() => onOpenPricing?.('ai')}
                          disabled={creating}
                          direction="up"
                          align="left"
                          compact
                          theme="dark"
                          fallbackLabel="IA Plume"
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {/* Voice dictation pill */}
                      {speechSupported && (
                        <button
                          type="button"
                          onClick={toggleVoice}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] text-xs font-medium transition-colors whitespace-nowrap ${
                            listening
                              ? 'bg-red-500/20 border-red-400/40 text-red-200'
                              : 'bg-white/[0.06] hover:bg-white/[0.11] border-white/[0.10] text-zinc-200'
                          }`}
                        >
                          {listening ? (
                            <MicOff className="w-3.5 h-3.5" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" />
                          )}
                          <span>{listening ? 'Écoute…' : 'Voix'}</span>
                        </button>
                      )}

                      {/* Crisp Solid White Circular Send Button */}
                      <button
                        type="submit"
                        disabled={!prompt.trim() || creating}
                        title="Créer le document"
                        aria-label="Créer le document"
                        className="w-9 h-9 rounded-full bg-white hover:bg-zinc-100 disabled:bg-zinc-700 disabled:text-zinc-500 text-[#0B0D12] shadow-[0_6px_18px_rgba(255,255,255,0.22)] flex items-center justify-center transition-all shrink-0"
                      >
                        {creating ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4 -ml-0.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </form>

                {/* BOTTOM 6 CRISP SQUARE IDEA CARDS (Populates Home Composer Directly) */}
                <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {HERO_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        disabled={creating}
                        onClick={() => handlePrefillHomeIdea(card.quickPrompt, card.category)}
                        className="group text-left rounded-[2px] bg-gradient-to-b from-[#1B212E] to-[#12161F] hover:from-[#212838] hover:to-[#151A25] border border-white/[0.10] hover:border-cyan-300/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_12px_26px_rgba(0,0,0,0.48)] p-4 flex flex-col justify-between gap-4 transition-all hover:-translate-y-0.5 disabled:opacity-50"
                      >
                        <div className="flex items-center justify-between">
                          <div className="w-8 h-8 rounded-[2px] bg-[#0E121A] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center text-zinc-300 group-hover:text-cyan-300 transition-colors">
                            <Icon className="w-4 h-4" />
                          </div>
                          <ArrowUpRight className="w-4 h-4 text-zinc-500 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                        </div>

                        <div className="space-y-1">
                          <h2 className="text-[13.5px] font-semibold text-white tracking-tight">
                            {card.title}
                          </h2>
                          <p className="text-[11.5px] text-zinc-400 leading-relaxed line-clamp-2">
                            {card.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* READY-TO-USE TEMPLATES LIBRARY (Crisp Square 3-Column Grid) */}
            {activeTab === 'models' && (
              <div className="max-w-[980px] mx-auto py-4 space-y-6">
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-xl font-semibold text-white tracking-tight">
                        {focusedModelCategory === 'all'
                          ? 'Bibliothèque de modèles prêts à l’emploi'
                          : CATEGORY_FILTER_TABS.find((t) => t.id === focusedModelCategory)
                              ?.label ?? 'Modèles prêts à l’emploi'}
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Sélectionnez un modèle mis en page pour l’ouvrir instantanément dans le
                        studio et le personnaliser.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-zinc-400 px-2.5 py-1 rounded-[2px] bg-white/[0.04] border border-white/[0.08]">
                      {visibleTemplates.length}{' '}
                      {visibleTemplates.length > 1 ? 'modèles' : 'modèle'}
                    </span>
                  </div>

                  {/* Crisp Square Category Filter Bar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CATEGORY_FILTER_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFocusedModelCategory(tab.id)}
                        className={`px-3 py-1.5 rounded-[2px] text-xs font-medium transition-colors whitespace-nowrap ${
                          focusedModelCategory === tab.id
                            ? 'bg-white text-[#0B0D12] shadow-[0_4px_14px_rgba(255,255,255,0.16)]'
                            : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10] border border-white/[0.08]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {creating && (
                  <div className="rounded-[2px] bg-cyan-950/35 border border-cyan-400/30 px-4 py-3 flex items-center gap-2.5 text-xs text-cyan-100">
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                    <span>Préparation de votre création et ouverture du studio…</span>
                  </div>
                )}

                {/* Crisp Architectural Square 3-Column Professional Model Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {visibleTemplates.map((tpl) => (
                    <article
                      key={tpl.id}
                      className="group rounded-[2px] bg-gradient-to-b from-[#171C27] to-[#11151E] border border-white/[0.10] hover:border-cyan-300/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_14px_30px_rgba(0,0,0,0.48)] flex flex-col overflow-hidden transition-all hover:-translate-y-0.5"
                    >
                      {/* Fixed-Height Miniature Document Stage */}
                      <div className="h-[192px] bg-[#0B0E15] border-b border-white/[0.08] relative flex items-center justify-center px-4 py-3 overflow-hidden shrink-0">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                          style={{
                            background: `radial-gradient(circle at 50% 0%, ${tpl.accentColor}40 0%, rgba(11,14,21,0) 74%)`,
                          }}
                        />
                        <span className="absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-none bg-[#121722]/90 border border-white/[0.10] text-[10px] font-mono tabular-nums text-zinc-300">
                          {tpl.pageBadge}
                        </span>
                        <div className="relative z-10 transition-transform duration-300 group-hover:scale-[1.04]">
                          <TemplateArtworkPreview
                            styleId={tpl.coverStyle}
                            accentColor={tpl.accentColor}
                            secondaryColor={tpl.secondaryColor}
                            header={tpl.previewHeader}
                            title={tpl.previewTitle}
                            subtitle={tpl.previewSubtitle}
                            leftLogo={tpl.leftLogoLabel}
                            rightLogo={tpl.rightLogoLabel}
                            badgeText={tpl.badgeText}
                          />
                        </div>
                      </div>

                      {/* Uniform Card Content + Sharp Bottom CTA */}
                      <div className="p-4 flex-1 flex flex-col">
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-cyan-300/90 truncate">
                          {tpl.formatTag}
                        </p>
                        <h3 className="text-[14px] font-semibold text-white tracking-tight leading-snug mt-1.5 line-clamp-2">
                          {tpl.title}
                        </h3>
                        <p className="text-[11.5px] text-zinc-400 leading-relaxed mt-1.5 line-clamp-3">
                          {tpl.summary}
                        </p>

                        <div className="mt-auto pt-4">
                          <button
                            type="button"
                            onClick={() => onCreateFromTemplate(tpl)}
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-[2px] bg-white hover:bg-zinc-100 text-[#0B0D12] text-xs font-semibold shadow-[0_6px_16px_rgba(255,255,255,0.14)] transition-colors whitespace-nowrap"
                          >
                            <span>Utiliser ce modèle</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}

            {/* PROMPTS IDEAS LIBRARY (Split 2-Half Crisp Square Cards with Subject-Matched Visuals on Top) */}
            {activeTab === 'ideas' && (
              <div className="max-w-[980px] mx-auto py-4 space-y-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-xl font-semibold text-white tracking-tight">
                        Idées de prompts
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Cliquez sur une idée pour revenir à l’accueil avec le champ déjà rempli —
                        prêt à lancer, modifier ou compléter à la voix.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-zinc-400 px-2.5 py-1 rounded-[2px] bg-white/[0.04] border border-white/[0.08]">
                      {filteredPromptIdeas.length}{' '}
                      {filteredPromptIdeas.length > 1 ? 'idées' : 'idée'}
                    </span>
                  </div>

                  {/* Crisp Square Search Bar */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={ideasSearch}
                      onChange={(e) => setIdeasSearch(e.target.value)}
                      placeholder="Rechercher un prompt par thème (ex. BTS, e-book, devis, roman, CV, certificat, business plan)…"
                      className="w-full pl-10 pr-9 py-2.5 rounded-[2px] bg-[#141923] border border-white/[0.11] focus:border-cyan-400/50 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    />
                    {ideasSearch && (
                      <button
                        type="button"
                        onClick={() => setIdeasSearch('')}
                        aria-label="Effacer la recherche"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Crisp Square Category Filter Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CATEGORY_FILTER_TABS.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setIdeasCategory(tab.id)}
                        className={`px-3 py-1.5 rounded-[2px] text-xs font-medium transition-colors whitespace-nowrap ${
                          ideasCategory === tab.id
                            ? 'bg-white text-[#0B0D12] shadow-[0_4px_14px_rgba(255,255,255,0.16)]'
                            : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10] border border-white/[0.08]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredPromptIdeas.length === 0 ? (
                  <div className="rounded-[2px] bg-[#141923] border border-white/[0.09] p-8 text-center space-y-2">
                    <p className="text-sm font-medium text-zinc-200">
                      Aucune idée ne correspond à « {ideasSearch} »
                    </p>
                    <p className="text-xs text-zinc-500">
                      Essayez un autre mot-clé ou réinitialisez les filtres pour parcourir toutes
                      les idées.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIdeasSearch('');
                        setIdeasCategory('all');
                      }}
                      className="mt-2 inline-flex items-center px-3.5 py-1.5 rounded-[2px] bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
                    >
                      Tout afficher
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredPromptIdeas.map((idea) => (
                      <button
                        key={idea.id}
                        type="button"
                        onClick={() => handleSelectPromptIdea(idea)}
                        className="group text-left rounded-[2px] bg-gradient-to-b from-[#171C27] to-[#11151E] border border-white/[0.10] hover:border-cyan-300/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_12px_26px_rgba(0,0,0,0.45)] flex flex-col overflow-hidden transition-all hover:-translate-y-0.5"
                      >
                        {/* TOP HALF: Subject-Matched Editorial Visual Banner */}
                        <div className="relative h-[132px] w-full bg-[#0A0E15] border-b border-white/[0.08] overflow-hidden shrink-0">
                          <img
                            src={idea.image}
                            alt={idea.title}
                            loading="lazy"
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D1119]/80 via-transparent to-black/25"
                          />
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-none bg-[#0D1119]/90 border border-white/[0.14] text-[10px] font-medium text-zinc-200">
                            {idea.tag}
                          </span>
                          <span className="absolute bottom-2 left-2.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-cyan-300 drop-shadow">
                            {idea.groupLabel}
                          </span>
                        </div>

                        {/* BOTTOM HALF: Compact Text Panel (Readable Size, Compact Block) */}
                        <div className="p-3.5 flex-1 flex flex-col gap-2 w-full">
                          <h3 className="text-[13.5px] font-semibold text-white tracking-tight leading-snug group-hover:text-cyan-100 transition-colors line-clamp-2">
                            {idea.title}
                          </h3>
                          <p className="text-[12px] text-zinc-400 leading-relaxed line-clamp-2">
                            {idea.prompt}
                          </p>
                          <div className="mt-auto pt-2.5 border-t border-white/[0.07] flex items-center justify-between gap-2 w-full">
                            <span className="text-[11px] text-zinc-500 truncate">
                              Insérer dans le champ
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-white group-hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0">
                              <span>Utiliser</span>
                              <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                            </span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* PROJECTS GRID VIEW (Miniature Workspace Captures + Crisp Square Cards + Search Bar) */}
            {activeTab === 'projects' && (
              <div className="max-w-[980px] mx-auto py-4 space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="text-xl font-semibold text-white tracking-tight">
                      Mes créations
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Aperçu direct de l’espace de travail et de la première page de chacun de vos
                      projets.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono tabular-nums text-zinc-400 px-2.5 py-2 rounded-[2px] bg-white/[0.04] border border-white/[0.08]">
                      {visibleCreations.length}{' '}
                      {visibleCreations.length > 1 ? 'projets' : 'projet'}
                    </span>
                    <button
                      type="button"
                      disabled={importingFile}
                      onClick={() => pdfInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.10] text-xs font-medium text-zinc-100 transition-colors disabled:opacity-50"
                    >
                      {importingFile ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{importingFile ? 'Traitement…' : 'Importer PDF / Word'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('dashboard')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[2px] bg-white text-[#0B0D12] hover:bg-zinc-100 text-xs font-semibold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nouvelle création</span>
                    </button>
                  </div>
                </div>

                {/* Dedicated Search Bar for Mes créations */}
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={projectsSearch}
                    onChange={(e) => setProjectsSearch(e.target.value)}
                    placeholder="Rechercher dans mes créations (titre, format, fichier PDF)…"
                    className="w-full pl-10 pr-9 py-2.5 rounded-[2px] bg-[#141923] border border-white/[0.11] focus:border-cyan-400/50 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  />
                  {projectsSearch && (
                    <button
                      type="button"
                      onClick={() => setProjectsSearch('')}
                      aria-label="Effacer la recherche"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {projects.length === 0 ? (
                  <div className="rounded-[2px] bg-gradient-to-b from-[#171C27] to-[#11151E] border border-white/[0.10] p-6 flex flex-col sm:flex-row items-center gap-6">
                    {/* Miniature Blank Workspace Capture */}
                    <div className="w-full sm:w-[270px] h-[176px] border border-white/[0.10] bg-[#090C12] flex flex-col overflow-hidden shrink-0">
                      <div className="h-[20px] bg-[#0D111A] border-b border-white/[0.08] px-2 flex items-center justify-between text-[5.5px] text-zinc-400">
                        <span>← Accueil</span>
                        <span className="text-zinc-200 font-semibold">Nouveau document</span>
                        <span>Aperçu</span>
                      </div>
                      <div className="flex-1 flex min-h-0">
                        <div className="w-[32%] bg-[#0E131D] border-r border-white/[0.08] p-1.5 flex flex-col justify-between">
                          <span className="text-[5.5px] text-zinc-300 font-semibold">Assistant</span>
                          <div className="h-3.5 bg-[#141925] border border-white/[0.08]" />
                        </div>
                        <div className="flex-1 bg-[#181F2D] flex items-center justify-center p-2">
                          <div className="w-[78px] h-[108px] bg-white shadow-[0_8px_18px_rgba(0,0,0,0.55)]" />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 text-center sm:text-left">
                      <h3 className="text-base font-semibold text-white">
                        Votre bibliothèque est prête
                      </h3>
                      <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                        Commencez depuis l’accueil, choisissez un modèle prêt à l’emploi ou
                        importez un PDF existant pour voir apparaître vos créations ici.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('models')}
                        className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[2px] bg-white text-[#0B0D12] text-xs font-semibold hover:bg-zinc-100 transition-colors"
                      >
                        <span>Explorer les modèles</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : visibleCreations.length === 0 ? (
                  <div className="rounded-[2px] bg-[#141923] border border-white/[0.09] p-8 text-center space-y-2">
                    <p className="text-sm font-medium text-zinc-200">
                      Aucune création ne correspond à « {projectsSearch} »
                    </p>
                    <p className="text-xs text-zinc-500">
                      Vérifiez l’orthographe ou réinitialisez la recherche pour afficher tous vos
                      projets.
                    </p>
                    <button
                      type="button"
                      onClick={() => setProjectsSearch('')}
                      className="mt-2 inline-flex items-center px-3.5 py-1.5 rounded-[2px] bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
                    >
                      Tout afficher
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {visibleCreations.map((project) => (
                      <article
                        key={project.id}
                        className="group rounded-[2px] bg-gradient-to-b from-[#171C27] to-[#11151E] border border-white/[0.10] hover:border-cyan-300/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_14px_30px_rgba(0,0,0,0.48)] flex flex-col overflow-hidden transition-all hover:-translate-y-0.5"
                      >
                        {/* Live Miniature Workspace Screenshot Capture (Header + Assistant + Page 1) */}
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="h-[192px] w-full bg-[#090C12] border-b border-white/[0.09] relative overflow-hidden shrink-0 block"
                        >
                          <ProjectWorkspaceCapturePreview project={project} />
                        </button>

                        {/* Card Details & Actions */}
                        <div className="p-4 flex-1 flex flex-col">
                          <button
                            type="button"
                            onClick={() => onOpenProject(project.id)}
                            className="text-left space-y-1 flex-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-cyan-300/90 truncate">
                                {project.sourceFormat === 'docx' || project.mode === 'docx-imported'
                                  ? 'Word importé · Modifiable'
                                  : project.sourceFormat === 'pdf' || project.mode === 'pdf-imported'
                                    ? 'PDF importé · Modifiable'
                                    : CATEGORY_LABELS[project.category]}
                              </span>
                              <span className="text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
                                {project.pageCount} {project.pageCount > 1 ? 'pages' : 'page'}
                              </span>
                            </div>
                            <p className="text-[14px] font-semibold text-white leading-snug line-clamp-2">
                              {project.title}
                            </p>
                            <p className="text-[11.5px] text-zinc-400 line-clamp-2 leading-relaxed">
                              {project.subtitle}
                            </p>
                          </button>

                          <div className="mt-4 pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                            <span className="truncate">
                              Modifié le {formatShortDate(project.updatedAt)}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenProject(project.id)}
                                className="px-2.5 py-1 rounded-[2px] bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-semibold text-white transition-colors"
                              >
                                Ouvrir
                              </button>
                              {!project.pinned && (
                                <>
                                  {project.mode === 'creative' && (
                                    <button
                                      type="button"
                                      onClick={() => onDuplicateProject(project.id)}
                                      title="Dupliquer"
                                      aria-label="Dupliquer"
                                      className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-[2px] transition-colors"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onDeleteProject(project.id)}
                                    title="Supprimer"
                                    aria-label="Supprimer"
                                    className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-red-500/10 rounded-[2px] transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
