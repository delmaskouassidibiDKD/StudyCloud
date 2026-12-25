/**
 * StudyCloud — NoteFlow École : Assistant IA de Création de Structure Scolaire
 * Utilise strictement les modèles IA configurés dynamiquement dans la base StudyCloud
 * (aucun modèle codé en dur) pour générer en quelques secondes un plan modifiable de
 * Niveaux, Classes, Trimestres/Semestres et Matières avec coefficients, applicable en 1 clic.
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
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
  type SchoolStructurePlanInput,
} from '../../../services/noteflowSchoolsApi';
import { getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';
import { NoteFlow3DIcon } from '../../HomeApp3DIcons';

interface SchoolStructureAiDrawerProps {
  open: boolean;
  onClose: () => void;
  schoolId: string;
  schoolName: string;
  academicYear: string;
  onApplied: () => void;
}

interface GeneratedPlanPreview {
  levels: Array<{ name: string; classes: string[]; enabled: boolean }>;
  terms: Array<{ name: string; enabled: boolean }>;
  globalSubjects: Array<{
    name: string;
    coefficient: number;
    targetLevels: string[];
    enabled: boolean;
  }>;
}

const QUICK_PROMPTS = [
  {
    label: 'Collège complet (6e à 3e)',
    prompt:
      'Crée une structure de collège complet de la 6e à la 3e, avec 3 classes par niveau (ex: 6e 1, 6e 2, 6e 3), 3 trimestres, et toutes les matières classiques (Mathématiques, Français, Anglais, Histoire-Géographie, SVT, Physique-Chimie, EDHC, EPS, Arts Plastiques) avec leurs coefficients.',
  },
  {
    label: 'Lycée (2nde, 1ère, Terminale)',
    prompt:
      'Crée un lycée complet (2nde, 1ère, Terminale) avec les séries A1, C1 et D1 pour chaque niveau, 3 trimestres, et les matières principales avec coefficients adaptés (Maths, Français, Philosophie, Physique-Chimie, SVT, Anglais, Histoire-Géo, Allemand/Espagnol, EPS).',
  },
  {
    label: 'Collège + Lycée (6e à Tle)',
    prompt:
      'Crée un établissement secondaire complet de la 6e à la Terminale avec 2 classes par niveau, 3 trimestres et toutes les matières principales affectées aux bons niveaux.',
  },
  {
    label: 'Université (Licence 1 à Master 2)',
    prompt:
      'Crée une faculté universitaire de Licence 1 à Master 2 (L1, L2, L3, M1, M2) avec Groupes A et B, 2 semestres, et les unités d’enseignement principales (Algorithmique, Base de données, Mathématiques, Réseaux, Droit, Anglais, Gestion de projet).',
  },
];

function extractJsonPlan(rawText: string): GeneratedPlanPreview | null {
  if (!rawText) return null;
  let candidate = rawText.trim();
  const fenced = candidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) candidate = fenced[1].trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidate = candidate.slice(firstBrace, lastBrace + 1);
  }
  try {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== 'object') return null;

    const levelsRaw = Array.isArray(parsed.levels) ? parsed.levels : [];
    const levels = levelsRaw
      .map((l: any) => ({
        name: String(l?.name || l || '').trim(),
        classes: Array.isArray(l?.classes)
          ? l.classes.map((c: any) => String(c?.name || c || '').trim()).filter(Boolean)
          : [],
        enabled: true,
      }))
      .filter((l: any) => l.name);

    const termsRaw = Array.isArray(parsed.terms) ? parsed.terms : [];
    const terms = termsRaw
      .map((t: any) => ({ name: String(t?.name || t || '').trim(), enabled: true }))
      .filter((t: any) => t.name);

    const subjectsRaw = Array.isArray(parsed.globalSubjects || parsed.subjects)
      ? parsed.globalSubjects || parsed.subjects
      : [];
    const allLevelNames = levels.map((l: any) => l.name);
    const globalSubjects = subjectsRaw
      .map((s: any) => ({
        name: String(s?.name || s || '').trim(),
        coefficient: Number.isFinite(Number(s?.coefficient)) && Number(s?.coefficient) > 0 ? Number(s.coefficient) : 1,
        targetLevels:
          Array.isArray(s?.targetLevels) && s.targetLevels.length > 0
            ? s.targetLevels.map((x: any) => String(x || '').trim()).filter(Boolean)
            : allLevelNames,
        enabled: true,
      }))
      .filter((s: any) => s.name);

    if (levels.length === 0 && globalSubjects.length === 0 && terms.length === 0) {
      return null;
    }
    return { levels, terms, globalSubjects };
  } catch {
    return null;
  }
}

export const SchoolStructureAiDrawer: React.FC<SchoolStructureAiDrawerProps> = ({
  open,
  onClose,
  schoolId,
  schoolName,
  academicYear,
  onApplied,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);

  const [aiModels, setAiModels] = useState<AppAiModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>('standard');
  const [hasPurchasedCredits, setHasPurchasedCredits] = useState<boolean>(true);

  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<GeneratedPlanPreview | null>(null);
  const [appliedMsg, setAppliedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const syncModels = async () => {
      let paidOk = true;
      try {
        const uid =
          localStorage.getItem('unifolder_user_id') ||
          localStorage.getItem('studycloud_user_id') ||
          '';
        if (uid && uid !== 'default-user') {
          const creditsRes = await getUserAiCreditsLive(uid);
          if (!cancelled && creditsRes?.success && creditsRes.credits) {
            paidOk = Number(creditsRes.credits.purchased_remaining ?? 0) > 0;
            setHasPurchasedCredits(paidOk);
          }
        } else {
          paidOk = false;
          if (!cancelled) setHasPurchasedCredits(false);
        }
      } catch {}

      try {
        const list = await fetchAppAiModels('moyennes', { force: true });
        if (cancelled || !Array.isArray(list) || list.length === 0) return;
        setAiModels(list);
        const init = resolveInitialAppAiSelection('moyennes', list, paidOk);
        if (init.model?.model_id) setSelectedModelId(init.model.model_id);
        setPowerLevel(init.powerLevel);
      } catch {}
    };
    void syncModels();
    const handleLiveRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      void syncModels();
    };
    window.addEventListener('focus', handleLiveRefresh);
    document.addEventListener('visibilitychange', handleLiveRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleLiveRefresh);
      document.removeEventListener('visibilitychange', handleLiveRefresh);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const handleGenerate = async (customPrompt?: string) => {
    const query = (customPrompt ?? prompt).trim();
    if (!query) {
      setError('Décrivez la structure souhaitée (ex: 6e à Terminale, 3 classes par niveau, matières...).');
      return;
    }
    if (customPrompt) setPrompt(customPrompt);
    setGenerating(true);
    setError(null);
    setAppliedMsg(null);
    setPlan(null);

    try {
      const activeModel =
        aiModels.find((m) => m.model_id === selectedModelId || m.id === selectedModelId) ||
        aiModels.find((m) => Number(m.is_default) === 1) ||
        aiModels[0];

      if (activeModel?.paid_credits_only && !hasPurchasedCredits) {
        setError('Ce modèle nécessite des crédits IA achetés. Achetez des crédits ou choisissez un modèle accessible avec les crédits gratuits.');
        setGenerating(false);
        return;
      }

      const systemInstruction = `Tu es l'architecte pédagogique de NoteFlow pour l'établissement "${schoolName}" (année ${academicYear}).
L'utilisateur te décrit la structure scolaire souhaitée (niveaux, classes, périodes, matières et coefficients).
RÉPONDS UNIQUEMENT avec un objet JSON valide (sans texte avant ni après) respectant exactement ce schéma :
{
  "levels": [
    { "name": "6e", "classes": ["6e 1", "6e 2", "6e 3"] }
  ],
  "terms": ["Trimestre 1", "Trimestre 2", "Trimestre 3"],
  "globalSubjects": [
    { "name": "Mathématiques", "coefficient": 3, "targetLevels": ["6e", "5e"] }
  ]
}
Assure-toi que chaque "targetLevels" contient exactement les noms présents dans "levels".`;

      const effectivePower: AiPowerLevel = activeModel?.supports_power_levels
        ? powerLevel
        : 'standard';

      const res = await sendChatMessageToAi({
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: query },
        ],
        prompt: `${systemInstruction}\n\nDemande utilisateur : ${query}`,
        message: query,
        appId: 'moyennes',
        assistantContext: 'teacher_gradebook',
        useAgentToolLoop: false,
        delmasMode: effectivePower !== 'standard' ? 'powerful' : 'standard',
        model: activeModel?.model_id,
        selectedModel: activeModel?.model_id,
        modelId: activeModel?.model_id,
        powerLevel: effectivePower,
        directFileMode: Boolean(activeModel?.direct_file_mode),
      });

      const rawText = String(res?.response || res?.chat_response || '');
      const parsed = extractJsonPlan(rawText);
      if (!parsed) {
        setError("L'IA n'a pas renvoyé un plan structuré exploitable. Précisez votre demande et réessayez.");
      } else {
        setPlan(parsed);
      }
    } catch (e: any) {
      setError(e?.message || "Erreur lors de la génération avec l'IA.");
    } finally {
      setGenerating(false);
    }
  };

  const handleApply = async () => {
    if (!plan) return;
    setApplying(true);
    setError(null);
    try {
      const activeLevels = plan.levels.filter((l) => l.enabled);
      const activeLevelNames = new Set(activeLevels.map((l) => l.name));
      const payload: SchoolStructurePlanInput = {
        academicYear,
        levels: activeLevels.map((l) => ({ name: l.name, classes: l.classes })),
        terms: plan.terms.filter((t) => t.enabled).map((t) => t.name),
        globalSubjects: plan.globalSubjects
          .filter((s) => s.enabled)
          .map((s) => ({
            name: s.name,
            coefficient: s.coefficient,
            targetLevels: s.targetLevels.filter((ln) => activeLevelNames.has(ln)),
          })),
      };

      const res = await applySchoolStructurePlan(schoolId, payload);
      setAppliedMsg(
        `${res.createdCount} élément(s) créé(s) dans votre établissement${
          res.skippedCount > 0 ? ` (${res.skippedCount} déjà présent(s))` : ''
        }.`
      );
      onApplied();
    } catch (e: any) {
      setError(e?.message || "Impossible d'appliquer cette structure.");
    } finally {
      setApplying(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-[100060] bg-slate-950/60 backdrop-blur-[2px] flex justify-end"
      onClick={() => !generating && !applying && onClose()}
    >
      <div
        className={`w-full max-w-xl h-full flex flex-col border-l shadow-2xl ${tk.modalPanel}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`px-5 py-4 flex items-center justify-between gap-3 shrink-0 ${tk.modalHeader}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#0051c3]/10 border border-[#0051c3]/25 flex items-center justify-center shrink-0">
              <NoteFlow3DIcon className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className={`text-sm font-bold truncate ${tk.heading}`}>
                Assistant IA · Structure & Matières
              </h2>
              <p className={`text-xs truncate ${tk.muted}`}>
                Générez automatiquement niveaux, classes, périodes et matières
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !generating && !applying && onClose()}
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${tk.btnSecondary}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Sélecteur dynamique du modèle IA StudyCloud */}
          {aiModels.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-medium ${tk.muted}`}>Modèle IA actif</span>
              <AiModelPowerSelector
                models={aiModels}
                selectedModelId={selectedModelId}
                powerLevel={powerLevel}
                hasPurchasedCredits={hasPurchasedCredits}
                direction="down"
                align="right"
                compact
                theme={isBlack ? 'dark' : 'adaptive'}
                onSelectModel={(model, nextLevel) => {
                  const chosenId = model.model_id || model.id;
                  setSelectedModelId(chosenId);
                  setPowerLevel(nextLevel);
                  const defId = getStarredDefaultModel(aiModels)?.model_id || null;
                  saveAppAiSelection('moyennes', chosenId, nextLevel, defId);
                }}
                onSelectPowerLevel={(nextLevel) => {
                  setPowerLevel(nextLevel);
                  if (selectedModelId) {
                    const defId = getStarredDefaultModel(aiModels)?.model_id || null;
                    saveAppAiSelection('moyennes', selectedModelId, nextLevel, defId);
                  }
                }}
                onRequirePaidCredits={() => {
                  setError('Ce modèle nécessite des crédits IA achetés.');
                }}
              />
            </div>
          )}

          {/* Modèles rapides en 1 clic */}
          <div className="space-y-2">
            <span className={`block text-[11px] font-bold uppercase tracking-wider ${tk.subtle}`}>
              Modèles rapides
            </span>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={generating}
                  onClick={() => handleGenerate(qp.prompt)}
                  className={`px-2 py-1.5 sm:px-2.5 rounded-lg text-[10.5px] sm:text-xs font-medium leading-tight text-left sm:text-center border transition cursor-pointer ${
                    isBlack
                      ? 'bg-[#0b1120] border-slate-700 text-slate-200 hover:border-blue-500'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-[#0051c3] hover:text-[#0051c3]'
                  }`}
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>

          {/* Zone de demande libre */}
          <div className="space-y-2">
            <label className={`block text-xs font-semibold ${tk.text}`}>
              Décrivez votre établissement
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex: Crée les niveaux 6e, 5e, 4e, 3e avec 3 classes par niveau (6e 1, 6e 2, 6e 3), 3 trimestres et les matières Maths (coeff 4), Français (coeff 3), Anglais (coeff 2)..."
              className={`w-full p-3 rounded-lg text-xs resize-none ${tk.input}`}
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={generating || !prompt.trim()}
                onClick={() => handleGenerate()}
                className={`h-9 px-4 rounded-lg text-xs flex items-center gap-2 ${tk.btnPrimary}`}
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Génération en cours...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Générer le plan</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                isBlack ? 'bg-rose-950/50 border-rose-800 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {appliedMsg && (
            <div
              className={`p-3.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 ${
                isBlack
                  ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {appliedMsg}
              </span>
              <button
                type="button"
                onClick={onClose}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold ${tk.btnSecondary}`}
              >
                Fermer
              </button>
            </div>
          )}

          {/* Aperçu modifiable avant application */}
          {plan && (
            <div className={`rounded-xl border p-4 space-y-4 ${tk.cardMuted}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-bold ${tk.heading}`}>
                  Aperçu du plan proposé (cochez ce que vous souhaitez créer)
                </span>
              </div>

              {plan.levels.length > 0 && (
                <div className="space-y-1.5">
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${tk.subtle}`}>
                    Niveaux & Classes ({plan.levels.filter((l) => l.enabled).length})
                  </div>
                  <div className="space-y-1.5">
                    {plan.levels.map((lvl, idx) => (
                      <label
                        key={`${lvl.name}-${idx}`}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer ${
                          isBlack ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={lvl.enabled}
                          onChange={() =>
                            setPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    levels: prev.levels.map((x, i) =>
                                      i === idx ? { ...x, enabled: !x.enabled } : x
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="mt-0.5 rounded accent-[#0051c3]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-bold ${tk.heading}`}>{lvl.name}</div>
                          <div className={`text-[11px] mt-0.5 ${tk.muted}`}>
                            Classes : {lvl.classes.length > 0 ? lvl.classes.join(', ') : 'Aucune classe'}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {plan.terms.length > 0 && (
                <div className="space-y-1.5">
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${tk.subtle}`}>
                    Périodes ({plan.terms.filter((t) => t.enabled).length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {plan.terms.map((t, idx) => (
                      <label
                        key={`${t.name}-${idx}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                          isBlack ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={t.enabled}
                          onChange={() =>
                            setPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    terms: prev.terms.map((x, i) =>
                                      i === idx ? { ...x, enabled: !x.enabled } : x
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="rounded accent-[#0051c3]"
                        />
                        <span>{t.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {plan.globalSubjects.length > 0 && (
                <div className="space-y-1.5">
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${tk.subtle}`}>
                    Matières & Coefficients ({plan.globalSubjects.filter((s) => s.enabled).length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {plan.globalSubjects.map((s, idx) => (
                      <label
                        key={`${s.name}-${idx}`}
                        className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                          isBlack ? 'bg-[#111827] border-slate-800' : 'bg-white border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={s.enabled}
                          onChange={() =>
                            setPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    globalSubjects: prev.globalSubjects.map((x, i) =>
                                      i === idx ? { ...x, enabled: !x.enabled } : x
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="mt-0.5 rounded accent-[#0051c3]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className={`font-semibold truncate ${tk.heading}`}>{s.name}</span>
                            <span className={`text-[10px] font-mono ${tk.muted}`}>Coeff {s.coefficient}</span>
                          </div>
                          <div className={`text-[10px] truncate ${tk.subtle}`}>
                            {s.targetLevels.join(', ')}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleApply}
                  className={`h-9 px-5 rounded-lg text-xs flex items-center gap-2 ${tk.btnPrimary}`}
                >
                  {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>{applying ? 'Application en cours...' : "Appliquer toute cette structure à l'école"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
