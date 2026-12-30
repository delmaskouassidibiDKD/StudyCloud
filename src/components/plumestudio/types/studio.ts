export type ProjectCategory =
  | 'rapport'
  | 'ebook'
  | 'cv'
  | 'certificat'
  | 'fiction'
  | 'devis'
  | 'pdf';

export type ProjectMode = 'creative' | 'pdf-builtin' | 'pdf-imported' | 'docx-imported';

export type DocumentTheme = 'editorial' | 'moderne' | 'certificat' | 'livre';

export type PageOrientation = 'portrait' | 'landscape';

export interface TableBlockData {
  title?: string;
  headers: string[];
  rows: string[][];
  highlightRows?: number[];
  highlightColor?: string;
}

export interface SignatureBlockData {
  leftLabel: string;
  leftName: string;
  rightLabel: string;
  rightName: string;
  placeAndDate?: string;
}

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  highlight?: string;
}

export interface BlockTextStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  highlight?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
}

export interface DocBlock {
  id: string;
  type:
    | 'heading'
    | 'paragraph'
    | 'bullets'
    | 'quote'
    | 'dialogue'
    | 'table'
    | 'image'
    | 'signature';
  title?: string;
  text?: string;
  runs?: TextRun[];
  style?: BlockTextStyle;
  speaker?: string;
  stageDirection?: string;
  items?: string[];
  table?: TableBlockData;
  imageUrl?: string;
  imageId?: string;
  widthCm?: number;
  maxHeightCm?: number;
  align?: 'left' | 'center' | 'right';
  caption?: string;
  accentColor?: string;
  signature?: SignatureBlockData;
}

export interface DocSection {
  id: string;
  title: string;
  subtitle?: string;
  blocks: DocBlock[];
}

export type CoverDesignStyle =
  // 10 Rapports & Mémoires
  | 'rapport-bts-tricolore'
  | 'rapport-memoire-academique'
  | 'rapport-split-vertical'
  | 'rapport-geometrique-diagonale'
  | 'rapport-dark-executif'
  | 'rapport-vague-institutionnelle'
  | 'rapport-suisse-grille'
  | 'rapport-cadre-chevron'
  | 'rapport-bandeau-central'
  | 'rapport-scientifique-double'
  // 10 E-books & Guides PDF
  | 'ebook-luxe-or'
  | 'ebook-magazine-editorial'
  | 'ebook-diagonale-impact'
  | 'ebook-botanique-cuisine'
  | 'ebook-bauhaus-geometrique'
  | 'ebook-colonne-dos'
  | 'ebook-tech-futur'
  | 'ebook-cahier-workbook'
  | 'ebook-catalogue-minimal'
  | 'ebook-bandeau-photo'
  // 10 CV & Certificats (5 CV + 5 Certificats)
  | 'cv-sidebar-sombre'
  | 'cv-banniere-geometrique'
  | 'cv-colonne-droite'
  | 'cv-suisse-minimal'
  | 'cv-creatif-portfolio'
  | 'cert-royal-or'
  | 'cert-ruban-coin'
  | 'cert-gala-noir-or'
  | 'cert-bande-gauche'
  | 'cert-moderne-qr'
  // 10 Romans, Contes & Théâtre
  | 'fiction-classique-gal'
  | 'fiction-thriller-noir'
  | 'fiction-theatre-classique'
  | 'fiction-conte-africain'
  | 'fiction-poesie-epuree'
  | 'fiction-chronique-parchemin'
  | 'fiction-scifi-horizon'
  | 'fiction-romance-medaillon'
  | 'fiction-polar-dossier'
  | 'fiction-poche-bicolore'
  // 10 Devis & Dossiers Commerciaux
  | 'devis-technique-tableau'
  | 'devis-agence-bande'
  | 'devis-businessplan-sombre'
  | 'devis-btp-chantier'
  | 'devis-sponsoring-packs'
  | 'devis-appel-offres'
  | 'devis-saas-digital'
  | 'devis-architecte-minimal'
  | 'devis-consulting-suisse'
  | 'devis-startup-pitch';

export interface CreativeDocument {
  title: string;
  subtitle: string;
  author: string;
  organization: string;
  dateLabel: string;
  category: Exclude<ProjectCategory, 'pdf'>;
  theme: DocumentTheme;
  orientation: PageOrientation;
  showBorder: boolean;
  borderStyle?: 'double' | 'single' | 'none';
  showCover: boolean;
  accentColor: string;
  secondaryColor?: string;
  fontFamily?: string;
  marginsCm?: { top: number; right: number; bottom: number; left: number } | number;
  coverStyle?: CoverDesignStyle;
  leftLogoLabel?: string;
  rightLogoLabel?: string;
  badgeText?: string;
  coverImageUrl?: string;
  sections: DocSection[];
}

export interface PlumeQaReport {
  ok: boolean;
  score: number;
  pageCount: number;
  blankPagesRemoved: number;
  tablesChecked: number;
  imagesChecked: number;
  headingsChecked: number;
  issues: string[];
  autoFixesApplied: string[];
  engine: string;
  visionQa?: {
    summary: string;
    issues: string[];
    suggestions: string[];
    creditsDeducted: number;
  };
}

export interface PlumeServerRenderResult {
  ok: boolean;
  engine: string;
  pdfUrl: string | null;
  docxUrl: string | null;
  pdfArtifact?: { id: string; url: string; fileName: string; sizeBytes: number } | null;
  docxArtifact?: { id: string; url: string; fileName: string; sizeBytes: number } | null;
  qaReport: PlumeQaReport;
}

export interface StudioAsset {
  id: string;
  label: string;
  prompt?: string;
  dataUrl: string;
  aspectRatio: '3:4' | '16:9' | '1:1';
  createdAt: string;
}

export type WorkspaceTheme = 'dark' | 'light';

export type PdfOverlayKind =
  | 'replace_text'
  | 'text_box'
  | 'image'
  | 'rect'
  | 'highlight'
  | 'line'
  | 'arrow'
  | 'freehand'
  | 'table';

export interface PdfOverlayItem {
  id: string;
  page: number; // 1-indexed page du PDF original
  kind: PdfOverlayKind;
  xPct: number; // 0..100 % largeur page
  yPct: number; // 0..100 % hauteur page
  wPct: number; // 0..100 %
  hPct: number; // 0..100 %
  text?: string;
  findText?: string;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  bgColor?: string;
  borderColor?: string;
  borderWidth?: number;
  opacity?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
  imageUrl?: string;
  caption?: string;
  points?: Array<{ xPct: number; yPct: number }>;
  strokeWidth?: number;
  table?: TableBlockData;
  createdBy?: 'user' | 'ai';
}

export interface PdfInsertedPage {
  id: string;
  insertAfterPage: number; // 0 = avant page 1 (couverture), N = après page N
  title: string;
  subtitle?: string;
  accentColor?: string;
  body?: string;
  bullets?: string[];
  table?: TableBlockData;
  imageUrl?: string;
  isCover?: boolean;
  author?: string;
  organization?: string;
  dateLabel?: string;
}

export interface WordPatchOp {
  id: string;
  kind: 'replace_text' | 'append_paragraph' | 'append_table' | 'insert_image';
  findText?: string;
  replaceText?: string;
  heading?: string;
  text?: string;
  table?: TableBlockData;
  imageUrl?: string;
  caption?: string;
  createdBy?: 'user' | 'ai';
  createdAt: string;
}

export interface FaithfulVersionPayload {
  overlays: PdfOverlayItem[];
  insertedPages?: PdfInsertedPage[];
  wordPatches?: WordPatchOp[];
  directParagraphEdits?: Record<number, string>;
}

export type PlumeAiActionType =
  | 'REPLACE_TEXT'
  | 'ADD_TEXT_BOX'
  | 'DRAW_SHAPE'
  | 'GENERATE_AND_PLACE_IMAGE'
  | 'INSERT_ATTACHED_IMAGE'
  | 'ADD_TABLE_CARD'
  | 'INSERT_PAGE'
  | 'CREATE_NEW_VERSION'
  | 'EDIT_CREATIVE_DOCUMENT'
  | 'ADD_REVIEW_NOTE'
  | 'UPDATE_BLOCK'
  | 'MOVE_OR_RESIZE_IMAGE'
  | 'UPDATE_THEME'
  | 'INSERT_CARD_OR_TABLE'
  | 'RENDER_DOCUMENT';

export interface PlumeAiProposedAction {
  id: string;
  type: PlumeAiActionType;
  label: string;
  summary: string;
  page?: number;
  payload: Record<string, any>;
}

export interface ProjectVersion {
  id: string;
  label: string;
  description: string;
  createdAt: string;
  kind?: 'creative' | 'pdf-overlay' | 'docx-faithful';
  document?: CreativeDocument;
  faithfulData?: FaithfulVersionPayload;
}

export interface StudioProject {
  id: string;
  title: string;
  subtitle: string;
  category: ProjectCategory;
  mode: ProjectMode;
  pageCount: number;
  createdAt: string;
  updatedAt: string;
  pinned?: boolean;
  fileName?: string;
  sourceFormat?: 'pdf' | 'docx';
  thumbnailDataUrl?: string;
  document?: CreativeDocument;
  assets?: StudioAsset[];
  customVersions?: ProjectVersion[];
  activeCustomVersionId?: string | null;
}

export interface CategoryPreset {
  id: Exclude<ProjectCategory, 'pdf'>;
  title: string;
  subtitle: string;
  defaultTheme: DocumentTheme;
  defaultOrientation: PageOrientation;
  defaultBorder: boolean;
  defaultCover: boolean;
  examples: Array<{
    label: string;
    prompt: string;
  }>;
}

export const CATEGORY_PRESETS: CategoryPreset[] = [
  {
    id: 'rapport',
    title: 'Rapports & Mémoires',
    subtitle: 'BTS, Licence, Master, audits techniques et comptes-rendus structurés.',
    defaultTheme: 'moderne',
    defaultOrientation: 'portrait',
    defaultBorder: true,
    defaultCover: true,
    examples: [
      {
        label: 'Rapport de stage BTS / Licence',
        prompt:
          'Crée une trame complète de rapport de stage professionnel en gestion de projet avec page de garde, introduction, présentation de l’entreprise, missions réalisées, tableau de bilan et conclusion.',
      },
      {
        label: 'Audit technique & recommandations',
        prompt:
          'Rédige un rapport d’audit technique complet sur la maintenance d’un parc informatique d’entreprise avec diagnostic, tableau des priorités, budget estimatif et plan d’action.',
      },
    ],
  },
  {
    id: 'ebook',
    title: 'E-books & Guides PDF à vendre',
    subtitle: 'Livres numériques, formations et guides pratiques prêts à commercialiser.',
    defaultTheme: 'editorial',
    defaultOrientation: 'portrait',
    defaultBorder: false,
    defaultCover: true,
    examples: [
      {
        label: 'E-book business prêt à vendre',
        prompt:
          'Écris un e-book complet intitulé « Réussir son commerce en ligne en Afrique de l’Ouest » avec 4 chapitres pratiques, checklists actionnables, tableau de lancement et conclusion motivante.',
      },
      {
        label: 'Guide pratique de formation',
        prompt:
          'Crée un guide PDF vendable sur la maîtrise de la productivité et la gestion du temps pour étudiants et jeunes entrepreneurs, avec exercices pratiques et méthodes étape par étape.',
      },
    ],
  },
  {
    id: 'cv',
    title: 'CV & Certificats / Diplômes',
    subtitle: 'CV modernes soignés, attestations de formation et diplômes encadrés.',
    defaultTheme: 'certificat',
    defaultOrientation: 'landscape',
    defaultBorder: true,
    defaultCover: false,
    examples: [
      {
        label: 'Certificat de réussite encadré',
        prompt:
          'Crée un certificat officiel de réussite et d’excellence pour une formation professionnelle en Électrotechnique & Maintenance Industrielle, avec formule solennelle, mention Très Bien et double signature.',
      },
      {
        label: 'CV professionnel moderne 1 page',
        prompt:
          'Rédige un CV professionnel moderne et percutant pour un Technicien Supérieur en Électrotechnique junior avec profil, expériences, compétences techniques, formations et langues.',
      },
    ],
  },
  {
    id: 'fiction',
    title: 'Romans, Contes & Théâtre',
    subtitle: 'Chapitres de roman, contes illustrés, nouvelles et pièces avec dialogues.',
    defaultTheme: 'livre',
    defaultOrientation: 'portrait',
    defaultBorder: false,
    defaultCover: true,
    examples: [
      {
        label: 'Roman ou nouvelle en chapitres',
        prompt:
          'Écris les 3 premiers chapitres d’un roman captivant intitulé « Les Lumières d’Abidjan », suivant un jeune ingénieur ambitieux qui tente de lancer sa propre invention.',
      },
      {
        label: 'Pièce de théâtre (Acte I)',
        prompt:
          'Écris l’Acte I d’une pièce de théâtre contemporaine en 3 scènes avec didascalies et dialogues vivants autour d’une réunion de famille pleine de rebondissements.',
      },
      {
        label: 'Conte moderne illustré',
        prompt:
          'Écris un beau conte philosophique africain en 3 chapitres sur le courage, la patience et la transmission du savoir, destiné aux jeunes lecteurs et aux familles.',
      },
    ],
  },
  {
    id: 'devis',
    title: 'Devis & Dossiers commerciaux',
    subtitle: 'Propositions clients, devis chiffrés et présentations d’offres pro.',
    defaultTheme: 'moderne',
    defaultOrientation: 'portrait',
    defaultBorder: true,
    defaultCover: true,
    examples: [
      {
        label: 'Devis technique chiffré (FCFA)',
        prompt:
          'Crée un devis commercial professionnel pour une prestation de câblage électrique et mise aux normes d’atelier avec tableau détaillé des quantités, prix unitaires en FCFA, total HT/TTC et conditions de paiement.',
      },
      {
        label: 'Proposition commerciale client',
        prompt:
          'Rédige un dossier de proposition commerciale pour une agence digitale proposant la création d’un site web et une stratégie réseaux sociaux, avec calendrier et grille tarifaire.',
      },
    ],
  },
];

export const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  rapport: 'Rapport & Mémoire',
  ebook: 'E-book & Guide',
  cv: 'CV & Candidature',
  certificat: 'Certificat & Diplôme',
  fiction: 'Livre & Théâtre',
  devis: 'Devis & Dossier',
  pdf: 'Document PDF',
};
