/**
 * ============================================================================
 * STUDYCLOUD — CORRECTION IA RÉELLE & CERTIFICATS D'EXCELLENCE (/api/ai/grade-exam)
 * ============================================================================
 * Remplace l'ancien HTTP 404 (qui basculait sur une heuristique locale) par :
 *  - Authentification stricte (userId vérifié côté serveur, zéro confiance au body)
 *  - Pré-réservation atomique des crédits D1 (`reserveCreditsAtomically`)
 *  - Résolution dynamique du modèle IA du Menu Création (OpenRouter ou Workers AI D1)
 *  - Notation pédagogique rigoureuse sur /20 (question par question + feedback)
 *  - Règlement atomique D1 (ou remboursement 100 % si erreur IA)
 *  - Délivrance et persistance sécurisée des certificats officiels en D1 (>= 16/20)
 * ============================================================================
 */

import {
  refundCreditReservation,
  reserveCreditsAtomically,
  settleCreditReservation,
  type CreditReservation,
} from "../billing/atomicCredits.js";
import {
  checkOpenRouterGuardrails,
  computeOpenRouterUserCredits,
  createEmptyUsageAccumulator,
  createOpenRouterRequester,
  ensureOpenRouterTables,
  getOpenRouterGlobalConfig,
  getOpenRouterModelConfig,
  logOpenRouterUsage,
  resolveOpenRouterApiKey,
} from "../openrouterControl.js";
import { OPTION_B_MODELS } from "../ai-team/delmasRouter.js";

const _ensuredCertTablesDbs = new WeakSet<object>();

export async function ensureExamCertificatesTable(db: D1Database | null): Promise<void> {
  if (!db) return;
  if (_ensuredCertTablesDbs.has(db as unknown as object)) return;
  _ensuredCertTablesDbs.add(db as unknown as object);
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS exam_certificates (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        source_file_id TEXT DEFAULT '',
        source_file_name TEXT DEFAULT '',
        topic TEXT NOT NULL,
        score REAL NOT NULL,
        max_score REAL DEFAULT 20,
        certificate_code TEXT UNIQUE NOT NULL,
        student_name TEXT NOT NULL,
        issued_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `)
    .run()
    .catch(() => {});
  await db
    .prepare("CREATE INDEX IF NOT EXISTS idx_exam_certs_user ON exam_certificates(user_id, issued_at DESC)")
    .run()
    .catch(() => {});
}

function safeParseJsonObject(raw: string): any | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(candidate);
  } catch {}
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

function generateCertificateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  const yr = new Date().getFullYear();
  return `SC-CERT-${yr}-${suffix}`;
}

export async function handleListUserCertificates(params: {
  db: D1Database | null;
  userId: string;
  corsHeaders: Record<string, string>;
}): Promise<Response> {
  const { db, userId, corsHeaders } = params;
  if (!db) {
    return new Response(JSON.stringify({ success: true, data: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
  await ensureExamCertificatesTable(db);
  const { results } = await db
    .prepare(
      `SELECT id, user_id, source_file_id, source_file_name, topic, score, max_score, certificate_code, student_name, issued_at
       FROM exam_certificates
       WHERE user_id = ?
       ORDER BY issued_at DESC
       LIMIT 100`
    )
    .bind(userId)
    .all()
    .catch(() => ({ results: [] }));

  return new Response(JSON.stringify({ success: true, data: results || [] }), {
    status: 200,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

export async function handleGradeExamRequest(params: {
  db: D1Database | null;
  env: Record<string, any>;
  userId: string;
  body: any;
  cfToken: string;
  accountId: string;
  corsHeaders: Record<string, string>;
}): Promise<Response> {
  const { db, env, userId, body, cfToken, accountId, corsHeaders } = params;
  const startedAt = Date.now();

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: "Service de base de données indisponible." }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }

  const exam = body?.exam || {};
  const answers = body?.answers || {};
  const studentName = String(body?.studentName || "Étudiant StudyCloud").trim().slice(0, 120);
  const topic = String(body?.topic || exam?.titre || exam?.title || "Épreuve StudyCloud").trim().slice(0, 180);
  const sourceFileId = String(body?.sourceFileId || "").trim().slice(0, 128);
  const sourceFileName = String(body?.sourceFileName || "").trim().slice(0, 180);

  // 1. Vérifier blocage abonnement/compte avant toute inférence
  const [userRow, creditRow, blockedSub]: any[] = await Promise.all([
    db.prepare("SELECT is_blocked FROM users WHERE id = ? LIMIT 1").bind(userId).first().catch(() => null),
    db
      .prepare("SELECT credits_balance, gift_remaining, purchased_remaining, is_blocked FROM user_ai_credits WHERE user_id = ? LIMIT 1")
      .bind(userId)
      .first()
      .catch(() => null),
    db
      .prepare(
        `SELECT id FROM active_subscriptions
         WHERE user_id = ? AND status = 'blocked'
           AND (product_type = 'ai' OR COALESCE(block_scope, '') = 'full_account')
         LIMIT 1`
      )
      .bind(userId)
      .first()
      .catch(() => null),
  ]);

  if (Number(userRow?.is_blocked || 0) === 1 || Number(creditRow?.is_blocked || 0) === 1 || blockedSub) {
    return new Response(
      JSON.stringify({
        success: false,
        code: blockedSub ? "SUBSCRIPTION_BLOCKED" : "ACCOUNT_BLOCKED",
        error: "Votre accès IA est actuellement suspendu. Vérifiez votre compte ou vos abonnements.",
      }),
      { status: 402, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }

  // 2. Résoudre le modèle IA configuré dans le Tableau de Bord pour `creation-ia`
  await ensureOpenRouterTables(db);
  const orGlobalCfg = await getOpenRouterGlobalConfig(db);
  const assignedOrRow: any = await db
    .prepare(
      `SELECT model_id, paid_credits_only
       FROM ai_app_model_assignments
       WHERE app_id = 'creation-ia' AND source = 'openrouter' AND is_enabled = 1
       ORDER BY is_default DESC, updated_at DESC
       LIMIT 1`
    )
    .first()
    .catch(() => null);

  let useOpenRouter = false;
  let orModelCfg: any = null;
  let orApiKey = "";
  let orSecretName = "OPENROUTER_API_KEY";
  let paidOnly = false;

  if (assignedOrRow?.model_id) {
    const cfg = await getOpenRouterModelConfig(db, String(assignedOrRow.model_id));
    if (cfg && cfg.is_enabled === 1) {
      const wantPaidOnly = Number(assignedOrRow.paid_credits_only || 0) === 1;
      const paidBal = Math.max(0, Number(creditRow?.purchased_remaining || 0));
      const totalBal = Math.max(0, Number(creditRow?.credits_balance || 0));
      const guard = await checkOpenRouterGuardrails({
        db,
        env,
        userId,
        userCreditsBalance: totalBal,
        userPurchasedCredits: paidBal,
        globalCfg: orGlobalCfg,
        modelCfg: cfg,
        paidCreditsOnly: wantPaidOnly,
      });
      if (guard.allowed) {
        const keyRes = resolveOpenRouterApiKey(env, cfg.secret_env_name, [
          cfg.api_token,
          orGlobalCfg.openrouter_api_key,
        ]);
        if (keyRes.apiKey) {
          useOpenRouter = true;
          orModelCfg = cfg;
          orApiKey = keyRes.apiKey;
          orSecretName = keyRes.secretNameUsed;
          paidOnly = wantPaidOnly;
        }
      }
    }
  }

  // 3. Pré-réservation atomique des crédits AVANT tout appel IA
  const holdResult = await reserveCreditsAtomically({
    db,
    userId,
    actionType: "grade_exam",
    targetHold: 1.5,
    minRequiredBalance: 0.1,
    purchasedOnly: paidOnly,
  });

  if (!holdResult.ok || !holdResult.reservation) {
    const isPaidErr = holdResult.reason === "PURCHASED_CREDITS_REQUIRED";
    return new Response(
      JSON.stringify({
        success: false,
        code: isPaidErr ? "PURCHASED_CREDITS_REQUIRED" : "INSUFFICIENT_CREDITS",
        error: isPaidErr
          ? "Ce modèle de correction IA exige des crédits achetés."
          : "Crédits IA insuffisants pour corriger votre copie. Rechargez vos crédits IA pour continuer.",
      }),
      { status: 402, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }

  const reservation: CreditReservation = holdResult.reservation;

  // 4. Construire le sujet + les réponses de l'étudiant (bornés proprement)
  const serializedExam = JSON.stringify(exam).slice(0, 24_000);
  const serializedAnswers = JSON.stringify(answers).slice(0, 16_000);

  const gradingSystemPrompt = `Tu es un correcteur officiel exigeant et bienveillant de StudyCloud.
Tu corriges la copie d'un étudiant sur 20 points en vérifiant la JUSTESSE SCIENTIFIQUE, MÉTHODOLOGIQUE ET FACTUELLE de chaque réponse par rapport à l'énoncé et au corrigé attendu (ne donne JAMAIS de points pour du remplissage, des réponses hors-sujet ou des copier-coller de la question).
Réponds EXCLUSIVEMENT par un objet JSON valide (sans texte avant ni après) respectant exactement ce schéma :
{
  "scoreTotal": number (0 à 20, arrondi à 0.25),
  "scoreP1": number (0 à 5),
  "scoreP2": number (0 à 5),
  "scoreP3": number (0 à 5),
  "scoreP4": number (0 à 5),
  "feedbackGlobal": "Appréciation claire, pédagogique et constructive en français (2-4 phrases)",
  "exercices": {
    "<clé de la question / exercice tel que présent dans answers ou l'énoncé>": {
      "points": number,
      "maxPoints": number,
      "commentaire": "Explication précise de ce qui est juste ou à corriger",
      "correctionAttendue": "Éléments clés de la réponse attendue"
    }
  }
}`;

  const gradingUserPrompt = `ÉPREUVE : ${topic}
SUJET & BARÈME :
${serializedExam}

COPIE DE L'ÉTUDIANT (${studentName}) :
${serializedAnswers}

Corrige rigoureusement chaque réponse, calcule la note réelle sur 20, et retourne uniquement le JSON demandé.`;

  let rawModelOutput = "";
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let modelLabel = "Agent Delmas Correcteur";
  let creditsDeducted = 0.25;
  const orUsageAcc = createEmptyUsageAccumulator();

  try {
    if (useOpenRouter && orModelCfg && orApiKey) {
      const requester = createOpenRouterRequester({
        apiKey: orApiKey,
        modelCfg: orModelCfg,
        globalCfg: orGlobalCfg,
        usageAcc: orUsageAcc,
      });
      const res = await requester({
        model: orModelCfg.model_id,
        messages: [
          { role: "system", content: gradingSystemPrompt },
          { role: "user", content: gradingUserPrompt },
        ],
        tools: [],
        maxTokens: 3072,
      });
      if (!res.ok || !res.message?.content) {
        throw new Error(res.errorText || `OpenRouter HTTP ${res.status}`);
      }
      rawModelOutput = String(res.message.content || "");
      promptTokens = orUsageAcc.promptTokens;
      completionTokens = orUsageAcc.completionTokens;
      totalTokens = orUsageAcc.totalTokens || (promptTokens + completionTokens);
      modelLabel = orModelCfg.display_name || orModelCfg.model_id;
      const orBilling = computeOpenRouterUserCredits({
        modelCfg: orModelCfg,
        globalCfg: orGlobalCfg,
        usage: orUsageAcc,
      });
      creditsDeducted = Math.max(0.05, Number(orBilling.creditsDeducted || 0.25));
    } else {
      if (!cfToken || !accountId) {
        throw new Error("Moteur IA de correction non configuré.");
      }
      const cfModel = OPTION_B_MODELS.LEGACY_SAFE_BACKUP;
      const ctrl = new AbortController();
      const tId = setTimeout(() => ctrl.abort(), 35_000);
      let cfRes: Response;
      try {
        cfRes = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${cfToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: cfModel,
              messages: [
                { role: "system", content: gradingSystemPrompt },
                { role: "user", content: gradingUserPrompt },
              ],
              max_tokens: 3072,
              temperature: 0.2,
            }),
            signal: ctrl.signal,
          }
        );
      } finally {
        clearTimeout(tId);
      }
      if (!cfRes.ok) {
        throw new Error(`Workers AI HTTP ${cfRes.status}`);
      }
      const cfJson: any = await cfRes.json();
      rawModelOutput = String(cfJson?.choices?.[0]?.message?.content || "");
      promptTokens = Number(cfJson?.usage?.prompt_tokens || Math.ceil((gradingSystemPrompt.length + gradingUserPrompt.length) / 4));
      completionTokens = Number(cfJson?.usage?.completion_tokens || Math.ceil(rawModelOutput.length / 4));
      totalTokens = Number(cfJson?.usage?.total_tokens || (promptTokens + completionTokens));
      modelLabel = cfModel;

      const cfgRow: any = await db
        .prepare("SELECT tokens_per_credit, min_deduction_credit FROM ai_billing_config WHERE id = 'default' LIMIT 1")
        .first()
        .catch(() => null);
      const tpc = Math.max(100, Number(cfgRow?.tokens_per_credit || 1000));
      const minCr = Math.max(0.01, Number(cfgRow?.min_deduction_credit || 0.05));
      creditsDeducted = Math.max(minCr, +(totalTokens / tpc).toFixed(2));
    }

    const parsed = safeParseJsonObject(rawModelOutput);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Réponse de correction IA non exploitable.");
    }

    const clampScore = (v: any, max: number) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0;
      return Math.round(Math.min(max, Math.max(0, n)) * 4) / 4;
    };

    const scoreTotal = clampScore(parsed.scoreTotal, 20);
    const scoreP1 = clampScore(parsed.scoreP1 ?? scoreTotal / 4, 5);
    const scoreP2 = clampScore(parsed.scoreP2 ?? scoreTotal / 4, 5);
    const scoreP3 = clampScore(parsed.scoreP3 ?? scoreTotal / 4, 5);
    const scoreP4 = clampScore(parsed.scoreP4 ?? scoreTotal / 4, 5);
    const feedbackGlobal =
      String(parsed.feedbackGlobal || "").trim() ||
      (scoreTotal >= 16
        ? "Excellente maîtrise du sujet ! Vos démonstrations sont claires et rigoureuses."
        : scoreTotal >= 10
        ? "Travail satisfaisant dans l'ensemble. Revoyez les points précisés ci-dessous pour progresser."
        : "Des notions clés restent à consolider. Reprenez les corrections détaillées étape par étape.");
    const exercices = parsed.exercices && typeof parsed.exercices === "object" ? parsed.exercices : {};

    // 5. Règlement atomique D1 des crédits consommés
    const settled = await settleCreditReservation({
      db,
      reservation,
      actualCredits: creditsDeducted,
      totalTokens,
      promptTokens,
      completionTokens,
      actionType: "grade_exam",
      modelLabel,
    });

    if (useOpenRouter && orModelCfg) {
      await logOpenRouterUsage({
        db,
        userId,
        conversationId: sourceFileId || undefined,
        assistantContext: "grade_exam",
        modelId: orModelCfg.model_id,
        secretEnvName: orSecretName,
        reasoningEffort: orGlobalCfg.reasoning_effort,
        usage: orUsageAcc,
        creditsDeducted,
        latencyMs: Date.now() - startedAt,
        toolSteps: 0,
        hasMedia: false,
        status: "ok",
        promptPreview: `Correction examen: ${topic}`,
      }).catch(() => {});
    }

    // 6. Certificat officiel en D1 si score >= 16/20
    const eligible = scoreTotal >= 16;
    let certificateInfo = {
      eligible,
      awarded: false,
      alreadyIssued: false,
      certificate: null as any,
      message: eligible
        ? "Félicitations ! Vous avez atteint l'excellence (>= 16/20)."
        : "Obtenez au moins 16/20 pour débloquer le certificat d'excellence officiel.",
    };

    if (eligible) {
      await ensureExamCertificatesTable(db);
      const existingCert: any = await db
        .prepare(
          `SELECT * FROM exam_certificates
           WHERE user_id = ? AND topic = ? AND COALESCE(source_file_id, '') = ?
           LIMIT 1`
        )
        .bind(userId, topic, sourceFileId)
        .first()
        .catch(() => null);

      if (existingCert) {
        certificateInfo = {
          eligible: true,
          awarded: false,
          alreadyIssued: true,
          certificate: existingCert,
          message: "Vous possédez déjà un certificat d'excellence pour cette épreuve.",
        };
      } else {
        const certId = `cert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const certCode = generateCertificateCode();
        const issuedAt = new Date().toISOString();
        await db
          .prepare(
            `INSERT INTO exam_certificates (
               id, user_id, source_file_id, source_file_name, topic, score, max_score, certificate_code, student_name, issued_at
             ) VALUES (?, ?, ?, ?, ?, ?, 20, ?, ?, ?)`
          )
          .bind(certId, userId, sourceFileId, sourceFileName, topic, scoreTotal, certCode, studentName, issuedAt)
          .run()
          .catch(() => {});

        certificateInfo = {
          eligible: true,
          awarded: true,
          alreadyIssued: false,
          certificate: {
            id: certId,
            user_id: userId,
            source_file_id: sourceFileId,
            source_file_name: sourceFileName,
            topic,
            score: scoreTotal,
            max_score: 20,
            certificate_code: certCode,
            student_name: studentName,
            issued_at: issuedAt,
          },
          message: `Certificat d'excellence officiel délivré (${certCode}) !`,
        };
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        scoreTotal,
        scoreP1,
        scoreP2,
        scoreP3,
        scoreP4,
        feedbackGlobal,
        exercices,
        certificateInfo,
        creditsDeducted,
        remainingCredits: settled.remainingCredits,
        modelUsed: modelLabel,
      }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (err: any) {
    await refundCreditReservation(db, reservation, "grade_exam_error").catch(() => {});
    return new Response(
      JSON.stringify({
        success: false,
        error: "La correction IA n'a pas pu aboutir. Aucun crédit n'a été prélevé. Veuillez réessayer.",
      }),
      { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
}
