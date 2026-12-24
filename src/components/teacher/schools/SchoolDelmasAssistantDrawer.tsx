/**
 * StudyCloud — NoteFlow École : Assistant Delmas (robot bleu animé)
 * Identique visuellement à l'Assistant Delmas des cahiers de notes :
 *  - Tiroir sombre obsidienne (#13151a), robot bleu animé <DelmasRobot variant="blue" />
 *  - Sélecteur de modèles IA branché sur `fetchAppAiModels('moyennes')` (EXACTEMENT les mêmes modèles IA)
 *  - Connecté en direct à la base de données D1 de l'école active (niveaux, classes, matières, périodes,
 *    professeurs, relevés et notes d'élèves) avec exécution réelle des actions demandées.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DelmasRobot } from '../../DelmasRobot';
import { AiModelPowerSelector } from '../../AiModelPowerSelector';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../../services/appAiModelsService';
import { getUserAiCreditsLive, sendChatMessageToAi } from '../../../services/api';
import {
  applySchoolStructurePlan,
  bulkDeleteSchoolStructureItems,
  reviewGradeSubmission,
  updateSchoolSpace,
  updateSchoolStructureItem,
  updateSubmissionStudents,
  type SchoolWorkspaceResponse,
  type StructuredStudentRecord,
} from '../../../services/noteflowSchoolsApi';

interface SchoolDelmasAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: SchoolWorkspaceResponse | null;
  onWorkspaceChanged: () => void;
}

interface SchoolChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  appliedSummaries?: string[];
  isError?: boolean;
  createdAt: number;
}

type SchoolDelmasAction =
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
      coefficient?: number;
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
      activeAcademicYear?: string;
      ministryCode?: string;
      gradingScale?: number;
      city?: string;
      country?: string;
      district?: string;
      motto?: string;
    }
  | {
      type: 'review_submission';
      submissionId: string;
      status: 'validated' | 'needs_revision';
      reviewComment?: string;
    }
  | {
      type: 'update_submission_students';
      submissionId: string;
      students: StructuredStudentRecord[];
    };

const QUICK_SUGGESTIONS = [
  {
    label: 'Créer Collège (6e à 3e)',
    prompt:
      'Crée une structure complète de collège de la 6e à la 3e avec 3 classes par niveau (ex: 6e 1, 6e 2, 6e 3), 3 trimestres, et toutes les matières principales avec leurs coefficients.',
  },
  {
    label: 'Créer Lycée (2nde à Tle)',
    prompt:
      'Crée les niveaux 2nde, 1ère et Terminale avec les classes A1, C1 et D1 par niveau, 3 trimestres et les matières adaptées avec coefficients.',
  },
  {
    label: 'Bilan des notes reçues',
    prompt:
      'Fais-moi un bilan clair des relevés déjà reçus, des classes en retard et des moyennes par classe dans mon établissement.',
  },
  {
    label: 'Vérifier mes matières',
    prompt:
      'Vérifie la structure actuelle de mon école (niveaux, classes, matières) et indique-moi s’il manque des matières ou périodes importantes.',
  },
];

function getCachedUserId(): string | null {
  try {
    const uid =
      localStorage.getItem('unifolder_user_id') ||
      localStorage.getItem('studycloud_user_id') ||
      '';
    return uid && uid !== 'default-user' ? uid : null;
  } catch {
    return null;
  }
}

function buildCompactSchoolSnapshot(workspace: SchoolWorkspaceResponse | null): string {
  if (!workspace?.school) {
    return JSON.stringify({ connected: false, note: 'Aucun établissement encore créé ou sélectionné.' });
  }
  const levels = workspace.structure
    .filter((i) => i.kind === 'level')
    .map((l) => ({ id: l.id, name: l.name }));
  const classes = workspace.structure
    .filter((i) => i.kind === 'class')
    .map((c) => ({ id: c.id, name: c.name, parentId: c.parent_id }));
  const terms = workspace.structure
    .filter((i) => i.kind === 'term')
    .map((t) => ({ id: t.id, name: t.name }));
  const subjects = workspace.structure
    .filter((i) => i.kind === 'subject')
    .map((s) => ({ id: s.id, name: s.name, coefficient: s.coefficient ?? 1, parentId: s.parent_id }));
  const teachers = workspace.teachers.slice(0, 60).map((t) => ({
    id: t.id,
    fullName: t.fullName,
    email: t.email,
    status: t.status,
    linkedToStudyCloud: t.isLinkedToAccount,
    assignments: t.assignments || [],
  }));
  const submissions = workspace.submissions.slice(0, 40).map((s) => ({
    id: s.id,
    levelName: s.levelName,
    className: s.className,
    subjectName: s.subjectName,
    subjectCoefficient: s.subjectCoefficient ?? 1,
    termLabel: s.termLabel,
    teacherName: s.teacherName,
    status: s.status,
    version: s.version,
    gradingScale: s.gradingScale,
    classAverage: s.structuredData?.classAverage ?? null,
    studentCount: s.structuredData?.studentCount ?? s.structuredData?.students?.length ?? 0,
    passRate: s.structuredData?.passRate ?? null,
    students: (s.structuredData?.students || []).slice(0, 60),
  }));

  return JSON.stringify({
    connected: true,
    myRole: workspace.myRole,
    school: {
      id: workspace.school.id,
      name: workspace.school.name,
      shortName: workspace.school.shortName,
      schoolCode: workspace.school.schoolCode,
      ministryCode: workspace.school.ministryCode,
      activeAcademicYear: workspace.school.activeAcademicYear,
      gradingScale: workspace.school.gradingScale,
      city: workspace.school.city,
      country: workspace.school.country,
    },
    structure: { levels, classes, terms, subjects },
    teachers,
    submissions,
  });
}

function extractActionsFromReply(rawText: string): {
  cleanReply: string;
  actions: SchoolDelmasAction[];
} {
  if (!rawText) return { cleanReply: '', actions: [] };
  const actions: SchoolDelmasAction[] = [];
  const regex = /```(?:delmas-school-actions|json-actions)\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.actions)
        ? parsed.actions
        : parsed?.type
        ? [parsed]
        : [];
      for (const act of list) {
        if (act && typeof act === 'object' && typeof act.type === 'string') {
          actions.push(act as SchoolDelmasAction);
        }
      }
    } catch {
      // ignore invalid JSON block
    }
  }
  const cleanReply = rawText.replace(regex, '').trim();
  return { cleanReply, actions };
}

export const SchoolDelmasAssistantDrawer: React.FC<SchoolDelmasAssistantDrawerProps> = ({
  isOpen,
  onClose,
  workspace,
  onWorkspaceChanged,
}) => {
  const [models, setModels] = useState<AppAiModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>('standard');
  const [purchasedCredits, setPurchasedCredits] = useState<number>(0);

  const [messages, setMessages] = useState<SchoolChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const school = workspace?.school || null;
  const canMutate = workspace?.myRole === 'director' || workspace?.myRole === 'censor';

  // Charger les modèles IA EXACTEMENT depuis l'application 'moyennes' (comme dans les cahiers de notes)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadModelsAndCredits = async () => {
      let paidLive = 0;
      const uid = getCachedUserId();
      if (uid) {
        try {
          const res = await getUserAiCreditsLive(uid);
          if (!cancelled && res?.success && res?.credits) {
            paidLive = Math.max(0, Number(res.credits.purchased_remaining ?? 0));
            setPurchasedCredits(paidLive);
          }
        } catch {}
      }
      fetchAppAiModels('moyennes', { force: true })
        .then((list) => {
          if (cancelled || !Array.isArray(list) || list.length === 0) return;
          setModels(list);
          const resolved = resolveInitialAppAiSelection('moyennes', list, paidLive > 0);
          if (resolved.model) {
            setSelectedModelId(resolved.model.model_id || resolved.model.id);
          }
          setPowerLevel(resolved.powerLevel);
        })
        .catch(() => {});
    };

    void loadModelsAndCredits();
    setTimeout(() => inputRef.current?.focus(), 120);
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending]);

  const activeModel = useMemo(
    () =>
      models.find((m) => m.model_id === selectedModelId || m.id === selectedModelId) ||
      getStarredDefaultModel(models) ||
      models[0] ||
      null,
    [models, selectedModelId]
  );

  const executeSchoolActions = async (actions: SchoolDelmasAction[]): Promise<string[]> => {
    if (!school || actions.length === 0) return [];
    if (!canMutate) {
      return ["Permissions insuffisantes : seul le Directeur ou le Censeur peut modifier la base de l'école."];
    }

    const summaries: string[] = [];
    let mutated = false;

    for (const act of actions) {
      try {
        if (act.type === 'apply_structure_plan') {
          const levels = (act.levels || []).map((l) => ({
            name: String(l.name || '').trim(),
            classes: Array.isArray(l.classes)
              ? l.classes.map((c) => String(c || '').trim()).filter(Boolean)
              : [],
          })).filter((l) => l.name);
          const terms = (act.terms || []).map((t) => String(t || '').trim()).filter(Boolean);
          const globalSubjects = (act.globalSubjects || []).map((s) => ({
            name: String(s.name || '').trim(),
            coefficient: Number(s.coefficient) > 0 ? Number(s.coefficient) : 1,
            targetLevels: Array.isArray(s.targetLevels)
              ? s.targetLevels.map((x) => String(x || '').trim()).filter(Boolean)
              : levels.map((l) => l.name),
          })).filter((s) => s.name);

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
          summaries.push(`Élément mis à jour : ${act.name || act.itemId}.`);
        } else if (act.type === 'delete_structure_items' && Array.isArray(act.ids) && act.ids.length > 0) {
          const res = await bulkDeleteSchoolStructureItems(school.id, act.ids);
          mutated = true;
          summaries.push(`${res.deletedCount} élément(s) de structure supprimé(s).`);
        } else if (act.type === 'update_school_profile') {
          const { type: _t, ...fields } = act;
          await updateSchoolSpace(school.id, fields);
          mutated = true;
          summaries.push("Fiche de l'établissement mise à jour.");
        } else if (act.type === 'review_submission' && act.submissionId) {
          await reviewGradeSubmission(school.id, act.submissionId, {
            status: act.status,
            reviewComment: act.reviewComment || '',
          });
          mutated = true;
          summaries.push(
            act.status === 'validated'
              ? 'Relevé validé par la direction.'
              : 'Demande de correction enregistrée sur le relevé.'
          );
        } else if (act.type === 'update_submission_students' && act.submissionId && Array.isArray(act.students)) {
          await updateSubmissionStudents(school.id, act.submissionId, act.students);
          mutated = true;
          summaries.push(
            `Moyennes mises à jour en base (${act.students.length} élève(s) recalculé(s)).`
          );
        }
      } catch (err: any) {
        summaries.push(`Action ignorée (${act.type}) : ${err?.message || 'erreur'}`);
      }
    }

    if (mutated) {
      onWorkspaceChanged();
    }
    return summaries;
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || sending) return;

    const userMsg: SchoolChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      content: text,
      createdAt: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');
    setSending(true);
    setNotice(null);

    try {
      const snapshotJson = buildCompactSchoolSnapshot(workspace);
      const systemPrompt = `Tu es Assistant Delmas, l'assistant intelligent officiel de NoteFlow (StudyCloud) connecté EN DIRECT à la base de données de l'établissement scolaire actif.
Tu réponds en français clair, naturel, concis et bienveillant.

DONNÉES EN DIRECT DE L'ÉTABLISSEMENT (Base D1) :
${snapshotJson}

CAPACITÉS D'ACTION DIRECTE EN BASE DE DONNÉES :
Lorsque l'utilisateur demande de CRÉER, MODIFIER, RENOMMER, SUPPRIMER ou CORRIGER des données de l'école (niveaux, classes, matières, coefficients, périodes, profil d'école, validation de relevé, ou modification des notes/moyennes d'élèves dans un relevé reçu), tu réponds brièvement à l'utilisateur ET tu ajoutes À LA FIN de ta réponse un bloc JSON strictement délimité par \`\`\`delmas-school-actions ... \`\`\` contenant un tableau d'actions parmi :
1. Créer des niveaux, classes, trimestres et matières en lot :
   { "type": "apply_structure_plan", "levels": [{"name":"6e","classes":["6e 1","6e 2"]}], "terms": ["Trimestre 1","Trimestre 2","Trimestre 3"], "globalSubjects": [{"name":"Mathématiques","coefficient":3,"targetLevels":["6e"]}] }
2. Modifier un élément existant (utilise son vrai "id" depuis structure) :
   { "type": "update_structure_item", "itemId": "nfstr_...", "name": "Nouveau nom", "coefficient": 3 }
3. Supprimer des éléments de structure (uniquement si demandé explicitement par l'utilisateur) :
   { "type": "delete_structure_items", "ids": ["nfstr_..."] }
4. Mettre à jour les infos de l'école :
   { "type": "update_school_profile", "name": "...", "activeAcademicYear": "2026 - 2027", "gradingScale": 20 }
5. Valider ou demander correction sur un relevé (vrai submissionId) :
   { "type": "review_submission", "submissionId": "nfsub_...", "status": "validated" | "needs_revision", "reviewComment": "..." }
6. Modifier/corriger les élèves ou moyennes d'un relevé reçu (envoie la liste complète mise à jour des élèves du relevé) :
   { "type": "update_submission_students", "submissionId": "nfsub_...", "students": [{"matricule":"...","name":"...","average":14.5,"rank":"1er","mention":"Bien"}] }

Règles strictes :
- Si l'utilisateur pose simplement une question d'analyse ou de suivi, réponds directement sans bloc delmas-school-actions.
- Ne prétends jamais ne pas avoir accès aux données de l'école : tu disposes de toutes les données ci-dessus en direct.`;

      const recentHistory = messages.slice(-8).map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.content,
      }));

      const res = await sendChatMessageToAi({
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentHistory,
          { role: 'user', content: text },
        ],
        prompt: `${systemPrompt}\n\nDemande utilisateur : ${text}`,
        message: text,
        appId: 'moyennes',
        model: activeModel?.model_id,
        modelId: activeModel?.model_id,
        powerLevel,
      });

      const rawReply = String(res?.response || res?.chat_response || '').trim();
      const { cleanReply, actions } = extractActionsFromReply(rawReply);
      const appliedSummaries = actions.length > 0 ? await executeSchoolActions(actions) : [];

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          sender: 'ai',
          content:
            cleanReply ||
            (appliedSummaries.length > 0
              ? 'Modifications appliquées dans votre espace établissement.'
              : 'Je suis prêt à vous aider pour votre établissement.'),
          appliedSummaries,
          createdAt: Date.now(),
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          sender: 'ai',
          content: err?.message || "Erreur lors de la communication avec l'Assistant Delmas.",
          isError: true,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100085] bg-black/55 backdrop-blur-[1px] flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[490px] h-full bg-[#13151a] text-zinc-100 border-l border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* EN-TÊTE IDENTIQUE À ASSISTANT DELMAS DES CAHIERS DE NOTES */}
        <div className="px-3 py-2.5 border-b border-zinc-800/90 bg-[#181a20] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setNotice(null);
              }}
              className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white transition cursor-pointer border border-zinc-700 shrink-0"
              title="Nouvelle discussion"
            >
              <Plus className="w-4 h-4 text-orange-400" />
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <DelmasRobot size={26} variant="blue" />
            </div>

            <div className="min-w-0 flex-1">
              <AiModelPowerSelector
                models={models}
                selectedModelId={activeModel?.model_id || selectedModelId}
                powerLevel={powerLevel}
                hasPurchasedCredits={purchasedCredits > 0}
                disabled={sending}
                direction="down"
                align="left"
                theme="dark"
                compact
                fallbackLabel={activeModel?.nickname || activeModel?.name || 'Assistant Delmas'}
                onSelectModel={(model, nextPower) => {
                  const chosenId = model.model_id || model.id;
                  const starredId = getStarredDefaultModel(models)?.model_id || null;
                  setSelectedModelId(chosenId);
                  setPowerLevel(nextPower);
                  saveAppAiSelection('moyennes', chosenId, nextPower, starredId);
                  setNotice(null);
                }}
                onSelectPowerLevel={(level) => {
                  const starredId = getStarredDefaultModel(models)?.model_id || null;
                  setPowerLevel(level);
                  saveAppAiSelection('moyennes', activeModel?.model_id || selectedModelId, level, starredId);
                }}
                onRequirePaidCredits={() => {
                  setNotice('Ce niveau de puissance nécessite des crédits IA achetés sur votre compte.');
                }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-300 text-xs font-bold transition cursor-pointer shrink-0"
          >
            <DelmasRobot size={15} variant="blue" />
            <span>Fermer</span>
          </button>
        </div>

        {/* BANDEAU DE CONNEXION BASE DE DONNÉES ÉCOLE */}
        <div className="px-3.5 py-2 border-b border-zinc-800/80 bg-[#0f131d] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="truncate font-semibold text-zinc-200">
              {school ? (
                <>
                  Connecté à <strong className="text-blue-300">{school.name}</strong>
                </>
              ) : (
                'Aucun établissement actif'
              )}
            </span>
          </div>
          {school && (
            <span className="text-[10px] font-mono text-zinc-400 shrink-0">
              {workspace?.structure.filter((s) => s.kind === 'class').length || 0} cl. ·{' '}
              {workspace?.submissions.length || 0} relevé(s)
            </span>
          )}
        </div>

        {notice && (
          <div className="mx-3.5 mt-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>{notice}</span>
          </div>
        )}

        {/* FIL DE CONVERSATION */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="py-6 text-center space-y-5">
              <div className="flex flex-col items-center gap-2.5">
                <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center shadow-[0_0_24px_rgba(37,99,235,0.22)]">
                  <DelmasRobot size={46} variant="blue" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-extrabold text-white">
                    Assistant Delmas · Espace École
                  </h2>
                  <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                    Je suis relié en direct à la base de votre école. Demandez-moi de créer vos niveaux, classes et matières, analyser les notes reçues ou corriger des moyennes.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 text-left">
                {QUICK_SUGGESTIONS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend(s.prompt)}
                    className="p-3 rounded-xl bg-[#1b1e26] hover:bg-[#232734] border border-zinc-800 hover:border-blue-500/50 transition cursor-pointer flex items-center justify-between gap-2 group"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-zinc-100 group-hover:text-blue-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate">{s.label}</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 line-clamp-1 mt-0.5">{s.prompt}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-2 ${
                    m.sender === 'user'
                      ? 'bg-[#0051c3] text-white rounded-br-md'
                      : m.isError
                      ? 'bg-rose-950/60 border border-rose-700/70 text-rose-200 rounded-bl-md'
                      : 'bg-[#1c1f27] border border-zinc-800 text-zinc-100 rounded-bl-md'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{m.content}</div>
                  {m.appliedSummaries && m.appliedSummaries.length > 0 && (
                    <div className="pt-2 border-t border-zinc-700/70 space-y-1">
                      {m.appliedSummaries.map((line, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-1.5 text-[11px] font-semibold text-emerald-300"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#1b1e26] border border-zinc-800 w-fit text-xs text-zinc-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
              <span>Assistant Delmas travaille sur votre école...</span>
            </div>
          )}
        </div>

        {/* ZONE DE SAISIE */}
        <div className="p-3 border-t border-zinc-800 bg-[#16181f] shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-end gap-2 bg-[#1f222b] border border-zinc-700/90 focus-within:border-blue-500 rounded-2xl p-2"
          >
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Demandez à Assistant Delmas (ex: crée de la 6e à la Tle, corrige une moyenne, résume les notes...)"
              className="flex-1 bg-transparent text-xs text-white placeholder-zinc-400 resize-none outline-none px-1.5 py-1 max-h-32"
            />
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setMessages([])}
                  className="w-8 h-8 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 flex items-center justify-center cursor-pointer"
                  title="Effacer la conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="w-9 h-9 rounded-xl bg-[#0051c3] hover:bg-[#0044a8] disabled:opacity-45 text-white flex items-center justify-center transition cursor-pointer"
                title="Envoyer"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
};
