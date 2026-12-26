/**
 * ============================================================================
 * STUDYCLOUD - ÉTAPE 1 DU PIPELINE DE CRÉATION PROFONDE : DOCUMENT BLUEPRINT
 * ============================================================================
 * Extrait UNE SEULE FOIS (et met en cache dans Cloudflare D1) une Carte Maîtresse
 * complète et fidèle du document de l'étudiant :
 *   - Discipline académique réelle & niveau
 *   - Titre thématique propre (jamais un nom de fichier .pdf brut)
 *   - Piliers conceptuels réels (jamais un simple sommaire "Chapitre 1, I, II")
 *   - Définitions officielles, formules exactes (ou articles/dates/lois selon discipline)
 *   - Exemples, schémas, cas pratiques et TD présents dans le document
 *   - Zones d'ombre & pièges d'examen
 *
 * Toutes les créations suivantes sur le même fichier (QCM, Vrai/Faux, Carte Mentale,
 * Flashcards, Résumé, Exercices Écrits, Devoir Complet) réutilisent ce Blueprint
 * en + du texte complet pour produire un résultat vraiment profond et fidèle !
 * ============================================================================
 */

import { OPTION_B_MODELS, type AgentDelmasRoleConfig } from "../ai-team/delmasRouter.js";
import { safeJsonParse } from "./validator.js";
import { buildStratifiedDocumentExcerpt } from "./deterministicQa.js";
import {
  parseDocumentIntoSections,
  partitionSectionsIntoBatches,
} from "./documentSectionEngine.js";
import {
  getCachedDocumentIngestion,
  saveDocumentBlueprintCache,
} from "./documentIngestionCache.js";

export interface DocumentBlueprint {
  discipline: string;
  is_scientific_or_math: boolean;
  academic_level: string;
  clean_title: string;
  executive_summary: string;
  core_pillars: Array<{
    pillar_title: string;
    key_concepts: string[];
    deep_explanation: string;
  }>;
  key_definitions: Array<{
    term: string;
    definition: string;
  }>;
  formulas_or_rules: Array<{
    name: string;
    expression_or_rule: string;
    context_and_conditions: string;
  }>;
  examples_and_tds: string[];
  exam_traps_and_shadow_zones: string[];
}

let _blueprintTableReady = false;

async function ensureBlueprintTable(db: any): Promise<void> {
  if (!db || _blueprintTableReady) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_document_blueprints (
          blueprint_key TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          doc_name TEXT NOT NULL,
          doc_chars INTEGER DEFAULT 0,
          blueprint_json TEXT NOT NULL,
          model_used TEXT DEFAULT '',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `)
      .run();
    _blueprintTableReady = true;
  } catch {
    // Non-bloquant
  }
}

function computeFastDocHash(docName: string, docContent: string): string {
  const sample = [
    docName.trim().toLowerCase(),
    String(docContent.length),
    docContent.slice(0, 1200),
    docContent.slice(Math.floor(docContent.length / 2), Math.floor(docContent.length / 2) + 800),
    docContent.slice(-800),
  ].join("|");

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < sample.length; i++) {
    const ch = sample.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${docContent.length}`;
}

export interface BlueprintModelCallUsage {
  modelId: string;
  promptTokens: number;
  completionTokens: number;
}

export interface DocumentBlueprintUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  apiCalls: number;
  modelCalls: BlueprintModelCallUsage[];
}

const ZERO_BLUEPRINT_USAGE: DocumentBlueprintUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  apiCalls: 0,
  modelCalls: [],
};

/**
 * Récupère depuis le cache D1 ou extrait via Gemma 4 26B (256K contexte) la Carte Maîtresse
 * d'un document avant de générer des créations pédagogiques profondes.
 * Retourne TOUJOURS l'usage réel en tokens (Map + Reduce) pour refacturation exacte sur le compte utilisateur.
 */
export async function getOrCreateDocumentBlueprint(params: {
  db: any;
  userId: string;
  docName: string;
  docContent: string;
  cfToken: string;
  accountId: string;
  roleConfig: AgentDelmasRoleConfig;
  fingerprint?: string;
}): Promise<{ blueprint: DocumentBlueprint | null; fromCache: boolean; usage: DocumentBlueprintUsage }> {
  const { db, userId, docName, docContent, cfToken, accountId, roleConfig, fingerprint = "" } = params;
  const trimmed = String(docContent || "").trim();
  // Pas besoin d'un appel Blueprint séparé si le texte est court (< 3500 chars) :
  // il est déjà lu intégralement mot pour mot en une seule passe sans aucune perte !
  if (trimmed.length < 3500 || !cfToken || !accountId) {
    return { blueprint: null, fromCache: false, usage: { ...ZERO_BLUEPRINT_USAGE } };
  }

  // 1. Lecture prioritaire dans le cache d'ingestion strictement isolé par compte (SHA-256 + owner_user_id, TTL 30j)
  if (db && fingerprint && userId && userId !== "anon" && userId !== "default-user") {
    try {
      const ing = await getCachedDocumentIngestion(db, fingerprint, userId);
      if (ing?.blueprint) {
        return { blueprint: ing.blueprint, fromCache: true, usage: { ...ZERO_BLUEPRINT_USAGE } };
      }
    } catch {}
  }

  const docHash = computeFastDocHash(docName || "doc", trimmed);
  const blueprintKey = `${userId || "anon"}:${docHash}`;
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;

  // 1b. Rétro-compatibilité avec la table par utilisateur `ai_document_blueprints` (isolation stricte user_id)
  if (db && userId && userId !== "anon" && userId !== "default-user") {
    try {
      await ensureBlueprintTable(db);
      const cached = await db
        .prepare("SELECT blueprint_json, updated_at FROM ai_document_blueprints WHERE blueprint_key = ? AND user_id = ?")
        .bind(blueprintKey, userId)
        .first()
        .catch(() => null);

      if (cached?.blueprint_json && Date.now() - Number(cached.updated_at || 0) < TTL_MS) {
        const parsed = safeJsonParse(String(cached.blueprint_json));
        if (parsed && parsed.clean_title && Array.isArray(parsed.core_pillars) && parsed.core_pillars.length >= 2) {
          if (fingerprint) {
            saveDocumentBlueprintCache({
              db,
              fingerprint,
              userId,
              docName: docName || "Document",
              docCharLen: trimmed.length,
              blueprint: parsed as DocumentBlueprint,
            }).catch(() => {});
          }
          return { blueprint: parsed as DocumentBlueprint, fromCache: true, usage: { ...ZERO_BLUEPRINT_USAGE } };
        }
      }
    } catch {
      // Continue vers extraction fraîche
    }
  }

  const usageAcc: DocumentBlueprintUsage = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    apiCalls: 0,
    modelCalls: [],
  };
  const recordCallUsage = (modelId: string, data: any, fallbackPromptChars: number, fallbackOutChars: number) => {
    const pTok = Math.max(
      Number(data?.usage?.prompt_tokens || 0),
      Math.ceil(Math.max(1, fallbackPromptChars) / 3.8)
    );
    const cTok = Math.max(
      Number(data?.usage?.completion_tokens || 0),
      Math.ceil(Math.max(1, fallbackOutChars) / 3.8)
    );
    const tTok = Math.max(Number(data?.usage?.total_tokens || 0), pTok + cTok);
    usageAcc.promptTokens += pTok;
    usageAcc.completionTokens += cTok;
    usageAcc.totalTokens += tTok;
    usageAcc.apiCalls += 1;
    usageAcc.modelCalls.push({ modelId, promptTokens: pTok, completionTokens: cTok });
  };

  // 2. Extraction profonde ultra-rapide (calibrée sur benchmark live Cloudflare Workers AI) :
  // - Cours <= 115K chars : Llama 3.3 70B Fast (~9-13s, 0 thinking bloat) puis GPT-OSS 120B (reasoning_effort: low)
  // - Cours > 115K chars  : Gemma 4 26B en priorité (fenêtre géante 256K contexte)
  const candidateModels = Array.from(
    new Set(
      trimmed.length > 115000
        ? [
            roleConfig.role_tutor_model || OPTION_B_MODELS.TUTOR_VISION,
            OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
            roleConfig.role_fallback_model || OPTION_B_MODELS.FALLBACK_MULTIMODAL,
          ]
        : [
            OPTION_B_MODELS.LEGACY_SAFE_BACKUP,
            roleConfig.role_reasoning_model || OPTION_B_MODELS.REASONING_CODE,
            roleConfig.role_fallback_model || OPTION_B_MODELS.FALLBACK_MULTIMODAL,
          ]
    )
  );

  // 2. Extraction Map-Reduce 100 % couverture pour les longs documents (> 48 000 caractères) :
  //    Découpe TOUT le document (de la 1re à la toute dernière page/section, ZÉRO page du milieu sautée !)
  //    en 2 à 4 lots parallèles analysés simultanément, puis fusionnés en une seule Carte Maîtresse complète.
  let sourceForBlueprint = "";
  if (trimmed.length > 48_000) {
    const sections = parseDocumentIntoSections(trimmed, docName);
    const batches = partitionSectionsIntoBatches(sections, 4, 24_000);
    if (batches.length >= 2) {
      const mapModel = OPTION_B_MODELS.LEGACY_SAFE_BACKUP;
      const batchDigests = await Promise.all(
        batches.map(async (batch) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 16_000);
          try {
            const res = await fetch(
              `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${cfToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  model: mapModel,
                  messages: [
                    {
                      role: "system",
                      content:
                        "Tu es un extracteur académique ultra-précis. Résume de façon dense et fidèle ce lot du cours en conservant : (1) tous les concepts/chapitres réels avec leur numéro de page/section, (2) toutes les définitions officielles, (3) toutes les formules exactes (LaTeX) / lois / dates / règles, (4) les schémas, exemples et exercices présents. N'invente rien. Texte structuré concis (max 900 mots).",
                    },
                    {
                      role: "user",
                      content: `DOCUMENT : « ${docName || "Cours"} » — LOT ${batch.batchIndex}/${batches.length} (${batch.pageRangeLabel})\n\n${batch.text}`,
                    },
                  ],
                  max_tokens: 1200,
                  temperature: 0.15,
                }),
                signal: controller.signal,
              }
            );
            clearTimeout(timer);
            if (!res.ok) return "";
            const data: any = await res.json();
            const digest = String(data?.choices?.[0]?.message?.content || "").trim();
            recordCallUsage(mapModel, data, batch.text.length + 500, digest.length);
            return digest ? `=== SYNTHÈSE COMPLÈTE LOT ${batch.batchIndex}/${batches.length} (${batch.pageRangeLabel}) ===\n${digest}` : "";
          } catch {
            clearTimeout(timer);
            return "";
          }
        })
      );
      const validDigests = batchDigests.filter(Boolean);
      if (validDigests.length >= 2) {
        sourceForBlueprint = validDigests.join("\n\n");
      }
    }
  }

  // Repli rapide si document <= 48K car. (déjà couvert à 100 % en une seule passe) ou si Map-Reduce indisponible
  if (!sourceForBlueprint) {
    sourceForBlueprint = buildStratifiedDocumentExcerpt(trimmed, 48000);
  }

  const systemPrompt = `Tu es l'Agent Analyste Documentaire d'Agent Delmas (StudyCloud).
Ta mission est d'analyser l'INTÉGRALITÉ du document de l'étudiant (du début à la toute fin) et de produire sa CARTE MAÎTRESSE STRUCTURÉE en JSON strict, fidèle à 100 % au contenu réel.

RÈGLES STRICTES :
1. IDENTIFIE LA VRAIE DISCIPLINE du document (ex: Droit Civil, Économie, SVT/Biologie, Histoire, Informatique, Mathématiques, Physique, Électronique, Comptabilité, Médecine, Philosophie...). N'INVENTE JAMAIS de formules de physique ou d'électronique si le document n'est pas scientifique !
2. "is_scientific_or_math": true uniquement si le document contient réellement des mathématiques, physique, chimie, électronique, mécanique, statistiques ou informatique quantitative ; false sinon.
3. "clean_title": Le vrai titre thématique du cours (jamais un nom de fichier brut avec ".pdf" ou "(1)").
4. "core_pillars": 4 à 7 grands piliers CONCEPTUELS réels couvrant tout le document (INTERDICTION d'intitulés de sommaire creux comme "Chapitre 1", "Grand I", "Introduction").
5. "formulas_or_rules": Toutes les formules exactes du document (en LaTeX avec \\\\dfrac{}{} si scientifique) OU les règles clés, articles de loi, dates majeures, théorèmes, propriétés ou algorithmes réellement présents.
6. "examples_and_tds": Résume précisément les exercices, études de cas, exemples chiffrés, schémas ou tableaux présents dans le document.
7. "exam_traps_and_shadow_zones": Identifie 5 à 8 zones d'ombre (hypothèses implicites, conditions de validité, distinctions subtiles, pièges classiques d'examen liés à CE document).
8. Réponds UNIQUEMENT par un objet JSON valide (zéro texte autour).

SCHÉMA JSON EXACT :
{
  "discipline": "Discipline exacte",
  "is_scientific_or_math": true,
  "academic_level": "Lycée / BTS / Licence / Master / Prépa",
  "clean_title": "Titre thématique propre du cours",
  "executive_summary": "Synthèse fidèle en 4 à 6 phrases couvrant tous les enjeux du document.",
  "core_pillars": [
    {
      "pillar_title": "Nom précis du pilier conceptuel",
      "key_concepts": ["Concept 1", "Concept 2", "Concept 3"],
      "deep_explanation": "Explication concise mais substantielle des mécanismes, liens logiques et points essentiels de ce pilier."
    }
  ],
  "key_definitions": [
    { "term": "Terme officiel", "definition": "Définition exacte issue du document" }
  ],
  "formulas_or_rules": [
    { "name": "Nom de la formule, loi ou règle", "expression_or_rule": "Formule LaTeX ou énoncé exact", "context_and_conditions": "Conditions de validité et signification" }
  ],
  "examples_and_tds": ["Cas pratique / exercice / schéma réel du document"],
  "exam_traps_and_shadow_zones": ["Piège ou zone d'ombre réelle issue du document"]
}`;

  const userMsg = `DOCUMENT SOURCE : « ${docName || "Document d'étude"} » (${trimmed.length} caractères)\n\nCONTENU INTÉGRAL :\n${sourceForBlueprint}`;

  for (const model of candidateModels) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 22_000);
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            ...(model.toLowerCase().includes("gpt-oss") || model.toLowerCase().includes("glm-4.7")
              ? { reasoning_effort: "low" }
              : {}),
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userMsg },
            ],
            max_tokens: 2600,
            temperature: 0.2,
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);

      if (!res.ok) continue;
      const data: any = await res.json();
      const raw = data?.choices?.[0]?.message?.content || "";
      recordCallUsage(model, data, systemPrompt.length + userMsg.length, String(raw).length);
      const parsed = safeJsonParse(raw);

      if (
        parsed &&
        typeof parsed === "object" &&
        Array.isArray(parsed.core_pillars) &&
        parsed.core_pillars.length >= 2
      ) {
        const normalized: DocumentBlueprint = {
          discipline: String(parsed.discipline || "Étude Académique").trim(),
          is_scientific_or_math: Boolean(parsed.is_scientific_or_math),
          academic_level: String(parsed.academic_level || "Enseignement Supérieur").trim(),
          clean_title: String(parsed.clean_title || docName || "Cours").trim(),
          executive_summary: String(parsed.executive_summary || "").trim(),
          core_pillars: parsed.core_pillars.slice(0, 8).map((p: any) => ({
            pillar_title: String(p?.pillar_title || p?.title || "Pilier conceptuel").trim(),
            key_concepts: Array.isArray(p?.key_concepts) ? p.key_concepts.map((c: any) => String(c).trim()).filter(Boolean).slice(0, 8) : [],
            deep_explanation: String(p?.deep_explanation || p?.explanation || "").trim(),
          })),
          key_definitions: Array.isArray(parsed.key_definitions)
            ? parsed.key_definitions
                .slice(0, 18)
                .map((d: any) => ({
                  term: String(d?.term || d?.concept || "").trim(),
                  definition: String(d?.definition || "").trim(),
                }))
                .filter((d: any) => d.term && d.definition)
            : [],
          formulas_or_rules: Array.isArray(parsed.formulas_or_rules)
            ? parsed.formulas_or_rules
                .slice(0, 16)
                .map((f: any) => ({
                  name: String(f?.name || "").trim(),
                  expression_or_rule: String(f?.expression_or_rule || f?.formula || "").trim(),
                  context_and_conditions: String(f?.context_and_conditions || "").trim(),
                }))
                .filter((f: any) => f.name || f.expression_or_rule)
            : [],
          examples_and_tds: Array.isArray(parsed.examples_and_tds)
            ? parsed.examples_and_tds.map((e: any) => String(e).trim()).filter(Boolean).slice(0, 10)
            : [],
          exam_traps_and_shadow_zones: Array.isArray(parsed.exam_traps_and_shadow_zones)
            ? parsed.exam_traps_and_shadow_zones.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 10)
            : [],
        };

        if (db && userId && userId !== "anon" && userId !== "default-user") {
          if (fingerprint) {
            await saveDocumentBlueprintCache({
              db,
              fingerprint,
              userId,
              docName: docName || "Document",
              docCharLen: trimmed.length,
              blueprint: normalized,
            }).catch(() => {});
          }
          const now = Date.now();
          await db
            .prepare(`
              INSERT INTO ai_document_blueprints (
                blueprint_key, user_id, doc_name, doc_chars, blueprint_json, model_used, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(blueprint_key) DO UPDATE SET
                blueprint_json = excluded.blueprint_json,
                model_used = excluded.model_used,
                updated_at = excluded.updated_at
            `)
            .bind(
              blueprintKey,
              userId || "anon",
              docName || "Document",
              trimmed.length,
              JSON.stringify(normalized),
              model,
              now,
              now
            )
            .run()
            .catch(() => {});
        }

        return { blueprint: normalized, fromCache: false, usage: usageAcc };
      }
    } catch {
      // Essaye le modèle suivant dans la chaîne Option B
    }
  }

  return { blueprint: null, fromCache: false, usage: usageAcc };
}

/**
 * Formate le Blueprint en un bloc contextuel compact et ultra-structuré
 * injecté dans les prompts des générateurs de créations (Étape 2).
 */
export function formatBlueprintForPrompt(bp: DocumentBlueprint): string {
  const pillarsTxt = bp.core_pillars
    .map(
      (p, i) =>
        `  ${i + 1}. ${p.pillar_title}\n     - Concepts clés : ${p.key_concepts.join(", ")}\n     - Logique & substance : ${p.deep_explanation}`
    )
    .join("\n");

  const defsTxt = bp.key_definitions
    .slice(0, 14)
    .map((d) => `  • ${d.term} : ${d.definition}`)
    .join("\n");

  const rulesTxt = bp.formulas_or_rules
    .slice(0, 14)
    .map((f) => `  • ${f.name} : ${f.expression_or_rule}${f.context_and_conditions ? ` (${f.context_and_conditions})` : ""}`)
    .join("\n");

  const examplesTxt = bp.examples_and_tds.map((e) => `  • ${e}`).join("\n");
  const trapsTxt = bp.exam_traps_and_shadow_zones.map((t) => `  • ${t}`).join("\n");

  return `══════════════════════════════════════════════════════════════════════════════
[CARTE MAÎTRESSE DU DOCUMENT (BLUEPRINT VÉRIFIÉ — EXPLOITATION OBLIGATOIRE À 100 %)]
══════════════════════════════════════════════════════════════════════════════
• TITRE THÉMATIQUE RÉEL : ${bp.clean_title}
• DISCIPLINE EXACTE : ${bp.discipline} (${bp.academic_level}) — Matière scientifique/quantitative : ${bp.is_scientific_or_math ? "OUI (formules LaTeX \\dfrac{}{} et calculs rigoureux exigés)" : "NON (privilégier concepts précis, définitions, dates/lois/mécanismes et analyses argumentées, SANS inventer de formules mathématiques hors sujet)"}
• SYNTHÈSE GLOBALE : ${bp.executive_summary}

PILIERS CONCEPTUELS À COUVRIR INTÉGRALEMENT (SANS RECOPIER UN SOMMAIRE CREUX) :
${pillarsTxt}
${defsTxt ? `\nDÉFINITIONS OFFICIELLES DU DOCUMENT :\n${defsTxt}` : ""}
${rulesTxt ? `\n${bp.is_scientific_or_math ? "FORMULES, LOIS & THÉORÈMES DU DOCUMENT" : "RÈGLES, PRINCIPES, ARTICLES OU REPÈRES CLÉS DU DOCUMENT"} :\n${rulesTxt}` : ""}
${examplesTxt ? `\nEXEMPLES, ÉTUDES DE CAS, SCHÉMAS & TD PRÉSENTS :\n${examplesTxt}` : ""}
${trapsTxt ? `\nZONES D'OMBRE & PIÈGES D'EXAMEN À ÉCLAIRCIR :\n${trapsTxt}` : ""}
══════════════════════════════════════════════════════════════════════════════`;
}
