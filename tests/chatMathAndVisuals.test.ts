import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  evaluateMathExpression,
  sampleMathFunction,
} from "../dkd-studio-sandbox/src/safeMathEngine";
import { sanitizeAndWrapInteractiveWidget } from "../src/components/ChatVisualBlocks";

function runTests() {
  // 1. Exact numeric & scientific calculations (French decimals, implicit multiplication, Ohm's law, Pythagoras)
  const r1 = evaluateMathExpression("(12 / 2200) * 1000");
  assert.equal(r1.ok, true);
  assert.ok(Math.abs((r1.value || 0) - 5.45454545) < 1e-5);

  const r2 = evaluateMathExpression("sqrt(3^2 + 4^2)");
  assert.equal(r2.ok, true);
  assert.equal(r2.formatted, "5");

  const r3 = evaluateMathExpression("U / R", { U: 24, R: 120 });
  assert.equal(r3.ok, true);
  assert.equal(r3.formatted, "0.2");

  const r4 = evaluateMathExpression("2,5 * 4 + 3(2 + 1)");
  assert.equal(r4.ok, true);
  assert.equal(r4.formatted, "19");

  const r5 = evaluateMathExpression("5!");
  assert.equal(r5.ok, true);
  assert.equal(r5.formatted, "120");

  const r6 = evaluateMathExpression("1 / 0");
  assert.equal(r6.ok, false, "Division by zero must fail cleanly");

  // 2. Curve sampling for ```chart blocks
  const curve = sampleMathFunction({
    expression: "2x^2 - 3x + 1",
    variable: "x",
    xMin: -2,
    xMax: 3,
    points: 11,
  });
  assert.equal(curve.ok, true);
  assert.equal(curve.points.length, 11);
  assert.deepEqual(curve.points[0], { x: -2, y: 15 });
  assert.deepEqual(curve.points[curve.points.length - 1], { x: 3, y: 10 });

  // Asymptote handling: 1/x on [-2, 2] with 5 points hits x=0 and skips it safely
  const asymp = sampleMathFunction({ expression: "1/x", xMin: -2, xMax: 2, points: 5 });
  assert.equal(asymp.ok, true);
  assert.equal(asymp.points.length, 4, "Must safely skip x=0 asymptote");

  // 3. Interactive widget sandboxing & CSP hardening
  const maliciousWidget = `
    <!-- title: Circuit RL animé -->
    <script src="https://evil.example/steal.js"></script>
    <link rel="stylesheet" href="https://evil.example/a.css">
    <iframe src="https://evil.example"></iframe>
    <svg viewBox="0 0 200 100"><circle cx="50" cy="50" r="20" fill="#f97316"/></svg>
    <script>const stolen = document.cookie; const p = parent.localStorage;</script>
  `;
  const wrapped = sanitizeAndWrapInteractiveWidget(maliciousWidget, "test_w1");
  assert.equal(wrapped.title, "Circuit RL animé");
  assert.ok(wrapped.srcDoc.includes("default-src 'none'"), "Must enforce strict CSP");
  assert.ok(!wrapped.srcDoc.includes("evil.example"), "Must strip external scripts, links and nested iframes");
  assert.ok(!wrapped.srcDoc.includes("document.cookie"), "Must neutralize cookie references");
  assert.ok(!wrapped.srcDoc.includes("parent.localStorage"), "Must neutralize parent storage references");
  assert.ok(wrapped.srcDoc.includes("<circle cx=\"50\""), "Must preserve safe inline SVG graphics");

  // 4. Wiring & extraction order invariants
  const root = process.cwd();
  const agentSrc = fs.readFileSync(path.join(root, "dkd-studio-sandbox/src/creationAgent.ts"), "utf8");
  const sandboxIdxSrc = fs.readFileSync(path.join(root, "dkd-studio-sandbox/src/index.ts"), "utf8");
  const chatSrc = fs.readFileSync(path.join(root, "src/components/AssistantChat.tsx"), "utf8");
  const previewSrc = fs.readFileSync(path.join(root, "src/components/ChatPagePreviewCard.tsx"), "utf8");

  assert.ok(agentSrc.includes("evaluate_calculation: tool("), "CreationAgent must expose evaluate_calculation tool");
  assert.ok(agentSrc.includes("evaluate_calculation: coreTools.evaluate_calculation"), "evaluate_calculation must be available in chat toolsets");
  assert.ok(agentSrc.includes("async resolveVisualR2Key("), "CreationAgent must expose owner-scoped resolveVisualR2Key");
  assert.ok(sandboxIdxSrc.includes('subPath === "/visuals/image"'), "Sandbox worker must expose authenticated /visuals/image route");
  assert.ok(sandboxIdxSrc.includes("!String(resolved.r2Key).startsWith(safeOwnerPrefix)"), "Sandbox /visuals/image must double-check owner R2 prefix");
  assert.ok(previewSrc.includes("paintPdfHighlightOnCanvas"), "ChatPagePreviewCard must support automatic PDF text highlighting");
  assert.ok(previewSrc.includes("handleDownloadAnnotatedPng"), "ChatPagePreviewCard must support interactive drawing & PNG export");
  const idxRich = chatSrc.indexOf("extractRichVisualBlocks(textWithoutQuestions)");
  const idxSvg = chatSrc.indexOf("extractSvgBlocks(textWithoutRich)");
  const idxClean = chatSrc.indexOf("cleaned = cleanChatText(cleaned)");
  assert.ok(idxRich > 0 && idxSvg > idxRich && idxClean > idxSvg, "Rich visual blocks (including page-preview) MUST be extracted BEFORE SVG blocks and BEFORE cleanChatText");
  assert.ok(chatSrc.includes("__STUDYCLOUD_PAGE_PREVIEW_BLOCK_"), "AssistantChat must render page-preview blocks");

  // 5. Deterministic Page 62 extraction + cleanChatText rich-block protection + server auto page-preview injection
  const serverSrc = fs.readFileSync(path.join(root, "cloudflare-os/packages/workshop-backend/src/server.ts"), "utf8");
  const extractorSrc = fs.readFileSync(path.join(root, "src/services/documentTextExtractor.ts"), "utf8");

  assert.ok(extractorSrc.includes("export async function extractSinglePdfPageOnDemand("), "documentTextExtractor must export extractSinglePdfPageOnDemand");
  assert.ok(chatSrc.includes("extractSinglePdfPageOnDemand("), "AssistantChat must extract requested PDF pages live on demand");
  assert.ok(chatSrc.includes("___SC_RICH_KEEP_"), "cleanChatText MUST protect page-preview/chart/interactive/svg blocks before stripping stray JSON");
  assert.ok(chatSrc.includes("seenPagePreviewKeys"), "extractRichVisualBlocks MUST deduplicate identical page-preview blocks");
  assert.ok(previewSrc.includes("baseUrl: getWorkerApiUrl()"), "ChatPagePreviewCard must pass options object (not positional args) to resolveCleanDocumentBlob");
  assert.ok(agentSrc.includes("emittedAutoPagePreview"), "CreationAgent must deterministically emit page-preview block before LLM text");
  assert.ok(agentSrc.includes("body.focusedPageContext"), "CreationAgent must consume focusedPageContext live page text");
  assert.ok(serverSrc.includes("body.focusedPageContext"), "workshop-backend must consume focusedPageContext live page text");
  assert.ok(serverSrc.includes("\\`\\`\\`page-preview\\n${JSON.stringify(previewPayload)}"), "workshop-backend must deterministically prepend page-preview block");

  console.log("PASS: All 6 math engine, interactive sandbox security, cleanChatText protection, and deterministic page-preview tests passed!");
}

runTests();
