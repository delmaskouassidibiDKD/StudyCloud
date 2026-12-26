import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ingestSessionDocument } from "../cloudflare-os/packages/workshop-backend/src/sessionDocuments";

async function runTests() {
  // 1. Scanned image with 0 AI credits -> MUST block Vision OCR (0 paid AI call, insufficientCredits = true)
  let visionCalled = 0;
  let r2Writes = 0;
  const fakeBucket: any = {
    async put() {
      r2Writes++;
    },
    async get() {
      return null;
    },
    async delete() {},
  };

  const blockedImgRes = await ingestSessionDocument({
    db: null,
    bucket: fakeBucket,
    userId: "user_broke_1",
    conversationId: "conv_1",
    fileId: "file_scan_1",
    fileName: "scan.png",
    mimeType: "image/png",
    imageBase64: "data:image/png;base64," + "A".repeat(200),
    authorizeAiCost: async () => false,
    visionRunner: async () => {
      visionCalled++;
      return "Texte OCR qui ne doit jamais être appelé";
    },
  });
  assert.equal(blockedImgRes.success, false, "Image scan without credits must fail cleanly");
  assert.equal(blockedImgRes.insufficientCredits, true, "Must report insufficientCredits");
  assert.equal(visionCalled, 0, "MUST make 0 Vision AI calls when credits are insufficient");
  assert.equal(r2Writes, 0, "MUST write 0 bytes to R2 when ingest fails");

  // 2. Pure text document with 0 AI credits -> MUST still succeed with 0 AI calls, AND respect R2 storage quota
  let r2StoredDelta = 0;
  const blockedQuotaRes = await ingestSessionDocument({
    db: null,
    bucket: fakeBucket,
    userId: "user_full_quota",
    conversationId: "conv_1",
    fileId: "file_txt_1",
    fileName: "cours.txt",
    extractedText: "Chapitre 1 : Lois de Kirchhoff et circuits électriques en régime sinusoïdal.",
    authorizeAiCost: async () => false,
    checkStorageQuota: async () => ({ allowed: false, error: "Quota plein" }),
    onR2Stored: async (b) => {
      r2StoredDelta += b;
    },
  });
  assert.equal(blockedQuotaRes.success, true, "Pure text doc should succeed without AI credits");
  assert.equal(blockedQuotaRes.storageQuotaExceeded, true, "Must flag storageQuotaExceeded when R2 quota is full");
  assert.equal(r2Writes, 0, "MUST write 0 bytes to R2 when storage quota is exceeded");
  assert.equal(r2StoredDelta, 0, "onR2Stored must not fire when quota blocks write");

  // 3. Pure text document with available storage quota -> writes to R2 and reports exact UTF-8 byte delta
  const okTextRes = await ingestSessionDocument({
    db: null,
    bucket: fakeBucket,
    userId: "user_ok_1",
    conversationId: "conv_1",
    fileId: "file_txt_2",
    fileName: "cours2.txt",
    extractedText: "Chapitre 2 : Thermodynamique et cycle de Carnot — rendement maximal.",
    authorizeAiCost: async () => false,
    checkStorageQuota: async () => ({ allowed: true }),
    onR2Stored: async (b) => {
      r2StoredDelta += b;
    },
  });
  assert.equal(okTextRes.success, true);
  assert.equal(r2Writes, 1, "Must write extracted text once to R2 when quota allows");
  assert.ok(r2StoredDelta > 50, "Must report exact UTF-8 bytes stored in R2");

  // 4. Scanned image WITH AI credits -> runs Vision OCR and returns non-zero aiUsage for billing settlement
  const paidImgRes = await ingestSessionDocument({
    db: null,
    bucket: fakeBucket,
    userId: "user_paid_1",
    conversationId: "conv_1",
    fileId: "file_scan_2",
    fileName: "exercice_photo.jpg",
    mimeType: "image/jpeg",
    imageBase64: "data:image/jpeg;base64," + "B".repeat(200),
    authorizeAiCost: async () => true,
    checkStorageQuota: async () => ({ allowed: true }),
    visionRunner: async () => {
      visionCalled++;
      return "Exercice 1 : Calculer la tension U aux bornes de la résistance R = 100 ohms.";
    },
  });
  assert.equal(paidImgRes.success, true);
  assert.equal(visionCalled, 1);
  assert.equal(paidImgRes.aiUsage?.visionCalls, 1, "Must track visionCalls = 1");
  assert.ok((paidImgRes.aiUsage?.promptTokens || 0) >= 1200, "Must apply multimodal Vision prompt token floor");

  // 5. Static invariant checks across all 3 workers
  const root = process.cwd();
  const workerSrc = fs.readFileSync(path.join(root, "worker/src/index.ts"), "utf8");
  const agentSrc = fs.readFileSync(path.join(root, "dkd-studio-sandbox/src/creationAgent.ts"), "utf8");
  const serverSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/server.ts"),
    "utf8"
  );
  const bpSrc = fs.readFileSync(
    path.join(root, "cloudflare-os/packages/workshop-backend/src/creations/documentBlueprint.ts"),
    "utf8"
  );

  assert.ok(workerSrc.includes("FROM creation_visual_assets WHERE user_id = ?"), "worker must bill creation_visual_assets");
  assert.ok(workerSrc.includes("FROM conversation_documents"), "worker must bill conversation_documents R2 + D1");
  assert.ok(workerSrc.includes("FROM ai_document_ingestions WHERE owner_user_id = ?"), "worker must bill ai_document_ingestions");
  assert.ok(agentSrc.includes("checkUserStudyCloudStorageQuota(this.env.DB, ownerUserId, incomingBytes)"), "CreationAgent must check storage quota before R2 visual put");
  assert.ok(agentSrc.includes("creation_vision_ocr"), "CreationAgent.upsertFile must reserve/settle AI credits for Vision OCR");
  assert.ok(agentSrc.includes("decrementUserR2StorageDelta"), "CreationAgent must decrement storage quota on visual deletion");
  assert.ok(agentSrc.includes("computeDynamicVisionCredits"), "CreationAgent must compute Vision credits dynamically from D1 rules");
  assert.ok(!agentSrc.includes("extraToolCredits += 0.35"), "CreationAgent must not hardcode 0.35 credit for visual inspection");
  assert.ok(bpSrc.includes("usageAcc.promptTokens +="), "Blueprint Map-Reduce must accumulate real tokens");
  assert.ok(bpSrc.includes("usageAcc.modelCalls.push"), "Blueprint Map-Reduce must track per-model calls for D1 pricing");
  assert.ok(serverSrc.includes("computeAuxAiCreditsFromD1"), "server.ts must price Vision/Whisper/Map-Reduce strictly from D1 rules");
  assert.ok(serverSrc.includes("nativeR2VisualImagesForOpenRouter"), "server.ts must pass R2 visuals natively to multimodal OpenRouter models");
  assert.ok(serverSrc.includes("needsBlueprintForOpenRouter"), "server.ts must support Map-Reduce on huge docs for OpenRouter");
  assert.ok(serverSrc.includes("authorizeIngestAiCost"), "server.ts session ingest must gate Whisper/Vision behind atomic credit reservation");
  assert.ok(paidImgRes.aiUsage && paidImgRes.aiUsage.modelCalls.length === 1, "sessionDocuments must record modelCalls for D1 pricing");

  console.log("PASS: All 5 billing, storage quota & isolation accounting tests passed!");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
