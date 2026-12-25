/**
 * StudyCloud — NoteFlow École : Assistant Delmas (clone UX exact de TeacherDelmasAssistantDrawer + 14 bras École)
 * - Même panneau latéral sombre (#1e2024), même en-tête (Historique, +, Dossier, sélecteur IA `moyennes`, Langue, Fermer)
 * - Même champ de saisie avec liseré arc-en-ciel, bouton + import images/PDF/Word/Excel/CSV/Audio/Vidéo, collage Ctrl+V, glisser-déposer
 * - Même gestion native du clavier mobile (visualViewport + virtualKeyboard -> le champ remonte proprement au-dessus du clavier)
 * - 14 bras réels connectés en direct à la base D1 de l'établissement (structure, professeurs, collaborateurs, relevés, notes, dossiers Ministère)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  Copy,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Menu,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { DelmasRobot } from '../../DelmasRobot';
import { NoteFlow3DIcon } from '../../HomeApp3DIcons';
import { MathText } from '../../MathText';
import { AiModelPowerSelector } from '../../AiModelPowerSelector';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../../services/appAiModelsService';
import {
  getAiBillingConfig,
  getActiveTokensPerCredit,
  getGeminiApiKey,
  getOpenRouterPublicStatus,
  getUserAiCreditsLive,
  sendChatMessageToAi,
  formatConsumedCreditsDisplay,
  type OpenRouterPublicStatus,
} from '../../../services/api';
import { buildAiIdentityInstruction, resolveAssistantDisplayName } from '../../../utils/aiIdentity';
import {
  blobToBase64,
  extractDocumentDetails,
  resolveImageBase64,
} from '../../../services/documentTextExtractor';
import { extractVideoKeyframesFast } from '../../../utils/assistantMultimodalExtractor';
import {
  DELMAS_UPLOAD_LIMITS,
  SUPPORTED_DELMAS_LANGUAGES,
  validateDelmasFileSelection,
} from '../../../utils/teacherDelmasActionEngine';
import {
  addSchoolMember,
  applySchoolStructurePlan,
  bulkDeleteGradeSubmissions,
  bulkDeleteSchoolStructureItems,
  bulkDeleteSchoolTeachers,
  createSchoolTeacher,
  deleteOfficialExportPack,
  listOfficialExportPacks,
  removeSchoolMember,
  reviewGradeSubmission,
  updateSchoolMemberRole,
  updateSchoolSpace,
  updateSchoolStructureItem,
  updateSchoolTeacher,
  updateSubmissionStudents,
  type OfficialExportPackItem,
  type SchoolAdminRole,
  type SchoolWorkspaceResponse,
  type StructuredStudentRecord,
} from '../../../services/noteflowSchoolsApi';

interface SchoolDelmasAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: SchoolWorkspaceResponse | null;
  onWorkspaceChanged?: () => void | Promise<void>;
  onWorkspaceMutated?: () => void | Promise<void>;
}

interface SchoolAttachmentItem {
  id: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  sizeBytes: number;
  extractedText: string;
  previewDataUrl?: string;
  imageBase64?: string;
  audioBase64?: string;
  documentBase64?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
  createdAt: number;
}

interface SchoolChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  appliedSummaries?: string[];
  attachments?: Array<{
    id: string;
    fileName: string;
    fileType: string;
    mimeType: string;
    sizeBytes?: number;
    previewDataUrl?: string;
  }>;
  reaction?: 'like' | 'dislike' | null;
  tokens?: number;
  credits?: number;
  credits_deducted?: number;
  isStreaming?: boolean;
  isError?: boolean;
  createdAt: number;
}

interface StoredSchoolConversation {
  id: string;
  schoolId: string;
  title: string;
  isPinned: boolean;
  messages: SchoolChatMessage[];
  filesCount: number;
  createdAt: number;
  updatedAt: number;
}

type SchoolAiAction =
  | {
      type: 'apply_structure_plan';
      levels?: Array<{ name: string; classes?: string[] }>;
      terms?: string[];
      globalSubjects?: Array<{ name: string; coefficient?: number; targetLevels?: string[] }>;
    }
  | {
      type: 'update_structure_item';
      itemId: string;
      name?: string;
      coefficient?: number | null;
      parentId?: string | null;
    }
  | {
      type: 'delete_structure_items';
      ids: string[];
    }
  | {
      type: 'update_school_profile';
      name?: string;
      shortName?: string;
      motto?: string;
      city?: string;
      country?: string;
      district?: string;
      address?: string;
      phone?: string;
      email?: string;
      ministryCode?: string;
      activeAcademicYear?: string;
      gradingScale?: number;
    }
  | {
      type: 'add_teacher';
      fullName: string;
      email: string;
      phone?: string;
      speciality?: string;
      secretCode?: string;
      assignments?: Array<{ levelName: string; className: string; subjectName: string }>;
      assignedClasses?: string[];
      assignedSubjects?: string[];
    }
  | {
      type: 'update_teacher';
      teacherId: string;
      fullName?: string;
      email?: string;
      phone?: string;
      speciality?: string;
      status?: 'active' | 'suspended';
      assignments?: Array<{ levelName: string; className: string; subjectName: string }>;
      assignedClasses?: string[];
      assignedSubjects?: string[];
    }
  | {
      type: 'delete_teachers';
      ids: string[];
    }
  | {
      type: 'add_collaborator';
      fullName: string;
      email: string;
      role?: SchoolAdminRole;
    }
  | {
      type: 'update_collaborator_role';
      memberId: string;
      role: SchoolAdminRole;
    }
  | {
      type: 'remove_collaborator';
      memberId: string;
    }
  | {
      type: 'review_submission';
      submissionId: string;
      status: 'validated' | 'needs_revision' | 'submitted';
      reviewComment?: string;
    }
  | {
      type: 'update_submission_students';
      submissionId: string;
      students: StructuredStudentRecord[];
    }
  | {
      type: 'delete_submissions';
      ids: string[];
    }
  | {
      type: 'delete_official_exports';
      ids: string[];
    };

const SCHOOL_AI_CAPABILITIES: Array<{ title: string; detail: string; prompt: string }> = [
  {
    title: 'Créer niveaux, classes, matières & trimestres',
    detail: 'De la 6e à la Terminale, primaire ou université — même depuis une photo ou un PDF/Excel.',
    prompt: 'Crée toute la structure complète de la 6e à la Terminale (A et B), les 3 trimestres et les matières principales avec coefficients.',
  },
  {
    title: 'Modifier ou supprimer la structure',
    detail: 'Renommer une classe, ajuster un coefficient, déplacer ou supprimer des éléments en lot.',
    prompt: 'Liste-moi la structure actuelle et dis-moi s’il manque des matières ou coefficients.',
  },
  {
    title: 'Gérer les professeurs & leurs affectations',
    detail: 'Ajouter (vérification nom + email StudyCloud), affecter aux classes/matières, suspendre ou retirer.',
    prompt: 'Fais le point sur tous mes professeurs et indique lesquels n’ont pas encore envoyé leurs notes.',
  },
  {
    title: 'Gérer les collaborateurs administratifs',
    detail: 'Ajouter un Co-Directeur, Censeur ou Secrétaire (nom + email StudyCloud), changer un rôle ou retirer.',
    prompt: 'Affiche la liste de mon équipe administrative et leurs rôles actuels.',
  },
  {
    title: 'Contrôler & corriger les relevés reçus',
    detail: 'Valider un relevé, demander une correction, corriger la moyenne d’un élève ou supprimer des doublons.',
    prompt: 'Analyse tous les relevés reçus : taux de réussite par classe, anomalies et relevés en attente de validation.',
  },
  {
    title: 'Mettre à jour la fiche école & dossiers Ministère',
    detail: 'Modifier profil, année active, code Ministère/DREN, ou nettoyer d’anciens dossiers Ministère archivés.',
    prompt: 'Vérifie la fiche de mon établissement et prépare un bilan complet prêt pour le conseil de classe.',
  },
];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatFileSizeShort(bytes?: number): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

function createSmallImagePreviewDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 220;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(undefined);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/webp', 0.72));
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function createVisionReadyImageDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1360;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(undefined);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let quality = 0.84;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 820_000 && quality > 0.45) {
            quality -= 0.1;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(out);
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

const SCHOOL_CONVS_STORAGE_PREFIX = 'studycloud_school_delmas_convs_v2_';

function loadSchoolConversations(schoolId: string): StoredSchoolConversation[] {
  if (!schoolId || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${SCHOOL_CONVS_STORAGE_PREFIX}${schoolId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSchoolConversations(schoolId: string, list: StoredSchoolConversation[]): void {
  if (!schoolId || typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${SCHOOL_CONVS_STORAGE_PREFIX}${schoolId}`, JSON.stringify(list.slice(0, 40)));
  } catch {}
}

function getWelcomeCopyForSchool(langCode: string, schoolName?: string): {
  title: string;
  subtitle: string;
  placeholder: string;
} {
  const hour = new Date().getHours();
  const isEvening = hour >= 18 || hour < 5;
  if (langCode === 'en') {
    return {
      title: `${isEvening ? 'Good evening' : 'Hello'}! How can I assist ${schoolName || 'your school'}?`,
      subtitle: 'Send photos, PDF/Excel files, ask for analytics, or let me create, edit, and organize your school.',
      placeholder: 'Write a message, attach a photo/document, or ask for an action...',
    };
  }
  return {
    title: `${isEvening ? 'Bonsoir' : 'Bonjour'} ! Comment puis-je aider ${schoolName || 'votre établissement'} ?`,
    subtitle: 'Envoyez une image, un PDF ou un Excel, ou demandez-moi de créer, modifier, valider ou supprimer directement dans votre école.',
    placeholder: 'Écrivez un message, importez une image/fichier ou demandez une action...',
  };
}

function buildSchoolSnapshotForAi(
  workspace: SchoolWorkspaceResponse | null,
  exportPacks: OfficialExportPackItem[]
): string {
  if (!workspace?.school) {
    return "Aucun établissement n'est encore ouvert.";
  }
  const s = workspace.school;
  const levels = workspace.structure.filter((i) => i.kind === 'level');
  const classes = workspace.structure.filter((i) => i.kind === 'class');
  const subjects = workspace.structure.filter((i) => i.kind === 'subject');
  const terms = workspace.structure.filter((i) => i.kind === 'term');

  const levelMap = new Map(levels.map((l) => [l.id, l.name]));
  const teachers = workspace.teachers || [];
  const members = workspace.members || [];
  const subs = workspace.submissions || [];

  const compactSubs = subs.slice(0, 80).map((sub) => ({
    id: sub.id,
    level: sub.levelName,
    className: sub.className,
    subject: sub.subjectName,
    term: sub.termLabel,
    teacher: sub.teacherName,
    status: sub.status,
    classAverage: sub.structuredData?.classAverage ?? null,
    passRate: sub.structuredData?.passRate ?? null,
    studentCount: sub.structuredData?.studentCount ?? sub.structuredData?.students?.length ?? 0,
    students: (sub.structuredData?.students || []).slice(0, 60).map((st) => ({
      name: st.name,
      matricule: st.matricule || '',
      average: st.average,
      rank: st.rank || '',
      mention: st.mention || '',
    })),
  }));

  return JSON.stringify({
    school: {
      id: s.id,
      name: s.name,
      shortName: s.shortName,
      schoolCode: s.schoolCode,
      ministryCode: s.ministryCode,
      motto: s.motto,
      city: s.city,
      country: s.country,
      district: s.district,
      address: s.address,
      phone: s.phone,
      email: s.email,
      activeAcademicYear: s.activeAcademicYear,
      gradingScale: s.gradingScale,
      myRole: s.myRole,
    },
    structure: {
      levels: levels.map((l) => ({ id: l.id, name: l.name })),
      classes: classes.map((c) => ({
        id: c.id,
        name: c.name,
        levelId: c.parent_id,
        levelName: (c.parent_id && levelMap.get(c.parent_id)) || 'Général',
      })),
      subjects: subjects.map((m) => ({
        id: m.id,
        name: m.name,
        coefficient: m.coefficient ?? 1,
        levelId: m.parent_id,
        levelName: (m.parent_id && levelMap.get(m.parent_id)) || 'Global',
      })),
      terms: terms.map((t) => ({ id: t.id, name: t.name })),
    },
    teachers: teachers.map((t) => ({
      id: t.id,
      fullName: t.fullName,
      email: t.email,
      phone: t.phone,
      speciality: t.speciality,
      status: t.status,
      assignedClasses: t.assignedClasses,
      assignedSubjects: t.assignedSubjects,
      assignments: t.assignments || [],
    })),
    collaborators: members.map((m) => ({
      id: m.id,
      userId: m.userId,
      name: m.name,
      email: m.email,
      role: m.role,
      isOwner: m.userId === s.ownerUserId,
    })),
    submissions: compactSubs,
    officialExports: exportPacks.slice(0, 30).map((p) => ({
      id: p.id,
      title: p.title,
      termLabel: p.termLabel,
      academicYear: p.academicYear,
      classesCount: p.selectedClasses.length,
    })),
  });
}

function buildSchoolSystemPrompt(
  workspace: SchoolWorkspaceResponse | null,
  exportPacks: OfficialExportPackItem[],
  langCode: string,
  assistantName = 'Assistant Delmas'
): string {
  const snapshotJson = buildSchoolSnapshotForAi(workspace, exportPacks);
  const langName =
    SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === langCode)?.name || 'Français';
  const effectiveName = String(assistantName || 'Assistant Delmas').trim() || 'Assistant Delmas';

  return `Tu es **${effectiveName}**, l'assistant officiel de StudyCloud NoteFlow (Espace Direction École).
${buildAiIdentityInstruction(effectiveName)}
Tu réponds TOUJOURS en ${langName}, de façon claire, directe, professionnelle et structurée.
Tu es directement connecté en temps réel à la base de données D1 de l'établissement actif. Tu as des "bras" (14 actions réelles) qui s'exécutent immédiatement côté serveur.

=== DONNÉES ACTUELLES DE L'ÉTABLISSEMENT (JSON EN DIRECT) ===
${snapshotJson}

=== RÈGLES DES ACTIONS RÉELLES (TES 14 BRAS) ===
Si l'utilisateur te demande de créer, modifier, valider, corriger ou supprimer quelque chose dans l'école (ou d'importer depuis une image/PDF/Excel qu'il vient d'envoyer), écris d'abord ta réponse claire, puis ajoute À LA FIN un bloc JSON strictement délimité par :
\`\`\`school_actions
{ "actions": [ ... ] }
\`\`\`

Types d'actions autorisés :
1. Créer la structure scolaire en lot (niveaux, classes, matières, périodes) :
{ "type": "apply_structure_plan", "levels": [{ "name": "6e", "classes": ["6e A", "6e B"] }], "terms": ["Trimestre 1", "Trimestre 2", "Trimestre 3"], "globalSubjects": [{ "name": "Mathématiques", "coefficient": 4, "targetLevels": ["6e"] }] }

2. Modifier un élément de structure existant (utilise son exact itemId) :
{ "type": "update_structure_item", "itemId": "...", "name": "Nouveau nom", "coefficient": 3 }

3. Supprimer des éléments de structure (utilise les exacts ids) :
{ "type": "delete_structure_items", "ids": ["id1", "id2"] }

4. Modifier le profil de l'établissement :
{ "type": "update_school_profile", "name": "...", "shortName": "...", "motto": "...", "city": "...", "country": "...", "district": "...", "address": "...", "phone": "...", "email": "...", "ministryCode": "...", "activeAcademicYear": "2026 - 2027", "gradingScale": 20 }

5. Ajouter un professeur (OBLIGATOIRE : nom complet StudyCloud exact + email StudyCloud exact) :
{ "type": "add_teacher", "fullName": "Nom Complet", "email": "prof@email.com", "phone": "", "speciality": "Mathématiques", "assignments": [{ "levelName": "6e", "className": "6e A", "subjectName": "Mathématiques" }] }

6. Modifier un professeur existant :
{ "type": "update_teacher", "teacherId": "...", "status": "active", "assignments": [{ "levelName": "6e", "className": "6e A", "subjectName": "Mathématiques" }] }

7. Supprimer un ou plusieurs professeurs :
{ "type": "delete_teachers", "ids": ["tid1"] }

8. Ajouter un collaborateur administratif (OBLIGATOIRE : nom complet StudyCloud exact + email StudyCloud exact ; role: "director" | "censor" | "secretary") :
{ "type": "add_collaborator", "fullName": "Nom Collaborateur", "email": "collab@email.com", "role": "censor" }

9. Changer le rôle d'un collaborateur existant :
{ "type": "update_collaborator_role", "memberId": "...", "role": "director" }

10. Retirer un collaborateur existant :
{ "type": "remove_collaborator", "memberId": "..." }

11. Valider ou demander correction sur un relevé reçu :
{ "type": "review_submission", "submissionId": "...", "status": "validated", "reviewComment": "Validé par la direction" }

12. Modifier les moyennes/notes des élèves d'un relevé reçu (fournir la liste complète des élèves du relevé) :
{ "type": "update_submission_students", "submissionId": "...", "students": [{ "name": "KOUASSI Jean", "matricule": "26-01", "average": 14.5 }] }

13. Supprimer un ou plusieurs relevés reçus :
{ "type": "delete_submissions", "ids": ["subId1"] }

14. Supprimer un ou plusieurs dossiers officiels Ministère archivés :
{ "type": "delete_official_exports", "ids": ["packId1"] }

RÈGLES IMPORTANTES :
- N'invente jamais d'IDs : utilise uniquement les IDs exacts présents dans le JSON ci-dessus.
- Si l'utilisateur demande d'ajouter un professeur ou un collaborateur sans donner son nom complet StudyCloud ET son email StudyCloud, demande-lui poliment les deux informations avant d'émettre l'action.
- Si l'utilisateur envoie une photo ou un fichier (emploi du temps, liste de classes, liste de matières, relevé), extrais toutes les données visibles et propose ou applique directement l'action demandée.
- Si l'utilisateur pose une simple question ou demande une analyse, réponds précisément avec les chiffres réels SANS bloc \`\`\`school_actions\`\`\`.`;
}

function parseSchoolActionsFromReply(raw: string): { cleanText: string; actions: SchoolAiAction[] } {
  const regex = /```(?:school_actions|json)\s*([\s\S]*?)```/i;
  const match = raw.match(regex);
  if (!match) return { cleanText: raw.trim(), actions: [] };

  let actions: SchoolAiAction[] = [];
  try {
    const parsed = JSON.parse(match[1].trim());
    if (Array.isArray(parsed?.actions)) {
      actions = parsed.actions;
    } else if (Array.isArray(parsed)) {
      actions = parsed;
    }
  } catch {
    actions = [];
  }
  const cleanText = raw.replace(regex, '').trim();
  return { cleanText, actions };
}

export const SchoolDelmasAssistantDrawer: React.FC<SchoolDelmasAssistantDrawerProps> = ({
  isOpen,
  onClose,
  workspace,
  onWorkspaceChanged,
  onWorkspaceMutated,
}) => {
  const triggerWorkspaceRefresh = () => {
    void onWorkspaceChanged?.();
    void onWorkspaceMutated?.();
  };
  const school = workspace?.school || null;
  const schoolId = school?.id || 'default';

  const [chatLanguage, setChatLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('studycloud_teacher_delmas_lang') || 'fr';
    } catch {
      return 'fr';
    }
  });
  const [isMainLangMenuOpen, setIsMainLangMenuOpen] = useState(false);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [openConvMenuId, setOpenConvMenuId] = useState<string | null>(null);
  const [isFilesFolderOpen, setIsFilesFolderOpen] = useState(false);
  const [showCapabilitiesPanel, setShowCapabilitiesPanel] = useState(false);

  const [conversations, setConversations] = useState<StoredSchoolConversation[]>(() =>
    loadSchoolConversations(schoolId)
  );
  const [currentConversationId, setCurrentConversationId] = useState<string>(() => makeId('sdconv'));
  const [messages, setMessages] = useState<SchoolChatMessage[]>([]);
  const [conversationFiles, setConversationFiles] = useState<SchoolAttachmentItem[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<SchoolAttachmentItem[]>([]);
  const [isImportingFiles, setIsImportingFiles] = useState(false);
  const [fileUploadWarning, setFileUploadWarning] = useState<string | null>(null);
  const [exportPacks, setExportPacks] = useState<OfficialExportPackItem[]>([]);

  // Champ de saisie & génération
  const [inputValue, setInputValue] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState('Assistant Delmas analyse votre établissement...');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [openCreditsMsgIds, setOpenCreditsMsgIds] = useState<Set<string>>(() => new Set());
  const [tokensPerCredit, setTokensPerCredit] = useState<number>(() => getActiveTokensPerCredit());
  const [isCreditInsufficient, setIsCreditInsufficient] = useState(false);
  const [purchasedCredits, setPurchasedCredits] = useState<number | null>(null);
  const purchasedCreditsRef = useRef<number | null>(null);
  const [giftCredits, setGiftCredits] = useState<number | null>(null);
  const [showPaidCreditsModal, setShowPaidCreditsModal] = useState(false);
  const [powerModeNotice, setPowerModeNotice] = useState<string | null>(null);
  const [powerModeStatus, setPowerModeStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: true,
    isBudgetAvailable: true,
    activeModelId: 'google/gemini-4-neon',
    activeModelName: 'Mode Puissant',
    maxImagesPerCall: 6,
    minUserCreditsRequired: 0.5,
  });

  // Modèles IA identiques aux tableurs professeurs : fetchAppAiModels('moyennes')
  const [moyennesAppModels, setMoyennesAppModels] = useState<AppAiModelOption[]>([]);
  const [selectedMoyennesModelId, setSelectedMoyennesModelId] = useState<string>('');
  const [moyennesPowerLevel, setMoyennesPowerLevel] = useState<AiPowerLevel>('standard');

  const activeMoyennesModel = useMemo(
    () =>
      moyennesAppModels.find(
        (m) => m.id === selectedMoyennesModelId || m.model_id === selectedMoyennesModelId
      ) ||
      moyennesAppModels.find((m) => Number(m.is_default) === 1) ||
      moyennesAppModels[0] ||
      null,
    [moyennesAppModels, selectedMoyennesModelId]
  );

  // Redimensionnement desktop + viewport mobile + clavier virtuel (identique à TeacherDelmasAssistantDrawer)
  const [drawerWidth, setDrawerWidth] = useState<number>(470);
  const [isResizing, setIsResizing] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);

  const mainLangMenuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isUserScrolledUpRef = useRef<boolean>(false);

  const currentChatLangObj =
    SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === chatLanguage) ||
    SUPPORTED_DELMAS_LANGUAGES[0];
  const welcomeCopy = getWelcomeCopyForSchool(chatLanguage, school?.name);

  // Recharger l'historique local quand on change d'école
  useEffect(() => {
    const loaded = loadSchoolConversations(schoolId);
    setConversations(loaded);
    setCurrentConversationId(makeId('sdconv'));
    setMessages([]);
    setConversationFiles([]);
    setPendingAttachments([]);
  }, [schoolId]);

  // Charger les dossiers Ministère de l'école pour que l'IA les connaisse aussi
  useEffect(() => {
    if (!isOpen || !school?.id) return;
    listOfficialExportPacks(school.id)
      .then((packs) => setExportPacks(packs || []))
      .catch(() => {});
  }, [isOpen, school?.id]);

  const resolveActiveUserId = useCallback((): string | undefined => {
    if (typeof window === 'undefined') return undefined;
    try {
      const uid =
        localStorage.getItem('unifolder_user_id') ||
        localStorage.getItem('studycloud_user_id') ||
        '';
      return uid && uid !== 'default-user' ? uid : undefined;
    } catch {
      return undefined;
    }
  }, []);

  // Synchronisation billing & crédits IA en temps réel
  useEffect(() => {
    getAiBillingConfig()
      .then((res) => {
        if (res?.success && res.config?.tokens_per_credit) {
          setTokensPerCredit(Number(res.config.tokens_per_credit));
        }
      })
      .catch(() => {});

    const handleConfigUpdate = (e: any) => {
      if (e?.detail?.tokens_per_credit) setTokensPerCredit(Number(e.detail.tokens_per_credit));
    };
    const handleInsufficient = () => setIsCreditInsufficient(true);
    const handlePurchasedRequired = (e: any) => {
      if (typeof e?.detail?.purchased_remaining === 'number') {
        const paid = Math.max(0, Number(e.detail.purchased_remaining));
        purchasedCreditsRef.current = paid;
        setPurchasedCredits(paid);
      }
      if (typeof e?.detail?.gift_remaining === 'number') {
        setGiftCredits(Math.max(0, Number(e.detail.gift_remaining)));
      }
      setShowPaidCreditsModal(true);
    };
    const handleCreditsUpdated = (e: any) => {
      if (typeof e?.detail?.remaining_balance === 'number') {
        setIsCreditInsufficient(e.detail.remaining_balance <= 0);
      }
      if (typeof e?.detail?.purchased_remaining === 'number') {
        const paid = Math.max(0, Number(e.detail.purchased_remaining));
        purchasedCreditsRef.current = paid;
        setPurchasedCredits(paid);
      }
      if (typeof e?.detail?.gift_remaining === 'number') {
        setGiftCredits(Math.max(0, Number(e.detail.gift_remaining)));
      }
    };

    window.addEventListener('studycloud_billing_config_updated', handleConfigUpdate);
    window.addEventListener('studycloud_insufficient_credits', handleInsufficient);
    window.addEventListener('studycloud_purchased_credits_required', handlePurchasedRequired);
    window.addEventListener('studycloud_user_credits_updated', handleCreditsUpdated);
    return () => {
      window.removeEventListener('studycloud_billing_config_updated', handleConfigUpdate);
      window.removeEventListener('studycloud_insufficient_credits', handleInsufficient);
      window.removeEventListener('studycloud_purchased_credits_required', handlePurchasedRequired);
      window.removeEventListener('studycloud_user_credits_updated', handleCreditsUpdated);
    };
  }, []);

  // Chargement des modèles IA `moyennes` + crédits à l'ouverture
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const sync = async () => {
      let paidLive = purchasedCreditsRef.current ?? 0;
      const uid = resolveActiveUserId();
      if (!uid) {
        purchasedCreditsRef.current = 0;
        setPurchasedCredits(0);
        paidLive = 0;
      } else {
        try {
          const res = await getUserAiCreditsLive(uid);
          if (!cancelled && res?.success && res.credits) {
            const bal = Number(res.credits.balance ?? (res.credits as any).credits_balance ?? 0);
            paidLive = Math.max(0, Number(res.credits.purchased_remaining ?? 0));
            const gift =
              typeof res.credits.gift_remaining === 'number'
                ? Math.max(0, res.credits.gift_remaining)
                : Math.max(0, +(bal - paidLive).toFixed(2));
            purchasedCreditsRef.current = paidLive;
            setPurchasedCredits(paidLive);
            setGiftCredits(gift);
            setIsCreditInsufficient(bal <= 0);
          }
        } catch {}
      }

      fetchAppAiModels('moyennes', { force: true })
        .then((list) => {
          if (cancelled || !Array.isArray(list) || list.length === 0) return;
          setMoyennesAppModels(list);
          const resolved = resolveInitialAppAiSelection('moyennes', list, paidLive > 0);
          if (resolved.model) {
            setSelectedMoyennesModelId(resolved.model.model_id || resolved.model.id);
          }
          setMoyennesPowerLevel(resolved.powerLevel);
        })
        .catch(() => {});

      getOpenRouterPublicStatus()
        .then((st) => {
          if (!cancelled) setPowerModeStatus(st);
        })
        .catch(() => {});
    };

    void sync();
    const handleFocusRefresh = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      void sync();
    };
    window.addEventListener('focus', handleFocusRefresh);
    document.addEventListener('visibilitychange', handleFocusRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleFocusRefresh);
      document.removeEventListener('visibilitychange', handleFocusRefresh);
    };
  }, [isOpen, resolveActiveUserId]);

  // Détection mobile (< 640px)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setIsMobileViewport(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Gestion clavier virtuel mobile IDENTIQUE à TeacherDelmasAssistantDrawer (le champ remonte proprement)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setKeyboardOffset(0);
      setIsKeyboardOpen(false);
      return;
    }

    const handleScrollLock = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
    };

    const readKeyboardHeight = (): number => {
      let vkH = 0;
      if ('virtualKeyboard' in navigator) {
        try {
          vkH = Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0);
        } catch {}
      }
      let vvDiff = 0;
      if (window.visualViewport) {
        const layoutH = window.innerHeight;
        const visualH = window.visualViewport.height;
        const offsetTop = window.visualViewport.offsetTop || 0;
        vvDiff = Math.max(0, Math.round(layoutH - visualH - offsetTop));
      }
      return Math.max(vkH, vvDiff);
    };

    const updateKeyboardMetrics = () => {
      const h = readKeyboardHeight();
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    const onVirtualKeyboardGeometry = (e: any) => {
      const h = Math.round(e?.target?.boundingRect?.height || readKeyboardHeight());
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVirtualKeyboardGeometry);
      } catch {}
    }

    updateKeyboardMetrics();
    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVirtualKeyboardGeometry);
        } catch {}
      }
    };
  }, [isOpen]);

  // Auto-scroll
  useEffect(() => {
    if (messagesScrollRef.current && !isUserScrolledUpRef.current) {
      messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
    }
  }, [messages, isThinking]);

  // Fermer menu langue au clic extérieur
  useEffect(() => {
    if (!isMainLangMenuOpen) return;
    const handleOut = (e: MouseEvent) => {
      if (mainLangMenuRef.current && !mainLangMenuRef.current.contains(e.target as Node)) {
        setIsMainLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOut);
    return () => document.removeEventListener('mousedown', handleOut);
  }, [isMainLangMenuOpen]);

  const handleSelectLanguage = (code: string) => {
    setChatLanguage(code);
    try {
      localStorage.setItem('studycloud_teacher_delmas_lang', code);
    } catch {}
  };

  const persistConversation = useCallback(
    (convId: string, nextMessages: SchoolChatMessage[], filesCount: number) => {
      if (!schoolId || nextMessages.length === 0) return;
      const firstUser = nextMessages.find((m) => m.sender === 'user')?.content || 'Discussion École';
      const title = firstUser.replace(/\s+/g, ' ').trim().slice(0, 56) || 'Discussion École';
      const now = Date.now();
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === convId);
        let next: StoredSchoolConversation[];
        if (idx >= 0) {
          const updated: StoredSchoolConversation = {
            ...prev[idx],
            messages: nextMessages.slice(-40),
            filesCount,
            updatedAt: now,
          };
          next = [updated, ...prev.filter((_, i) => i !== idx)];
        } else {
          next = [
            {
              id: convId,
              schoolId,
              title,
              isPinned: false,
              messages: nextMessages.slice(-40),
              filesCount,
              createdAt: now,
              updatedAt: now,
            },
            ...prev,
          ];
        }
        next.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);
        saveSchoolConversations(schoolId, next);
        return next;
      });
    },
    [schoolId]
  );

  const handleStartNewConversation = () => {
    abortControllerRef.current?.abort();
    setIsThinking(false);
    setCurrentConversationId(makeId('sdconv'));
    setMessages([]);
    setConversationFiles([]);
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setIsHistoryDrawerOpen(false);
  };

  const handleLoadConversation = (conv: StoredSchoolConversation) => {
    abortControllerRef.current?.abort();
    setIsThinking(false);
    setCurrentConversationId(conv.id);
    setMessages(conv.messages || []);
    setPendingAttachments([]);
    setIsHistoryDrawerOpen(false);
  };

  const handleTogglePinConversation = (convId: string) => {
    setConversations((prev) => {
      const next = prev
        .map((c) => (c.id === convId ? { ...c, isPinned: !c.isPinned } : c))
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);
      saveSchoolConversations(schoolId, next);
      return next;
    });
  };

  const handleDeleteConversation = (convId: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== convId);
      saveSchoolConversations(schoolId, next);
      return next;
    });
    if (convId === currentConversationId) {
      handleStartNewConversation();
    }
  };

  // Import multimodal IDENTIQUE à TeacherDelmasAssistantDrawer (images, PDF, Word, Excel, CSV, audio, vidéo)
  const processImportedFiles = async (fileList: File[]) => {
    if (!fileList || fileList.length === 0) return;

    const { acceptedIndices, rejectedReasons } = validateDelmasFileSelection({
      incomingFiles: fileList.map((f) => ({
        name: f.name,
        type: f.type || '',
        size: Number(f.size) || 0,
      })),
      existingPendingFiles: pendingAttachments as any,
      existingConversationFilesCount: conversationFiles.length,
    });

    if (rejectedReasons.length > 0) {
      setFileUploadWarning(rejectedReasons.join(' '));
    } else {
      setFileUploadWarning(null);
    }

    if (acceptedIndices.length === 0) return;
    const validFiles = acceptedIndices.map((idx) => fileList[idx]);
    setIsImportingFiles(true);

    try {
      for (const file of validFiles) {
        const origSize = Math.max(0, Number(file.size) || 0);
        const mime = file.type || 'application/octet-stream';
        const isImg =
          mime.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);
        const isAud =
          mime.startsWith('audio/') ||
          /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name);
        const isVid =
          mime.startsWith('video/') ||
          /\.(mp4|webm|mov|m4v)$/i.test(file.name);

        let extractedText = '';
        let imageBase64: string | undefined;
        let audioBase64: string | undefined;
        let documentBase64: string | undefined;
        let documentImages: Array<{ base64: string; mimeType: string; name?: string }> | undefined;
        let previewDataUrl: string | undefined;
        let fileType = 'document';

        if (isImg) {
          fileType = 'image';
          imageBase64 =
            (await createVisionReadyImageDataUrl(file)) ||
            (await resolveImageBase64(file, `${file.name}_${file.size}`));
          previewDataUrl = (await createSmallImagePreviewDataUrl(file)) || imageBase64;
        } else if (isAud) {
          fileType = 'audio';
          audioBase64 = await blobToBase64(file);
        } else if (isVid) {
          fileType = 'video';
          const { frames } = await extractVideoKeyframesFast(file, 4);
          if (frames.length > 0) {
            documentImages = frames.map((fr, idx) => ({
              base64: fr.base64,
              mimeType: fr.mimeType || 'image/jpeg',
              name: `${file.name} (frame ${idx + 1} @ ${fr.timestamp ?? 0}s)`,
            }));
            previewDataUrl = frames[0].base64;
          }
          extractedText = `Vidéo « ${file.name} » (${frames.length} image(s) clé(s) extraites).`;
        } else {
          const details = await extractDocumentDetails({
            id: `local-${Date.now()}-${file.name}`,
            name: file.name,
            type: mime,
            file,
            blob: file,
            _needsCanvas: mime.includes('pdf') || file.name.toLowerCase().endsWith('.pdf'),
          });
          fileType = details.fileType || 'document';
          extractedText = details.textContent || '';
          documentBase64 = details.documentBase64;
          documentImages = details.documentImages;
        }

        const record: SchoolAttachmentItem = {
          id: makeId('sdfile'),
          fileName: file.name,
          fileType,
          mimeType: mime,
          sizeBytes: origSize,
          extractedText,
          previewDataUrl,
          imageBase64,
          audioBase64,
          documentBase64,
          documentImages,
          createdAt: Date.now(),
        };

        setConversationFiles((prev) => [...prev, record]);
        setPendingAttachments((prev) => [...prev, record]);
      }
    } catch (err: any) {
      setFileUploadWarning(err?.message || "Impossible de lire l'un des fichiers sélectionnés.");
    } finally {
      setIsImportingFiles(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) void processImportedFiles(files);
  };

  const handlePasteInTextarea = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void processImportedFiles(imageFiles);
    }
  };

  // Exécution réelle des 14 bras sur la base D1 de l'école
  const executeSchoolActions = async (actions: SchoolAiAction[]): Promise<string[]> => {
    if (!school || actions.length === 0) return [];
    const summaries: string[] = [];
    let mutated = false;

    for (const act of actions) {
      try {
        if (act.type === 'apply_structure_plan') {
          const levels = (act.levels || [])
            .map((l) => ({
              name: String(l.name || '').trim(),
              classes: Array.isArray(l.classes)
                ? l.classes.map((c) => String(c || '').trim()).filter(Boolean)
                : [],
            }))
            .filter((l) => l.name);
          const terms = (act.terms || []).map((t) => String(t || '').trim()).filter(Boolean);
          const globalSubjects = (act.globalSubjects || [])
            .map((s) => ({
              name: String(s.name || '').trim(),
              coefficient: Number(s.coefficient) > 0 ? Number(s.coefficient) : 1,
              targetLevels: Array.isArray(s.targetLevels)
                ? s.targetLevels.map((x) => String(x || '').trim()).filter(Boolean)
                : levels.map((l) => l.name),
            }))
            .filter((s) => s.name);

          if (levels.length > 0 || terms.length > 0 || globalSubjects.length > 0) {
            const res = await applySchoolStructurePlan(school.id, {
              academicYear: school.activeAcademicYear,
              levels,
              terms,
              globalSubjects,
            });
            mutated = true;
            summaries.push(
              `Structure enregistrée en base : ${res.createdCount} élément(s) ajouté(s)${
                res.skippedCount > 0 ? ` (${res.skippedCount} déjà existant(s))` : ''
              }.`
            );
          }
        } else if (act.type === 'update_structure_item' && act.itemId) {
          await updateSchoolStructureItem(school.id, act.itemId, {
            ...(act.name ? { name: act.name } : {}),
            ...(act.coefficient !== undefined ? { coefficient: act.coefficient } : {}),
            ...(act.parentId !== undefined ? { parentId: act.parentId } : {}),
          });
          mutated = true;
          summaries.push(`Élément de structure mis à jour : ${act.name || act.itemId}.`);
        } else if (act.type === 'delete_structure_items' && Array.isArray(act.ids) && act.ids.length > 0) {
          const res = await bulkDeleteSchoolStructureItems(school.id, act.ids);
          mutated = true;
          summaries.push(`${res.deletedCount} élément(s) de structure supprimé(s).`);
        } else if (act.type === 'update_school_profile') {
          const { type: _t, ...fields } = act;
          await updateSchoolSpace(school.id, fields);
          mutated = true;
          summaries.push("Fiche de l'établissement mise à jour.");
        } else if (act.type === 'add_teacher' && act.fullName && act.email) {
          const res = await createSchoolTeacher(school.id, {
            fullName: act.fullName,
            email: act.email,
            phone: act.phone || '',
            speciality: act.speciality || '',
            customSecretCode: act.secretCode || undefined,
            assignments: Array.isArray(act.assignments) ? act.assignments : undefined,
            assignedClasses: Array.isArray(act.assignedClasses) ? act.assignedClasses : undefined,
            assignedSubjects: Array.isArray(act.assignedSubjects) ? act.assignedSubjects : undefined,
          });
          mutated = true;
          summaries.push(
            `Professeur vérifié et ajouté : ${res.teacher.fullName} (code secret : ${res.issuedSecretCode}).`
          );
        } else if (act.type === 'update_teacher' && act.teacherId) {
          const { type: _t, teacherId, ...fields } = act;
          await updateSchoolTeacher(school.id, teacherId, fields);
          mutated = true;
          summaries.push('Fiche professeur mise à jour.');
        } else if (act.type === 'delete_teachers' && Array.isArray(act.ids) && act.ids.length > 0) {
          const res = await bulkDeleteSchoolTeachers(school.id, act.ids);
          mutated = true;
          summaries.push(`${res.deletedCount} professeur(s) retiré(s).`);
        } else if (act.type === 'add_collaborator' && act.fullName && act.email) {
          const res = await addSchoolMember(school.id, {
            fullName: act.fullName,
            email: act.email,
            role: act.role || 'censor',
          });
          mutated = true;
          summaries.push(`Collaborateur ajouté : ${res.member.name} (${res.member.role}).`);
        } else if (act.type === 'update_collaborator_role' && act.memberId && act.role) {
          await updateSchoolMemberRole(school.id, act.memberId, act.role);
          mutated = true;
          summaries.push(`Rôle du collaborateur mis à jour (${act.role}).`);
        } else if (act.type === 'remove_collaborator' && act.memberId) {
          await removeSchoolMember(school.id, act.memberId);
          mutated = true;
          summaries.push("Collaborateur retiré de l'équipe.");
        } else if (act.type === 'review_submission' && act.submissionId) {
          await reviewGradeSubmission(school.id, act.submissionId, {
            status: act.status,
            reviewComment: act.reviewComment || '',
          });
          mutated = true;
          summaries.push(
            act.status === 'validated'
              ? 'Relevé validé par la direction.'
              : act.status === 'needs_revision'
              ? 'Demande de correction enregistrée sur le relevé.'
              : 'Statut du relevé mis à jour.'
          );
        } else if (
          act.type === 'update_submission_students' &&
          act.submissionId &&
          Array.isArray(act.students)
        ) {
          await updateSubmissionStudents(school.id, act.submissionId, act.students);
          mutated = true;
          summaries.push(`Moyennes corrigées en base (${act.students.length} élève(s) recalculé(s)).`);
        } else if (act.type === 'delete_submissions' && Array.isArray(act.ids) && act.ids.length > 0) {
          const res = await bulkDeleteGradeSubmissions(school.id, act.ids);
          mutated = true;
          summaries.push(`${res.deletedCount} relevé(s) supprimé(s).`);
        } else if (
          act.type === 'delete_official_exports' &&
          Array.isArray(act.ids) &&
          act.ids.length > 0
        ) {
          let deletedCount = 0;
          for (const packId of act.ids) {
            await deleteOfficialExportPack(school.id, packId);
            deletedCount++;
          }
          mutated = true;
          summaries.push(`${deletedCount} dossier(s) Ministère supprimé(s).`);
          listOfficialExportPacks(school.id)
            .then((packs) => setExportPacks(packs || []))
            .catch(() => {});
        }
      } catch (err: any) {
        summaries.push(`⚠ Action non appliquée (${act.type}) : ${err?.message || 'erreur'}`);
      }
    }

    if (mutated) {
      triggerWorkspaceRefresh();
    }
    return summaries;
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsThinking(false);
  };

  const handleSendMessage = async (overrideText?: string) => {
    const rawText = (overrideText !== undefined ? overrideText : inputValue).trim();
    const currentAttachments = [...pendingAttachments];
    if ((!rawText && currentAttachments.length === 0) || isThinking || isImportingFiles) return;

    if (activeMoyennesModel?.paid_credits_only) {
      let livePaid = purchasedCreditsRef.current;
      if (livePaid === null) {
        const uid = resolveActiveUserId();
        if (!uid) {
          livePaid = 0;
          purchasedCreditsRef.current = 0;
          setPurchasedCredits(0);
        } else {
          try {
            const creditsRes = await getUserAiCreditsLive(uid);
            if (creditsRes?.credits) {
              const bal = Number(creditsRes.credits.balance ?? (creditsRes.credits as any).credits_balance ?? 0);
              const paid = Math.max(0, Number(creditsRes.credits.purchased_remaining ?? 0));
              const gift =
                typeof creditsRes.credits.gift_remaining === 'number'
                  ? Math.max(0, creditsRes.credits.gift_remaining)
                  : Math.max(0, +(bal - paid).toFixed(2));
              purchasedCreditsRef.current = paid;
              setPurchasedCredits(paid);
              setGiftCredits(gift);
              setIsCreditInsufficient(bal <= 0);
              livePaid = paid;
            }
          } catch {}
        }
      }
      if ((livePaid ?? 0) <= 0) {
        setShowPaidCreditsModal(true);
        return;
      }
    }

    const promptText =
      rawText ||
      `Analyse ${currentAttachments.length > 1 ? 'ces fichiers joints' : 'ce fichier joint'} et dis-moi ce que tu proposes d'enregistrer dans mon établissement.`;

    if (overrideText === undefined) setInputValue('');
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setShowCapabilitiesPanel(false);
    isUserScrolledUpRef.current = false;

    const userMsg: SchoolChatMessage = {
      id: makeId('sdmsg'),
      sender: 'user',
      content: promptText,
      attachments:
        currentAttachments.length > 0
          ? currentAttachments.map((a) => ({
              id: a.id,
              fileName: a.fileName,
              fileType: a.fileType,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              previewDataUrl: a.previewDataUrl,
            }))
          : undefined,
      createdAt: Date.now(),
    };

    const messagesWithUser = [...messages, userMsg];
    setMessages(messagesWithUser);
    persistConversation(currentConversationId, messagesWithUser, conversationFiles.length);

    const activeAssistantDisplayName = resolveAssistantDisplayName(activeMoyennesModel, 'Assistant Delmas');

    setIsThinking(true);
    setThinkingLabel(
      currentAttachments.some((a) => a.fileType === 'image')
        ? `${activeAssistantDisplayName} lit votre image...`
        : currentAttachments.length > 0
        ? `${activeAssistantDisplayName} analyse vos documents...`
        : `${activeAssistantDisplayName} consulte la base de votre école...`
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const systemPrompt = buildSchoolSystemPrompt(workspace, exportPacks, chatLanguage, activeAssistantDisplayName);
      const historyPayload: Array<{ role: string; content: string }> = [
        { role: 'system', content: systemPrompt },
        ...messagesWithUser.slice(-10).map((m) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.content,
        })),
      ];

      // Préparer les pièces jointes multimodales exactement comme TeacherDelmasAssistantDrawer
      const targetImage = currentAttachments.find((f) => f.imageBase64) || null;
      const targetAudio = currentAttachments.find((f) => f.audioBase64) || null;
      const firstDoc = currentAttachments.find((f) => f.fileType !== 'image' && f.fileType !== 'audio') || null;
      const mergedDocImages = currentAttachments
        .flatMap((f) => {
          const imgs: Array<{ base64: string; mimeType: string; name?: string }> = [];
          if (f.imageBase64 && f.id !== targetImage?.id) {
            imgs.push({ base64: f.imageBase64, mimeType: 'image/jpeg', name: f.fileName });
          }
          if (Array.isArray(f.documentImages)) {
            imgs.push(...f.documentImages);
          }
          return imgs;
        })
        .slice(0, 6);

      const combinedDocText = currentAttachments
        .map((f) =>
          f.extractedText?.trim() ? `=== Fichier : ${f.fileName} ===\n${f.extractedText.trim()}` : ''
        )
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 32000);

      const effectiveModelId =
        activeMoyennesModel?.model_id || activeMoyennesModel?.id || selectedMoyennesModelId || undefined;
      const effectivePower: AiPowerLevel = activeMoyennesModel?.supports_power_levels
        ? moyennesPowerLevel
        : 'standard';

      const aiRes = await sendChatMessageToAi({
        messages: historyPayload,
        history: historyPayload,
        prompt: promptText,
        message: promptText,
        userId: resolveActiveUserId(),
        conversationId: currentConversationId,
        appId: 'moyennes',
        delmasMode: effectivePower !== 'standard' ? 'powerful' : 'standard',
        powerLevel: effectivePower,
        model: effectiveModelId,
        selectedModel: effectiveModelId,
        modelId: effectiveModelId,
        assistantName: activeAssistantDisplayName,
        directFileMode: Boolean(activeMoyennesModel?.direct_file_mode),
        apiKey: getGeminiApiKey() || undefined,
        isOrchestratorChat: false,
        skipChatHistory: true,
        assistantContext: 'teacher_gradebook',
        useAgentToolLoop: false,
        attachedFileName: currentAttachments[0]?.fileName,
        attachedFileContent: combinedDocText || undefined,
        imageBase64: targetImage?.imageBase64,
        mimeType: targetImage?.imageBase64 ? 'image/jpeg' : firstDoc?.mimeType,
        audioBase64: targetAudio?.audioBase64,
        audioMimeType: targetAudio?.mimeType,
        documentBase64: firstDoc?.documentBase64,
        documentMimeType: firstDoc?.mimeType,
        documentImages: mergedDocImages.length > 0 ? mergedDocImages : undefined,
        signal: controller.signal,
        abortSignal: controller.signal,
      });

      if (aiRes?.power_mode_fallback_reason) {
        setPowerModeNotice(aiRes.power_mode_fallback_reason);
        setTimeout(() => setPowerModeNotice(null), 7000);
      }

      const rawReply = String(aiRes?.response || aiRes?.chat_response || '').trim();

      const { cleanText, actions } = parseSchoolActionsFromReply(rawReply);

      let appliedSummaries: string[] = [];
      if (actions.length > 0) {
        setThinkingLabel('Application des actions sur la base de votre école...');
        appliedSummaries = await executeSchoolActions(actions);
      }

      const aiMsg: SchoolChatMessage = {
        id: makeId('sdmsg'),
        sender: 'ai',
        content:
          cleanText ||
          (appliedSummaries.length > 0
            ? 'Actions appliquées avec succès sur votre établissement.'
            : 'Je suis prêt. Que souhaitez-vous faire dans votre établissement ?'),
        appliedSummaries: appliedSummaries.length > 0 ? appliedSummaries : undefined,
        tokens: typeof aiRes?.tokens === 'number' ? aiRes.tokens : undefined,
        credits: typeof aiRes?.credits === 'number' ? aiRes.credits : undefined,
        credits_deducted:
          typeof aiRes?.credits_deducted === 'number' ? aiRes.credits_deducted : undefined,
        createdAt: Date.now(),
      };

      const finalMessages = [...messagesWithUser, aiMsg];
      setMessages(finalMessages);
      persistConversation(currentConversationId, finalMessages, conversationFiles.length);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (err?.isPurchasedCreditsRequired || err?.code === 'PURCHASED_CREDITS_REQUIRED') {
        setMessages(messages);
        persistConversation(currentConversationId, messages, conversationFiles.length);
        if (overrideText === undefined) setInputValue(rawText);
        if (currentAttachments.length > 0) setPendingAttachments(currentAttachments);
        setShowPaidCreditsModal(true);
        return;
      }
      const errMsg: SchoolChatMessage = {
        id: makeId('sdmsg'),
        sender: 'ai',
        content:
          err?.message ||
          "Une erreur est survenue lors de la communication avec l'Assistant Delmas. Veuillez réessayer.",
        isError: true,
        createdAt: Date.now(),
      };
      const finalMessages = [...messagesWithUser, errMsg];
      setMessages(finalMessages);
      persistConversation(currentConversationId, finalMessages, conversationFiles.length);
    } finally {
      abortControllerRef.current = null;
      setIsThinking(false);
    }
  };

  // Redimensionnement horizontal bureau
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    const startX = e.clientX;
    const startWidth = drawerWidth;
    const handleMove = (mv: MouseEvent) => {
      const next = Math.min(740, Math.max(360, startWidth + (startX - mv.clientX)));
      setDrawerWidth(next);
    };
    const handleUp = () => {
      setIsResizing(false);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const handleOpenAiSubscriptions = () => {
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_open_ai_subscriptions'));
    }
  };

  const handleOpenAiCreditsPurchase = () => {
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } })
      );
    }
  };

  const getMessageCreditsDisplay = (msg: SchoolChatMessage): string => {
    if (typeof msg.credits_deducted === 'number' && msg.credits_deducted > 0) {
      return `${msg.credits_deducted.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} crédit${msg.credits_deducted > 1 ? 's' : ''}`;
    }
    const rawTokens =
      typeof msg.tokens === 'number' && msg.tokens > 0
        ? msg.tokens
        : Math.max(55, Math.ceil((msg.content || '').length / 3.8));
    return formatConsumedCreditsDisplay(rawTokens, tokensPerCredit, chatLanguage);
  };

  const filteredConversations = conversations.filter(
    (c) => !historySearch.trim() || c.title.toLowerCase().includes(historySearch.toLowerCase())
  );

  const drawerMarkup = (
    <>
      <style>{`
        @keyframes rainbowBorderSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>

      {/* Input fichier caché IDENTIQUE à TeacherDelmasAssistantDrawer */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx,.odt,.ods,.rtf,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.mp4,.webm,.mov,.m4v"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Backdrop mobile */}
      <div
        onClick={onClose}
        className={`sm:hidden fixed inset-0 z-[100010] bg-black/45 backdrop-blur-[1px] transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* MENU LATÉRAL DROIT COULISSANT IDENTIQUE À L'IA PROFESSEUR */}
      <aside
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const droppedFiles = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
          if (droppedFiles.length > 0) void processImportedFiles(droppedFiles);
        }}
        style={{
          width: !isMobileViewport ? `${drawerWidth}px` : undefined,
        }}
        className={`fixed inset-0 h-[100dvh] sm:fixed sm:inset-auto sm:top-0 sm:right-0 sm:bottom-0 sm:h-full z-[100060] w-full sm:max-w-[92vw] flex flex-col bg-[#1e2024] text-white font-nunito overflow-hidden border-l border-zinc-700/80 shadow-[-14px_0_38px_rgba(0,0,0,0.55)] select-none transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen ? 'translate-x-0 pointer-events-auto' : 'translate-x-full pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        {/* Poignée redimensionnement bureau */}
        <div
          onMouseDown={handleStartResize}
          className={`hidden sm:block absolute left-0 top-0 bottom-0 w-1.5 z-50 cursor-col-resize transition-colors ${
            isResizing ? 'bg-orange-500/60' : 'hover:bg-orange-500/40'
          }`}
          title="Glisser pour ajuster la largeur du panneau Assistant Delmas"
        />

        {/* 1. EN-TÊTE SUPÉRIEUR (IDENTIQUE À L'IA PROFESSEUR) */}
        <div className="flex items-center justify-between px-2 sm:px-3.5 py-2 bg-[#23252a] border-b border-zinc-700/60 shrink-0 relative z-30 shadow-sm w-full max-w-full flex-nowrap gap-1 sm:gap-1.5">
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-nowrap shrink">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsHistoryDrawerOpen(true);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white text-[11px] sm:text-xs font-bold transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 touch-manipulation"
              title="Historique des discussions"
            >
              <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="hidden sm:inline">Historique</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleStartNewConversation();
              }}
              className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 flex items-center justify-center touch-manipulation"
              title="Nouvelle discussion"
            >
              <Plus className="w-4 h-4 text-orange-400" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsFilesFolderOpen((prev) => !prev);
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border active:scale-95 shrink-0 touch-manipulation ${
                isFilesFolderOpen || conversationFiles.length > 0
                  ? 'bg-orange-500/15 border-orange-500/40 text-orange-300 hover:bg-orange-500/25'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
              }`}
              title="Dossier des fichiers et images liés à cette conversation"
            >
              <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="hidden xs:inline">Dossier</span>
              <span className="px-1.5 py-0.2 rounded-full bg-zinc-900/80 text-[10px] font-extrabold text-orange-400">
                {conversationFiles.length}
              </span>
            </button>

            {/* Sélecteur de modèles IA identique au carnet de moyennes (`moyennes`) */}
            <div className="relative shrink min-w-0">
              <AiModelPowerSelector
                models={moyennesAppModels}
                selectedModelId={activeMoyennesModel?.model_id || selectedMoyennesModelId}
                powerLevel={moyennesPowerLevel}
                hasPurchasedCredits={(purchasedCredits ?? 0) > 0}
                disabled={isThinking}
                direction="down"
                align="left"
                theme="dark"
                compact
                fallbackLabel={activeMoyennesModel?.nickname || activeMoyennesModel?.name || 'Assistant Delmas'}
                onSelectModel={(model, nextPower) => {
                  const chosenId = model.model_id || model.id;
                  const starredId = getStarredDefaultModel(moyennesAppModels)?.model_id || null;
                  setSelectedMoyennesModelId(chosenId);
                  setMoyennesPowerLevel(nextPower);
                  saveAppAiSelection('moyennes', chosenId, nextPower, starredId);
                  setPowerModeNotice(null);
                }}
                onSelectPowerLevel={(level) => {
                  const starredId = getStarredDefaultModel(moyennesAppModels)?.model_id || null;
                  setMoyennesPowerLevel(level);
                  saveAppAiSelection(
                    'moyennes',
                    activeMoyennesModel?.model_id || selectedMoyennesModelId,
                    level,
                    starredId
                  );
                }}
                onRequirePaidCredits={() => setShowPaidCreditsModal(true)}
              />
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0 flex-nowrap">
            {/* Sélecteur de langue */}
            <div className="relative" ref={mainLangMenuRef}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMainLangMenuOpen((prev) => !prev);
                }}
                className="flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-lg bg-[#282a2f] hover:bg-[#32353b] border border-zinc-700/80 text-zinc-200 text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 touch-manipulation"
                title={`Langue imposée à l'IA : ${currentChatLangObj.name}`}
              >
                <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-orange-400 shrink-0 hidden sm:inline" />
                <span className="text-xs">{currentChatLangObj.flag}</span>
                <span className="hidden sm:inline text-[11px] font-semibold">
                  {currentChatLangObj.code.toUpperCase()}
                </span>
                <ChevronDown className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-zinc-400 shrink-0" />
              </button>

              {isMainLangMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 max-w-[calc(100vw-32px)] bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50">
                  <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                    <span>Langue de l&apos;IA</span>
                    <span className="text-[9px] text-orange-400 font-semibold">
                      {currentChatLangObj.name}
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {SUPPORTED_DELMAS_LANGUAGES.map((lang) => {
                      const isSelected = chatLanguage === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            handleSelectLanguage(lang.code);
                            setIsMainLangMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-orange-500/15 text-orange-400 font-bold'
                              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm">{lang.flag}</span>
                            <span>{lang.name}</span>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Bouton Fermer IDENTIQUE */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-500/20 border border-orange-500/50 text-orange-400 text-[11px] font-extrabold cursor-pointer hover:bg-orange-500/30 transition-colors shrink-0 touch-manipulation active:scale-95"
              title="Fermer Assistant Delmas"
            >
              <DelmasRobot size={15} variant="blue" />
              <span className="inline text-[11px] font-extrabold text-orange-400 leading-none">
                Fermer
              </span>
            </button>
          </div>
        </div>

        {/* 1B. BANDEAU ÉCOLE ACTIVE + BOUTON CAPACITÉS (14 BRAS) */}
        <div className="px-3 py-1.5 bg-[#191b20] border-b border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-300 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-zinc-400 font-medium shrink-0">École :</span>
            <span className="font-bold text-sky-300 truncate" title={school?.name || 'Aucune école'}>
              {school ? `${school.name} · ${school.activeAcademicYear}` : 'Aucun établissement sélectionné'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowCapabilitiesPanel((v) => !v)}
              className={`text-[10px] px-2 py-0.5 rounded font-bold border transition cursor-pointer inline-flex items-center gap-1 ${
                showCapabilitiesPanel
                  ? 'bg-blue-500/25 text-blue-200 border-blue-400/50'
                  : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:border-blue-500/50 hover:text-white'
              }`}
              title="Voir toutes les actions que l'IA peut exécuter sur votre école"
            >
              <Sparkles className="w-3 h-3 text-blue-400" />
              <span>14 actions</span>
            </button>
            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
              Connecté
            </span>
          </div>
        </div>

        {/* PANNEAU DES 14 BRAS DE L'IA (DÉPLIABLE EN 1 CLIC) */}
        {showCapabilitiesPanel && (
          <div className="bg-[#181a20] border-b border-zinc-700/70 px-3.5 py-2.5 shrink-0 max-h-64 overflow-y-auto space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-blue-300">
                Ce que l&apos;Assistant Delmas peut faire en direct dans votre école :
              </span>
              <button
                type="button"
                onClick={() => setShowCapabilitiesPanel(false)}
                className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-1 gap-1.5">
              {SCHOOL_AI_CAPABILITIES.map((cap, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setShowCapabilitiesPanel(false);
                    void handleSendMessage(cap.prompt);
                  }}
                  className="text-left px-2 py-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-[#23252b] hover:bg-[#2a2d35] border border-zinc-700/70 hover:border-blue-500/50 transition cursor-pointer"
                >
                  <div className="text-[10.5px] sm:text-[11px] font-bold text-white leading-tight line-clamp-2 sm:line-clamp-none">{cap.title}</div>
                  <div className="hidden sm:block text-[10px] text-zinc-400 mt-0.5 leading-snug">{cap.detail}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 1C. DOSSIER DES FICHIERS LIÉS */}
        {isFilesFolderOpen && (
          <div className="bg-[#181a20] border-b border-zinc-700/70 px-3.5 py-2.5 shrink-0 max-h-52 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-orange-300">
                <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                <span>
                  Dossier de la conversation ({conversationFiles.length} /{' '}
                  {DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-0.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 disabled:opacity-40 border border-orange-500/40 text-orange-300 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Ajouter</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFilesFolderOpen(false)}
                  className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {conversationFiles.length === 0 ? (
              <div className="text-[11px] text-zinc-500 py-2 text-center">
                Aucun fichier lié. Appuyez sur le bouton <strong>+</strong> en bas pour importer une photo, un Excel, un PDF ou un Word.
              </div>
            ) : (
              <div className="space-y-1.5">
                {conversationFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#23252b] border border-zinc-700/70 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {f.previewDataUrl ? (
                        <img
                          src={f.previewDataUrl}
                          alt={f.fileName}
                          className="w-7 h-7 rounded-md object-cover border border-zinc-600 shrink-0"
                        />
                      ) : f.fileType === 'audio' ? (
                        <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-orange-400 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-zinc-200 truncate text-[11.5px]">{f.fileName}</div>
                        <div className="text-[9.5px] text-zinc-400">
                          {f.fileType.toUpperCase()} {f.sizeBytes ? `• ${formatFileSizeShort(f.sizeBytes)}` : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setConversationFiles((prev) => prev.filter((x) => x.id !== f.id));
                        setPendingAttachments((prev) => prev.filter((x) => x.id !== f.id));
                      }}
                      className="p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                      title="Retirer ce fichier"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. TIROIR HISTORIQUE COULISSANT */}
        {isHistoryDrawerOpen && (
          <div
            className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex touch-manipulation"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsHistoryDrawerOpen(false);
                setOpenConvMenuId(null);
              }
            }}
          >
            <div
              className="w-full max-w-[315px] sm:max-w-[345px] h-full bg-[#1e2024] border-r border-zinc-800 flex flex-col p-4 shadow-2xl"
              onClick={(e) => {
                e.stopPropagation();
                setOpenConvMenuId(null);
              }}
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-700/60 mb-3">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <h3 className="text-xs sm:text-[13px] font-bold text-white truncate">
                    Discussions École
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsHistoryDrawerOpen(false)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleStartNewConversation}
                className="w-full mb-3 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 text-white font-bold text-xs shadow-md hover:brightness-110 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nouvelle discussion</span>
              </button>

              <div className="relative mb-3">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Rechercher une discussion..."
                  className="w-full bg-[#282a2f] border border-zinc-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-zinc-400 outline-none focus:border-orange-500"
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {filteredConversations.length === 0 ? (
                  <div className="text-center text-zinc-500 text-xs py-8">Aucune discussion enregistrée</div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isActive = conv.id === currentConversationId;
                    const isMenuOpen = openConvMenuId === conv.id;
                    return (
                      <div
                        key={conv.id}
                        onClick={() => handleLoadConversation(conv)}
                        className={`relative p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isActive
                            ? 'bg-orange-500/15 border-orange-500/50 text-white'
                            : conv.isPinned
                            ? 'bg-amber-500/10 border-amber-500/35 text-zinc-100'
                            : 'bg-[#26282d] border-zinc-800 text-zinc-300 hover:bg-[#2c2f35]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {conv.isPinned ? (
                            <Pin className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0 -rotate-45" />
                          ) : (
                            <MessageSquare
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? 'text-orange-400' : 'text-zinc-400'
                              }`}
                            />
                          )}
                          <span className="text-xs font-bold truncate">{conv.title}</span>
                        </div>
                        <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setOpenConvMenuId(isMenuOpen ? null : conv.id)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-700/70 cursor-pointer"
                          >
                            <Menu className="w-3.5 h-3.5" />
                          </button>
                          {isMenuOpen && (
                            <div className="absolute right-0 top-full mt-1 w-40 bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenConvMenuId(null);
                                  handleTogglePinConversation(conv.id);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-amber-500/15 cursor-pointer text-left"
                              >
                                <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span>{conv.isPinned ? 'Désépingler' : 'Épingler'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenConvMenuId(null);
                                  handleDeleteConversation(conv.id);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/15 cursor-pointer text-left"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Supprimer</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* 3. ZONE CENTRALE : ACCUEIL OU FIL DE DISCUSSION */}
        <div
          ref={messagesScrollRef}
          onScroll={() => {
            const el = messagesScrollRef.current;
            if (!el) return;
            isUserScrolledUpRef.current = el.scrollHeight - el.scrollTop - el.clientHeight > 90;
          }}
          className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 flex flex-col select-text"
          style={{
            paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 24}px` : undefined,
            transition: 'padding-bottom 0.18s ease-out',
          }}
        >
          {messages.length === 0 && !isThinking ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center max-h-full my-auto pb-3 sm:pb-6 px-2">
              <div className="mb-2 sm:mb-3 w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-[#26282e] border border-zinc-700 flex items-center justify-center shadow-md">
                <NoteFlow3DIcon className="w-7 h-7 sm:w-9 sm:h-9" />
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-0.5 sm:py-1 mb-2 sm:mb-3 rounded-full bg-zinc-800/85 border border-zinc-700/60 shadow-xs">
                <DelmasRobot size={15} variant="blue" />
                <span className="text-[10.5px] sm:text-[11px] font-semibold text-zinc-200 tracking-wide">
                  Assistant Delmas · École
                </span>
              </div>

              <h2 className="text-sm sm:text-xl font-extrabold text-white mb-1 sm:mb-2 tracking-tight leading-snug max-w-md px-2">
                {welcomeCopy.title}
              </h2>

              <p className="text-[11px] sm:text-sm font-medium text-white/75 max-w-xs sm:max-w-sm leading-snug sm:leading-relaxed px-2 mb-3 sm:mb-5 line-clamp-2 sm:line-clamp-none">
                {welcomeCopy.subtitle}
              </p>

              {/* Suggestions rapides cliquables (grille 2x2 compacte sur téléphone, intacte sur bureau) */}
              <div className="w-full max-w-md grid grid-cols-2 sm:grid-cols-1 gap-1.5 sm:gap-2 text-left">
                {SCHOOL_AI_CAPABILITIES.slice(0, 4).map((cap, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleSendMessage(cap.prompt)}
                    className="px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-lg sm:rounded-xl bg-[#26282e] hover:bg-[#2d3038] border border-zinc-700/70 hover:border-blue-500/50 transition cursor-pointer"
                  >
                    <div className="text-[10.5px] sm:text-xs font-bold text-white leading-tight line-clamp-2 sm:line-clamp-none">{cap.title}</div>
                    <div className="hidden sm:block text-[11px] text-zinc-400 mt-0.5">{cap.detail}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="w-full shrink-0">
                {msg.sender === 'user' ? (
                  <div className="flex flex-col items-end w-full gap-1.5">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5 max-w-[88%]">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-zinc-800/90 border border-zinc-700 text-xs text-zinc-200"
                          >
                            {att.previewDataUrl ? (
                              <img
                                src={att.previewDataUrl}
                                alt={att.fileName}
                                className="w-6 h-6 rounded object-cover border border-zinc-600"
                              />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                            )}
                            <span className="truncate max-w-[160px] font-semibold text-[11px]">
                              {att.fileName}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 max-w-[86%] group">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(msg.content);
                          setCopiedMsgId(msg.id);
                          setTimeout(() => setCopiedMsgId(null), 2000);
                        }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 cursor-pointer shrink-0"
                        title="Copier mon message"
                      >
                        {copiedMsgId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <div className="bg-[#2a2b2f] text-zinc-100 px-4 py-2.5 rounded-[22px] rounded-tr-[4px] text-sm break-words shadow-sm">
                        <MathText text={msg.content} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col w-full text-zinc-100">
                    <div className="mb-1.5 flex items-center gap-2">
                      <DelmasRobot size={20} variant="blue" />
                      <span className="text-xs font-bold text-blue-400 tracking-wide uppercase">
                        Assistant Delmas
                      </span>
                    </div>

                    {msg.appliedSummaries && msg.appliedSummaries.length > 0 && (
                      <div className="mb-2.5 flex flex-col gap-1">
                        {msg.appliedSummaries.map((sum, idx) => (
                          <div
                            key={`${msg.id}-act-${idx}`}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold w-fit ${
                              sum.startsWith('⚠')
                                ? 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{sum}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className={`text-sm sm:text-[15px] leading-relaxed font-normal pl-1 break-words ${
                        msg.isError ? 'text-amber-300' : 'text-zinc-100'
                      }`}
                    >
                      <MathText text={msg.content} />
                    </div>

                    {!msg.isError && msg.content && (
                      <div className="flex flex-col mt-2.5 pl-1">
                        {openCreditsMsgIds.has(msg.id) && (
                          <div className="mb-2 px-2.5 py-1 rounded-lg bg-zinc-900/95 border border-amber-500/35 text-amber-300 inline-flex items-center gap-1.5 text-xs w-fit">
                            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-[11px] font-medium text-zinc-300">Consommation :</span>
                            <span className="text-xs font-bold text-amber-300">
                              {getMessageCreditsDisplay(msg)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 text-zinc-400">
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? { ...m, reaction: m.reaction === 'like' ? null : 'like' }
                                    : m
                                )
                              )
                            }
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              msg.reaction === 'like'
                                ? 'text-emerald-400 bg-emerald-500/20'
                                : 'hover:text-white hover:bg-zinc-800'
                            }`}
                            title="Utile"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? { ...m, reaction: m.reaction === 'dislike' ? null : 'dislike' }
                                    : m
                                )
                              )
                            }
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              msg.reaction === 'dislike'
                                ? 'text-rose-400 bg-rose-500/20'
                                : 'hover:text-white hover:bg-zinc-800'
                            }`}
                            title="À améliorer"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(msg.content);
                              setCopiedMsgId(msg.id);
                              setTimeout(() => setCopiedMsgId(null), 2000);
                            }}
                            className="p-1.5 hover:bg-zinc-800 rounded-full transition-colors cursor-pointer hover:text-white flex items-center gap-1"
                            title="Copier la réponse"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-[10px] font-bold text-emerald-400">Copié</span>
                              </>
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <div className="flex flex-col items-center ml-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenCreditsMsgIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(msg.id)) next.delete(msg.id);
                                  else next.add(msg.id);
                                  return next;
                                })
                              }
                              className={`p-1.5 rounded-full transition-all cursor-pointer flex items-center justify-center ${
                                openCreditsMsgIds.has(msg.id)
                                  ? 'text-amber-400 bg-amber-500/20 ring-1 ring-amber-500/40'
                                  : 'text-zinc-400 hover:text-amber-300 hover:bg-zinc-800'
                              }`}
                              title="Afficher la consommation en crédits"
                            >
                              <Coins className="w-3.5 h-3.5 text-amber-400" />
                            </button>
                            <span className="text-[8.5px] font-semibold text-zinc-400 -mt-0.5 select-none leading-none">
                              crédits
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {isThinking && (
            <div className="flex items-center gap-2.5 bg-[#26282d] px-3.5 py-2.5 rounded-2xl w-fit max-w-[90%] shadow-md">
              <DelmasRobot size={20} variant="blue" />
              <span className="text-xs sm:text-[13px] font-medium text-zinc-200 animate-pulse">
                {thinkingLabel}
              </span>
            </div>
          )}
        </div>

        {/* 4. ZONE BASSE : CHAMP DE SAISIE IDENTIQUE À L'IA PROFESSEUR (AVEC CLAVIER MOBILE + FICHIERS/IMAGES) */}
        <div
          className={`px-2.5 sm:px-5 pt-1.5 shrink-0 relative z-30 transition-all duration-150 ${
            isKeyboardOpen
              ? 'pb-2'
              : 'pb-[max(0.9rem,env(safe-area-inset-bottom))] sm:pb-6'
          }`}
          style={{
            transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
            transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
          }}
        >
          {fileUploadWarning && (
            <div className="mx-1 sm:mx-2 mb-2 px-3 py-2 rounded-xl bg-amber-950/85 border border-amber-500/45 text-amber-200 text-[11px] flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-snug break-words">{fileUploadWarning}</span>
              </div>
              <button
                type="button"
                onClick={() => setFileUploadWarning(null)}
                className="p-0.5 rounded hover:bg-amber-500/20 text-amber-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {powerModeNotice && (
            <div className="mx-1 sm:mx-2 mb-2 px-3 py-1.5 rounded-xl bg-violet-950/85 border border-violet-500/45 text-violet-200 text-[11px] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="leading-snug truncate">{powerModeNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPowerModeNotice(null)}
                className="p-0.5 rounded hover:bg-violet-500/20 text-violet-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isCreditInsufficient && (
            <div className="mx-1 sm:mx-2 mb-2.5 px-3.5 py-2.5 rounded-2xl bg-[#1e1315]/95 border-2 border-rose-500/50 flex items-center justify-between gap-2.5 z-20">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
                  <Coins className="w-4 h-4 animate-pulse" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-bold text-rose-300 truncate">Crédit IA insuffisant</span>
                  <span className="text-[10px] text-zinc-300 truncate">
                    Votre solde est épuisé. Rechargez pour continuer.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleOpenAiSubscriptions}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-stone-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <span>Recharger</span>
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            </div>
          )}

          {/* CADRE ARC-EN-CIEL ROTATIF IDENTIQUE À L'IA PROFESSEUR */}
          <div className="relative mx-1 sm:mx-2 rounded-2xl sm:rounded-3xl p-[1.5px] overflow-hidden bg-zinc-700/60 shadow-lg group max-w-full">
            <div
              className="absolute -inset-[250%] pointer-events-none"
              style={{
                background:
                  'conic-gradient(from 0deg at 50% 50%, transparent 0deg, transparent 160deg, #ff3b30 200deg, #ff9500 230deg, #ffcc00 260deg, #34c759 290deg, #00c7be 315deg, #007aff 335deg, #af52de 355deg, transparent 360deg)',
                animation: 'rainbowBorderSpin 5s linear infinite',
              }}
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="relative flex flex-col gap-2 bg-[#282a2f] rounded-[20px] sm:rounded-[22.5px] p-2.5 sm:p-3.5 transition-all w-full h-full max-w-full box-border"
            >
              <textarea
                ref={textareaRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onFocus={() => {
                  setIsKeyboardOpen(true);
                  window.scrollTo(0, 0);
                  document.body.scrollTop = 0;
                  document.documentElement.scrollTop = 0;
                  setTimeout(() => {
                    window.scrollTo(0, 0);
                    document.body.scrollTop = 0;
                    document.documentElement.scrollTop = 0;
                    let h = 0;
                    if ('virtualKeyboard' in navigator) {
                      try {
                        h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                      } catch {}
                    }
                    if (window.visualViewport) {
                      h = Math.max(
                        h,
                        Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                      );
                    }
                    if (h > 60) {
                      setKeyboardOffset(h);
                      setIsKeyboardOpen(true);
                    }
                    if (messagesScrollRef.current) {
                      messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
                    }
                  }, 120);
                }}
                onBlur={() => {
                  window.scrollTo(0, 0);
                  setTimeout(() => {
                    if (document.activeElement !== textareaRef.current) {
                      let h = 0;
                      if ('virtualKeyboard' in navigator) {
                        try {
                          h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                        } catch {}
                      }
                      if (window.visualViewport) {
                        h = Math.max(
                          h,
                          Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                        );
                      }
                      if (h <= 60) {
                        setKeyboardOffset(0);
                        setIsKeyboardOpen(false);
                      }
                    }
                  }, 120);
                }}
                onPaste={handlePasteInTextarea}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                placeholder={welcomeCopy.placeholder}
                rows={2}
                className="w-full bg-transparent text-white placeholder-zinc-400 text-xs sm:text-sm outline-none resize-none overflow-y-auto select-text"
              />

              <div className="flex items-center justify-between pt-0.5 gap-2">
                {/* Gauche : Bouton + d'importation fichiers/images + Pastilles */}
                <div className="flex items-center gap-1.5 overflow-x-auto flex-1 pb-0.5">
                  <button
                    type="button"
                    disabled={
                      isImportingFiles ||
                      pendingAttachments.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_SEND ||
                      conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                    }
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed border border-zinc-600/80 text-orange-400 hover:text-orange-300 transition-all cursor-pointer active:scale-95 shrink-0"
                    title="Importer des fichiers ou images (photos, PDF, Word, Excel, CSV, Audio)"
                  >
                    {isImportingFiles ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />
                    ) : (
                      <Plus className="w-4 h-4 stroke-[2.6]" />
                    )}
                  </button>

                  {pendingAttachments.length === 0 ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 rounded-lg text-zinc-400 hover:text-zinc-200 text-[10px] sm:text-[11px] font-medium shrink-0 select-none cursor-pointer transition"
                      title="Cliquer pour importer une image ou un fichier"
                    >
                      <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
                      <span>{isImportingFiles ? 'Lecture du fichier...' : 'Aucun fichier sélectionné'}</span>
                    </div>
                  ) : (
                    pendingAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-200 text-[10.5px] font-bold shrink-0 max-w-[180px]"
                      >
                        {att.previewDataUrl ? (
                          <img
                            src={att.previewDataUrl}
                            alt={att.fileName}
                            className="w-4 h-4 rounded object-cover shrink-0"
                          />
                        ) : att.fileType === 'image' ? (
                          <ImageIcon className="w-3 h-3 text-blue-400 shrink-0" />
                        ) : (
                          <FileText className="w-3 h-3 text-blue-400 shrink-0" />
                        )}
                        <span className="truncate">{att.fileName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id))
                          }
                          className="p-0.5 rounded-full hover:bg-blue-500/30 text-blue-300 hover:text-white cursor-pointer shrink-0"
                          title="Retirer de l'envoi"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Droite : Bouton Envoyer ou Arrêter IDENTIQUE */}
                <div className="flex items-center gap-1.5 shrink-0 self-end">
                  {isThinking ? (
                    <button
                      type="button"
                      onClick={handleStopGeneration}
                      className="px-3 py-1.5 font-bold rounded-full flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs shrink-0"
                      title="Arrêter la réponse en cours"
                    >
                      <Square className="w-3 h-3 fill-current text-rose-400" />
                      <span>Arrêter</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={(!inputValue.trim() && pendingAttachments.length === 0) || isImportingFiles}
                      className="p-2.5 font-bold rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed shrink-0 bg-[#70a5ff] hover:bg-blue-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-slate-950"
                      title="Envoyer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </aside>
    </>
  );

  const paidCreditsSquareModal =
    showPaidCreditsModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[100085] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setShowPaidCreditsModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-[316px] sm:w-[356px] rounded-[28px] bg-[#13151d] border border-amber-400/30 shadow-2xl overflow-hidden flex flex-col justify-between p-5 sm:p-6 text-center text-white select-none"
            >
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400" />
              <button
                type="button"
                onClick={() => setShowPaidCreditsModal(false)}
                className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <div className="pt-2 flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-amber-500 flex items-center justify-center mb-3">
                  <Zap className="w-6 h-6 text-amber-200 fill-amber-300" />
                </div>
                <h3 className="text-base font-black text-white">Crédit acheté requis</h3>
                <p className="mt-1.5 text-xs text-zinc-300 leading-relaxed">
                  Le Mode Puissant nécessite des crédits achetés (solde acheté :{' '}
                  <strong>{(purchasedCredits ?? 0).toFixed(2)}</strong> · gratuit :{' '}
                  <strong>{giftCredits !== null ? giftCredits.toFixed(2) : '—'}</strong>).
                </p>
              </div>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPaidCreditsModal(false);
                    handleOpenAiCreditsPurchase();
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-violet-600 text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Zap className="w-4 h-4 shrink-0" />
                  <span>Acheter du crédit pour plus de puissance</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const freeModel =
                      moyennesAppModels.find((m) => !m.paid_credits_only) || moyennesAppModels[0] || null;
                    if (freeModel) {
                      const freeId = freeModel.model_id || freeModel.id;
                      const starredId = getStarredDefaultModel(moyennesAppModels)?.model_id || null;
                      setSelectedMoyennesModelId(freeId);
                      setMoyennesPowerLevel('standard');
                      saveAppAiSelection('moyennes', freeId, 'standard', starredId);
                    } else {
                      setMoyennesPowerLevel('standard');
                    }
                    setShowPaidCreditsModal(false);
                  }}
                  className="w-full py-1.5 text-[11px] font-semibold text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  Utiliser un modèle compatible crédit gratuit
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  if (typeof document !== 'undefined') {
    return (
      <>
        {createPortal(drawerMarkup, document.body)}
        {paidCreditsSquareModal}
      </>
    );
  }
  return null;
};
