import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

async function runTests() {
  const serverSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/server.ts"),
    "utf8"
  );
  const telemetrySrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/creations/creationTelemetry.ts"),
    "utf8"
  );
  const examGraderSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/creations/examGrader.ts"),
    "utf8"
  );
  const expertsSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/ai-team/experts.ts"),
    "utf8"
  );
  const orchSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/ai-team/orchestrator.ts"),
    "utf8"
  );
  const sandboxIndexSrc = fs.readFileSync(
    path.join(root, "dkd-studio-sandbox/src/index.ts"),
    "utf8"
  );
  const creationAgentSrc = fs.readFileSync(
    path.join(root, "dkd-studio-sandbox/src/creationAgent.ts"),
    "utf8"
  );
  const assistantChatSrc = fs.readFileSync(
    path.join(root, "src/components/AssistantChat.tsx"),
    "utf8"
  );
  const liveVoiceSrc = fs.readFileSync(
    path.join(root, "src/services/liveVoiceEngine.ts"),
    "utf8"
  );

  // 1. Strict IDOR protection in workshop-backend (conversations, messages, ai_creations, ai_creation_runs, teacher loop)
  assert.ok(
    serverSrc.includes("WHERE messages.conversation_id = excluded.conversation_id"),
    "messages ON CONFLICT(id) DO UPDATE must be scoped to same conversation_id"
  );
  assert.ok(
    serverSrc.includes("WHERE ai_creations.conversation_id = excluded.conversation_id"),
    "ai_creations ON CONFLICT(id) DO UPDATE must be scoped to same conversation_id"
  );
  assert.ok(
    serverSrc.includes("UPDATE conversations SET updated_at = datetime('now') WHERE id = ? AND user_id = ?"),
    "conversations timestamp update must verify user_id"
  );
  assert.ok(
    !serverSrc.includes('userId: String(body.userId || req.headers.get("x-user-id") || "").trim()'),
    "runTeacherDelmasAgentLoop must NEVER receive unverified body.userId / x-user-id"
  );
  assert.ok(
    telemetrySrc.includes("WHERE ai_creation_runs.user_id = excluded.user_id"),
    "ai_creation_runs ON CONFLICT(id) DO UPDATE must preserve user_id ownership"
  );

  // 2. CreationAgent cold-start DO initialization on REST routes + web search AFTER credit reservation
  assert.ok(
    creationAgentSrc.includes("async ensureOwnerContext(ownerUserId: string, conversationId: string)") &&
      sandboxIndexSrc.includes("await stub.ensureOwnerContext(auth.userId, safeConvId);"),
    "REST /api/creation-agent/:convId/* must initialize DO owner context before upsertFile/resolveVisualR2Key"
  );
  const reserveIdx = sandboxIndexSrc.indexOf('actionType: "voice_chat"');
  const webSearchCallIdx = sandboxIndexSrc.indexOf("const webRes = await performLiveWebSearch(message");
  assert.ok(
    reserveIdx > 0 && webSearchCallIdx > reserveIdx,
    "Paid Tavily/Brave web search on /api/voice/chat MUST run strictly AFTER reserveCreditsAtomically"
  );
  assert.ok(
    creationAgentSrc.includes("billingModelConfig = attempt.billingConfig;") &&
      creationAgentSrc.includes("modelLabel: billingModelLabel"),
    "CreationAgent must bill using the actual fallback model executed"
  );

  // 3. D1 billing alignment (per-app overrides, daily grant lock, aux tokens, admin credits sync, ingest refund)
  assert.ok(
    serverSrc.includes("AND COALESCE(last_daily_grant_date, '') != ?"),
    "Daily free credit grant must be guarded atomically with WHERE last_daily_grant_date != today"
  );
  assert.ok(
    serverSrc.includes("SELECT custom_billing_mode, custom_tokens_per_credit, custom_min_credits, custom_fixed_credits"),
    "workshop-backend must honor ai_app_model_assignments per-app pricing overrides"
  );
  assert.ok(
    serverSrc.includes("refundCreditReservation(db, ingestReservation"),
    "Session document ingest catch block must refund held credits on unexpected error"
  );
  assert.ok(
    serverSrc.includes("remaining_credits = ?") &&
      serverSrc.includes("purchased_remaining = ?") &&
      serverSrc.includes("gift_remaining = ?"),
    "Admin credit adjustment in workshop-backend must synchronize remaining_credits, purchased_remaining and gift_remaining"
  );
  assert.ok(
    expertsSrc.includes("const MAX_VISION_OCR_CACHE = 64;") &&
      expertsSrc.includes("const safeUid = String(ownerUserId || \"\").trim();"),
    "Vision OCR memory cache must be bounded and strictly isolated by ownerUserId"
  );
  assert.ok(
    orchSrc.includes("extraPromptTokens") && orchSrc.includes("input.userId"),
    "Orchestrator must pass userId to vision cache and accumulate expert/rejected-attempt tokens"
  );

  // 4. Real AI exam grading & certificates routes wired in workshop-backend
  assert.ok(
    serverSrc.includes('url.pathname === "/api/ai/grade-exam"') &&
      serverSrc.includes('url.pathname === "/api/ai/certificates"') &&
      examGraderSrc.includes("reserveCreditsAtomically") &&
      examGraderSrc.includes("exam_certificates"),
    "/api/ai/grade-exam and /api/ai/certificates must be wired with D1 billing & official certificates"
  );

  // 5. Frontend SVG download sanitization & dead /api/ai/transcribe fallback removed
  assert.ok(
    assistantChatSrc.includes("const safeSvg = sanitizeSvg(svgContent);") &&
      assistantChatSrc.includes("new Blob([safeSvg]"),
    "AssistantChat SVG download must sanitize SVG before creating downloadable Blob"
  );
  assert.ok(
    !liveVoiceSrc.includes("${workerUrl}/api/ai/transcribe"),
    "liveVoiceEngine must not fall back to nonexistent /api/ai/transcribe 404 route"
  );

  console.log("PASS: All LOT 2 IDOR, Cold-Start DO, D1 Billing Alignment, Exam Grader & SVG Security tests passed!");
}

runTests();
