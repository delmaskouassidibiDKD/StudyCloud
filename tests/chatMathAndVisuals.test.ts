import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  evaluateMathExpression,
  sampleMathFunction,
} from "../dkd-studio-sandbox/src/safeMathEngine";
import katex from "katex";
import dagre from "@dagrejs/dagre";
import { Transformer, builtInPlugins } from "markmap-lib";
import { sanitizeAndWrapInteractiveWidget } from "../src/components/ChatVisualBlocks";
import { sanitizeMermaidSource, scrubMermaidSvg } from "../src/components/ChatMermaidCard";
import {
  previewFsrsCardIntervals,
  rateFsrsCardInStore,
  getFsrsDeckStats,
  formatFsrsIntervalFr,
} from "../src/utils/fsrsStudyEngine";
import {
  repairCommonLatexTypos,
  sanitizeLatexInput,
  latexToReadableUnicode,
} from "../src/utils/latexRepair";
import {
  extractUserScopeFocus,
  parseDocumentIntoSections,
} from "../cloudflare-os/packages/workshop-backend/src/creations/documentSectionEngine";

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

  // 6. Electrotechnics / Vector / Unit KaTeX repair (exact broken strings from user screenshots!)
  const brokenPhoto1 =
    "Un neutre est coupé dans un système triphasé ($\\dfrac{230}{textV}$). On mesure une tension de déplacement du neutre \\vecV_N = 60 \\angle -20^\\circ \\ V . Les tensions de phase sont \\vecV_R = 230 \\angle 0^\\circ , \\vecV_S = 230 \\angle -120^\\circ et \\vecV_T = 230 \\angle 120^\\circ . Calculez les tensions réelles $vecV'_R$, $vecV'_S$, $vecV'_T$ et analysez les risques.";
  const sanitizedPhoto1 = sanitizeLatexInput(brokenPhoto1, false);
  assert.ok(!sanitizedPhoto1.includes("\\vecV_"), "Must repair \\vecV_N into \\vec{V}_N");
  assert.ok(!sanitizedPhoto1.includes("textV"), "Must repair \\dfrac{230}{textV} into 230\\text{ V}");
  assert.ok(!sanitizedPhoto1.includes("$vecV'"), "Must repair $vecV'_R$ into $\\vec{V}'_R$");
  assert.ok(sanitizedPhoto1.includes("\\vec{V}_N = 60 \\angle -20^\\circ \\text{ V}"), "Must wrap full phasor equation cleanly");
  assert.ok(sanitizedPhoto1.includes("\\vec{V}'_R"), "Must restore vector arrow on V'_R");

  // Validate every $...$ block in sanitizedPhoto1 renders with ZERO katex-error!
  const mathBlocks1 = [...sanitizedPhoto1.matchAll(/\$([^$]+)\$/g)].map((m) => m[1]);
  assert.ok(mathBlocks1.length >= 7, `Expected >=7 math blocks in Photo 1, got ${mathBlocks1.length}: ${sanitizedPhoto1}`);
  for (const expr of mathBlocks1) {
    const rendered = katex.renderToString(expr, { displayMode: false, throwOnError: false, strict: false });
    assert.ok(!rendered.includes("katex-error"), `KaTeX error on expression: ${expr}`);
  }

  const brokenPhoto2 =
    "Calculez le module du courant circulant dans le neutre $vecI_N$ si les courants de phase sont : \\vecI_1 = 10 \\angle 0^\\circ \\ A\n\\vecI_2 = 10 \\angle -120^\\circ \\ A\n\\vecI_3 = 5 \\angle 120^\\circ \\ A";
  const sanitizedPhoto2 = sanitizeLatexInput(brokenPhoto2, false);
  assert.ok(!sanitizedPhoto2.includes("\\vecI_"), "Must repair \\vecI_1 into \\vec{I}_1");
  assert.ok(sanitizedPhoto2.includes("$\\vec{I}_N$"), "Must repair $vecI_N$ into $\\vec{I}_N$");
  const mathBlocks2 = [...sanitizedPhoto2.matchAll(/\$\$?([^$]+)\$\$?/g)].map((m) => m[1]);
  assert.ok(mathBlocks2.length >= 4, `Expected >=4 math blocks in Photo 2, got ${mathBlocks2.length}: ${sanitizedPhoto2}`);
  for (const expr of mathBlocks2) {
    const rendered = katex.renderToString(expr, { displayMode: false, throwOnError: false, strict: false });
    assert.ok(!rendered.includes("katex-error"), `KaTeX error on expression: ${expr}`);
  }

  // JSON-corrupted \t (\text{V}) and 230/\text{V} repair + Unicode fallback
  const jsonTabCorrupted = "Système (230/\text{V}) et (230/textV)".replace("\t", "\t");
  const repairedTab = repairCommonLatexTypos(jsonTabCorrupted, false);
  assert.ok(!repairedTab.includes("textV") && repairedTab.includes("230\\text{ V}"), `Tab/unit repair failed: ${repairedTab}`);
  assert.ok(latexToReadableUnicode("\\vec{V}_N = 60 \\angle -20^\\circ \\text{ V}").includes("∠"), "Unicode fallback must render angle symbol cleanly");

  // 7. Written exercise exam layout + agent dispatch invariants
  const exViewSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/ExercicesEcrits.tsx"), "utf8");
  assert.ok(exViewSrc.includes("I. Énoncé, Mise en situation"), "ExercicesEcrits must render official Part I statement box");
  assert.ok(exViewSrc.includes("II. Travail demandé"), "ExercicesEcrits must render official Part II structured questions");
  assert.ok(exViewSrc.includes("Rédaction — Question"), "ExercicesEcrits must render framed exam answer zone");
  assert.ok(chatSrc.includes("lastAiProposedCreation && userConfirmsProposal"), "AssistantChat must dispatch real specialized Creation Agents on conversational confirmation");
  assert.ok(agentSrc.includes(".min(5)"), "CreationAgent create_exercises fallback must enforce >=5 questions with context");

  // 8. Concept map underscore preservation, prose-in-math separation, % comment escape & HTML KaTeX export
  const proseInsideMath = sanitizeLatexInput("$V_3(t) = \\hat{V}\\sin(\\omega t + 120^\\circ) (valable seulement avec neutre connecté)$", false);
  assert.ok(proseInsideMath.includes("\\text{ (valable seulement avec neutre connecté)}"), `Prose parenthetical inside $...$ must be wrapped in \\text{...}: ${proseInsideMath}`);
  const pctBug = sanitizeLatexInput("Le module $|I_N|$ reste identique si $\\cos\\varphi_% = \\cos\\varphi_' = \\cos\\varphi$.", false);
  assert.ok(!pctBug.includes("\\varphi_%"), `Must repair KaTeX % comment trap: ${pctBug}`);
  for (const m of [...pctBug.matchAll(/\$([^$]+)\$/g)]) {
    const h = katex.renderToString(m[1], { displayMode: false, throwOnError: false, strict: false });
    assert.ok(!h.includes("katex-error"), `KaTeX error on % expression: ${m[1]}`);
  }
  const conceptSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/CarteMentaleConceptuelle.tsx"), "utf8");
  assert.ok(!conceptSrc.includes(".replace(/[*_#`]/g, '')"), "CarteMentaleConceptuelle MUST NOT strip underscores '_' from math subscripts!");
  const downloaderSrc = fs.readFileSync(path.join(root, "src/utils/creationDownloader.ts"), "utf8");
  assert.ok(downloaderSrc.includes("katex.renderToString(") && downloaderSrc.includes("renderMathTextToHtml"), "creationDownloader MUST render KaTeX formulas in exported HTML files");

  // 9. Mobile Profile menu 2-column grid + bottom scroll clearance
  const settingsSrc = fs.readFileSync(path.join(root, "src/components/SettingsView.tsx"), "utf8");
  const userSettingsSrc = fs.readFileSync(path.join(root, "src/components/UserSettingsView.tsx"), "utf8");
  assert.ok(settingsSrc.includes("grid grid-cols-2 gap-2.5"), "SettingsView must show 2 buttons per row on mobile");
  assert.ok(settingsSrc.includes("h-[calc(7rem+env(safe-area-inset-bottom,0px))] shrink-0 md:hidden"), "SettingsView must include explicit mobile bottom scroll spacer");
  assert.ok(userSettingsSrc.includes("fixed inset-0 md:left-64 z-50"), "UserSettingsView must use fixed full-viewport overlay on mobile so bottom buttons scroll cleanly");

  // 10. Original interactive MindMap & ConceptMap restored + powered by react-markdown/rehype-katex AST
  const mathTextSrc = fs.readFileSync(path.join(root, "src/components/MathText.tsx"), "utf8");
  const mindMapSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/CarteMentale.tsx"), "utf8");
  assert.ok(
    mathTextSrc.includes("react-markdown") && mathTextSrc.includes("remark-math") && mathTextSrc.includes("rehype-katex"),
    "MathText must be powered by react-markdown + remark-math + rehype-katex"
  );
  assert.ok(
    mindMapSrc.includes("isDraggingNodeRef") && mindMapSrc.includes("PRESET_COLORS") && mindMapSrc.includes("<MathText"),
    "CarteMentale must preserve original interactive drag-and-drop canvas, color palette & MathText AST rendering"
  );
  assert.ok(
    conceptSrc.includes("PRESET_PALETTES") && conceptSrc.includes("computeConceptCardHeight") && conceptSrc.includes("<MathText"),
    "CarteMentaleConceptuelle must preserve original interactive visual canvas, palettes & MathText AST rendering"
  );

  // 11. Pack B open-source engines runtime & security tests (Mermaid strict + ts-fsrs Anki engine)
  const repairedMermaid = sanitizeMermaidSource(
    "```mermaid\nflowchart TD\nA[Tension (230V)] --> B{Neutre coupé ?}\nclick A \"javascript:alert(1)\"\n```",
    true
  );
  assert.ok(repairedMermaid.includes('A["Tension (230V)"]'), `Mermaid repair must quote labels with parentheses: ${repairedMermaid}`);
  assert.ok(!repairedMermaid.includes("javascript:"), "Mermaid sanitizer must strip dangerous click javascript: directives");

  const scrubbedSvg = scrubMermaidSvg(
    '<svg><script>alert(1)</script><g onload="evil()"><a xlink:href="javascript:alert(2)"><text>OK</text></a></g></svg>'
  );
  assert.ok(!scrubbedSvg.includes("<script") && !scrubbedSvg.includes("onload=") && !scrubbedSvg.includes("javascript:"), "scrubMermaidSvg must neutralize scripts, event handlers & javascript: URIs");

  // Runtime ts-fsrs scientific spaced repetition check
  const t0 = new Date("2026-06-01T10:00:00Z");
  const initialPreview = previewFsrsCardIntervals({}, "card_1", t0);
  assert.ok(initialPreview[1] && initialPreview[2] && initialPreview[3] && initialPreview[4], "FSRS must compute all 4 interval previews");
  const againRes = rateFsrsCardInStore({}, "card_1", 1, t0);
  const goodRes = rateFsrsCardInStore({}, "card_2", 3, t0);
  const easyRes = rateFsrsCardInStore({}, "card_3", 4, t0);
  const dueAgain = new Date(againRes.nextCard.due).getTime();
  const dueGood = new Date(goodRes.nextCard.due).getTime();
  const dueEasy = new Date(easyRes.nextCard.due).getTime();
  assert.ok(dueEasy > dueGood && dueGood > dueAgain, `FSRS intervals must be strictly ordered (Easy > Good > Again): again=${againRes.nextIntervalLabel}, good=${goodRes.nextIntervalLabel}, easy=${easyRes.nextIntervalLabel}`);
  const mergedStore = { ...againRes.nextStore, ...goodRes.nextStore, ...easyRes.nextStore };
  const deckStats = getFsrsDeckStats(mergedStore, ["card_1", "card_2", "card_3", "card_4"], t0);
  assert.equal(deckStats.reviewedCount, 3, "FSRS stats must track 3 reviewed cards");
  assert.equal(deckStats.newCount, 1, "FSRS stats must track 1 unseen card");
  assert.ok(deckStats.avgRetentionPercent > 0 && deckStats.avgRetentionPercent <= 100, `FSRS retention must be valid %: ${deckStats.avgRetentionPercent}`);
  assert.equal(formatFsrsIntervalFr(new Date(t0.getTime() + 4 * 86400000), t0), "4 j");

  // Static wiring checks for Pack B across Mermaid + FSRS + Vite chunking + Backend prompts
  const mermaidCardSrc = fs.readFileSync(path.join(root, "src/components/ChatMermaidCard.tsx"), "utf8");
  const flashcardSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/CarteMemoire.tsx"), "utf8");
  const qcmSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/Questionnaire.tsx"), "utf8");
  const vfSrc = fs.readFileSync(path.join(root, "src/components/ai-creations/VraiOuFaux.tsx"), "utf8");
  const viteSrc = fs.readFileSync(path.join(root, "vite.config.ts"), "utf8");
  const promptsSrc = fs.readFileSync(path.join(root, "cloudflare-os/packages/workshop-backend/src/creations/prompts.ts"), "utf8");
  assert.ok(mermaidCardSrc.includes("/vendor/mermaid.min.js") && mermaidCardSrc.includes("securityLevel: 'strict'"), "ChatMermaidCard must lazy-load same-origin /vendor/mermaid.min.js with securityLevel: 'strict'");
  assert.ok(mathTextSrc.includes("LazyChatMermaidCard") && mathTextSrc.includes("___SC_FENCE_KEEP_"), "MathText must lazy-render Mermaid diagrams and protect fenced code blocks");
  assert.ok(chatSrc.includes("LazyChatMermaidCard") && chatSrc.includes("__STUDYCLOUD_STREAMING_MERMAID__"), "AssistantChat must lazy-render Mermaid diagrams and mask streaming Mermaid blocks");
  assert.ok(flashcardSrc.includes("previewFsrsCardIntervals") && flashcardSrc.includes("rateFsrsCardInStore"), "CarteMemoire must use ts-fsrs engine");
  assert.ok(qcmSrc.includes("rateFsrsCardInStore") && vfSrc.includes("rateFsrsCardInStore"), "Questionnaire and VraiOuFaux must record reviews in ts-fsrs");
  assert.ok(viteSrc.includes("mermaid.min.js") && viteSrc.includes("diagrams|mermaid"), "vite.config.ts must stage same-origin vendor/mermaid.min.js and exclude heavy diagram engines from mobile SW precache");
  assert.ok(agentSrc.includes("mermaid") && agentSrc.includes("flowchart TD") && promptsSrc.includes("mermaid") && promptsSrc.includes("flowchart TD"), "Backend AI prompts must guide Mermaid diagrams");

  // 12. Full-document & all-visuals creation coverage regression tests
  const sampleMultiPageDoc = Array.from({ length: 12 }, (_, idx) =>
    `[--- Page ${idx + 1} ---]\nChapitre ${idx + 1} : Systèmes triphasés et neutre non raccordé, impédances, courants, tensions et schémas.`
  ).join("\n\n");
  const sampleSections = parseDocumentIntoSections(sampleMultiPageDoc, "Cours_Electrotechnique.pdf");
  const wrappedFullQcmPrompt =
    'Conçois le support interactif « Questionnaire QCM » (format : "questionnaire") sur le thème « Systèmes triphasés » à partir du document « Cours_Electrotechnique.pdf ».\nLANGUE OBLIGATOIRE : Français.';
  const scopeFullQcm = extractUserScopeFocus(wrappedFullQcmPrompt, sampleSections);
  assert.equal(scopeFullQcm.scoped, false, "Standard StudyCloud creation wrapper MUST NEVER falsely scope/truncate the document!");

  const wrappedScopedPrompt =
    'Conçois le support interactif « Questionnaire QCM » (format : "questionnaire") couvrant intégralement le cours « Triphasé ».\nConsigne spécifique de l\'étudiant : "Fais un QCM uniquement sur les pages 4 à 6".';
  const scopeTargeted = extractUserScopeFocus(wrappedScopedPrompt, sampleSections);
  assert.equal(scopeTargeted.scoped, true, "Explicit student page range must still scope accurately");
  assert.ok(scopeTargeted.matchedSections.length === 3, "Pages 4..6 must match exactly 3 pages");

  assert.ok(
    !serverSrc.includes("isAgentCreationTask &&\n            !isTeacherGradebook &&\n            !isSellerCenter &&\n            userScopeFocus.wantsVisualInspection"),
    "R2 visual inspection for creations must run automatically for ALL creations (QCM, Carte Mentale, Résumé...), never gated on wantsVisualInspection"
  );
  assert.ok(serverSrc.includes("maxTokens: isAgentCreationTask\n                    ? Math.max(6144"), "OpenRouter creation output budget must be >= 6144 tokens");

  // 13. Multi-creation same-family combination guard (maskMatchedVariant)
  assert.ok(chatSrc.includes("maskMatchedVariant"), "AssistantChat must support same-family multi-creation masking without false duplicates");
  const maskMatch = (src: string, rx: RegExp) =>
    src.replace(new RegExp(rx.source, rx.flags.includes("g") ? rx.flags : rx.flags + "g"), (m) => " ".repeat(m.length));
  const cm2Rx = /(?<![\p{L}\p{N}])(?:cartes?\s*conceptuelle?s?|mind\s*-?\s*maps?\s*conceptuelle?s?|cartes?\s*mentale?s?\s*conceptuelle?s?)(?![\p{L}\p{N}])/iu;
  const cmBaseRx = /(?<![\p{L}\p{N}])(?:cartes?\s*mentale?s?|mind\s*-?\s*maps?|mind\s*maps?|arborescences?|sch[eé]mas?\s*heuristiques?)(?![\p{L}\p{N}])/iu;
  const singleCm2 = "crée une carte mentale conceptuelle";
  assert.equal(cm2Rx.test(singleCm2), true);
  assert.equal(cmBaseRx.test(maskMatch(singleCm2, cm2Rx)), false, "Single 'carte mentale conceptuelle' must NOT double-trigger 'carte-mentale'");
  const bothCm = "crée une carte mentale et une carte conceptuelle";
  assert.equal(cm2Rx.test(bothCm), true);
  assert.equal(cmBaseRx.test(maskMatch(bothCm, cm2Rx)), true, "'carte mentale et carte conceptuelle' must trigger BOTH formats");

  const qcmTestRx = /(?<![\p{L}\p{N}])(?:q[u]?estion+aires?\s+teste?s?|q\.?c\.?m\.?s?\s+teste?s?|quizz?\s+teste?s?|teste?s?\s+not[eé]s?|teste?s?\s+chronos?|[eé]preuves?\s+(?:not[eé]es?|qcm|quizz?))(?![\p{L}\p{N}])/iu;
  const qcmBaseRx = /(?<![\p{L}\p{N}])(?:q\.?c\.?m\.?s?|quizz?|quizzes|q[u]?estion+aires?|questions?\s+[àa]\s+choix\s+multiples?|questions?\s+qcm|qcu|s[eé]ries?\s+de\s+questions?|questions?\s+d['’]entra[îi]nements?|questions?\s+de\s+(?:r[eé]visions?|quizz?|test))(?![\p{L}\p{N}])/iu;
  assert.equal(qcmBaseRx.test(maskMatch("crée un qcm test", qcmTestRx)), false, "Single 'qcm test' must NOT double-trigger 'questionnaire'");
  assert.equal(qcmBaseRx.test(maskMatch("crée un qcm et un qcm test", qcmTestRx)), true, "'qcm et qcm test' must trigger BOTH formats");

  // 14. Dynamic header & safe-area layout guard across all 10 circled apps + sibling views (PC, Android & iPhone)
  const dynamicHeaderViews = [
    "src/components/FilesMenuView.tsx",
    "src/components/Page1FilesMenuView.tsx",
    "src/components/HomeFavoritesMenuView.tsx",
    "src/components/ScheduleMenuView.tsx",
    "src/components/NotesMenuView.tsx",
    "src/components/GradesMenuView.tsx",
    "src/components/LevelMenuView.tsx",
    "src/components/CalendarMenuView.tsx",
    "src/components/ClockMenuView.tsx",
    "src/components/CalculatorMenuView.tsx",
    "src/components/StorageMenuView.tsx",
    "src/components/MatiereMenuView.tsx",
    "src/components/PricingView.tsx",
  ];
  const staleHardcodedTopRx = /\b(?:md:)?top-\[(?:6[2468]|70|74)px\]|\b100d?vh-(?:6[2468]|70)px\b/;
  for (const relPath of dynamicHeaderViews) {
    const src = fs.readFileSync(path.join(root, relPath), "utf8");
    assert.ok(!staleHardcodedTopRx.test(src), `${relPath} must NOT contain stale hardcoded header offset (top-[62..74px] / 100dvh-64..70px)`);
    assert.ok(src.includes("var(--sc-header-h)"), `${relPath} must position below global header using var(--sc-header-h)`);
    assert.ok(src.includes("var(--sc-bottom-nav-h)"), `${relPath} must clear mobile bottom bar using var(--sc-bottom-nav-h)`);
  }
  for (const relPath of ["src/components/DkdStoreView.tsx", "src/components/StudySearchView.tsx"]) {
    const src = fs.readFileSync(path.join(root, relPath), "utf8");
    assert.ok(!staleHardcodedTopRx.test(src), `${relPath} must NOT contain stale hardcoded 64px/68px height subtraction`);
    assert.ok(src.includes("var(--sc-header-h)"), `${relPath} must use var(--sc-header-h)`);
  }
  const indexCssSrc = fs.readFileSync(path.join(root, "src/index.css"), "utf8");
  assert.ok(indexCssSrc.includes("--sc-header-h: 76px;"), "src/index.css desktop --sc-header-h default must match >=76px header height");

  // 15. GradesMenuView -> LevelMenuView direct bridge with immediate D1 flush & smart back navigation
  const gradesSrc = fs.readFileSync(path.join(root, "src/components/GradesMenuView.tsx"), "utf8");
  const levelSrc = fs.readFileSync(path.join(root, "src/components/LevelMenuView.tsx"), "utf8");
  const foldersSrc = fs.readFileSync(path.join(root, "src/components/FoldersView.tsx"), "utf8");
  assert.ok(gradesSrc.includes("onOpenLevelStats") && gradesSrc.includes("flushGradesToD1") && gradesSrc.includes("Évolution & Stats"), "GradesMenuView must flush D1 grades and expose direct Évolution & Stats button");
  assert.ok(foldersSrc.includes("onOpenLevelStats") && foldersSrc.includes("setPreviousViewMode('grades-menu')"), "FoldersView must route GradesMenuView directly to LevelMenuView with back history");
  assert.ok(levelSrc.includes("backLabel"), "LevelMenuView must display contextual backLabel when opened from GradesMenuView");

  // 16. OpenRouter models drive the full Creation Studio multi-step agent loop (Zod + quality audit) in workshop-backend
  const orControlSrc = fs.readFileSync(path.join(root, "cloudflare-os/packages/workshop-backend/src/openrouterControl.ts"), "utf8");
  assert.ok(
    serverSrc.includes("const creationOrLoop = await runCreationStudioAgentLoop({") &&
      serverSrc.includes("requester: orRequester"),
    "workshop-backend OpenRouter path must run runCreationStudioAgentLoop with orRequester for creations & tools"
  );
  assert.ok(
    orControlSrc.includes("Math.max(globalCfg.max_output_tokens || 4096, 8192)"),
    "openrouterControl must not silently clip creation maxTokens (6144) down to 4096"
  );

  console.log("PASS: All 16 MindMap/ConceptMap, multi-creation, full-document QCM/visuals, KaTeX, Mermaid, ts-fsrs, layout, grades->stats & OpenRouter agent loop tests passed!");
}

runTests();
