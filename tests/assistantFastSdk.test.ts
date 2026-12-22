import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CREATION_SDK_URL,
  FAST_TEXT_MODEL_ID,
  FAST_VISION_MODEL_ID,
  resolveCreationSdkUrl,
  runWorkersAiBounded,
  transcribeAudioFast,
  invokeFastMultimodalPipeline,
  shouldTriggerActionRecovery,
  recoverStructuredActionsFast,
} from '../worker/src/creationSdkBridge.ts';
import {
  MAX_AI_ATTACHMENTS,
  MAX_AI_FILE_CHARS,
  MAX_AI_VISUAL_FRAMES,
  validateAiAttachmentNameStrict,
} from '../worker/src/maintProSecurity.ts';

test('validateAiAttachmentNameStrict autorise images, documents (dont PPTX), audio et vidéo web, et bloque les fichiers dangereux', () => {
  assert.equal(MAX_AI_ATTACHMENTS, 4);
  assert.ok(MAX_AI_FILE_CHARS >= 24_000);
  assert.ok(MAX_AI_VISUAL_FRAMES >= 6);

  // Formats légitimes
  assert.equal(validateAiAttachmentNameStrict('tableau_travaux.jpg', 'image').ok, true);
  assert.equal(validateAiAttachmentNameStrict('plan_usine.webp', 'image').ok, true);
  assert.equal(validateAiAttachmentNameStrict('rapport_maintenance.pdf', 'file').ok, true);
  assert.equal(validateAiAttachmentNameStrict('presentation_atelier.pptx', 'file').ok, true);
  assert.equal(validateAiAttachmentNameStrict('inventaire.xlsx', 'file').ok, true);
  assert.equal(validateAiAttachmentNameStrict('note_vocale.mp3', 'audio').ok, true);
  assert.equal(validateAiAttachmentNameStrict('vocal_atelier.m4a', 'audio').ok, true);
  assert.equal(validateAiAttachmentNameStrict('inspection_machine.mp4', 'video').ok, true);
  assert.equal(validateAiAttachmentNameStrict('capture_panne.webm', 'video').ok, true);

  // Formats dangereux strictement bloqués
  for (const [badName, kind] of [
    ['virus.exe', 'file'],
    ['payload.pdf.exe', 'file'],
    ['xss.svg', 'image'],
    ['page.html', 'file'],
    ['macro.xlsm', 'file'],
    ['script.js', 'file'],
    ['video_bad.mkv', 'video'],
  ] as const) {
    const res = validateAiAttachmentNameStrict(badName, kind);
    assert.equal(res.ok, false, `${badName} doit être bloqué`);
  }
});

test('resolveCreationSdkUrl applique l URL HTTPS du SDK Menu de Création et rejette les protocoles non sécurisés', () => {
  assert.equal(resolveCreationSdkUrl({}), DEFAULT_CREATION_SDK_URL);
  assert.equal(
    resolveCreationSdkUrl({ AI_WORKER_URL: 'https://custom-sdk.example.com///' }),
    'https://custom-sdk.example.com'
  );
  assert.equal(
    resolveCreationSdkUrl({ AI_WORKER_URL: 'http://evil-non-https.example.com' }),
    DEFAULT_CREATION_SDK_URL
  );
  assert.equal(
    resolveCreationSdkUrl({ AI_WORKER_URL: 'javascript:alert(1)' }),
    DEFAULT_CREATION_SDK_URL
  );
});

test('runWorkersAiBounded coupe strictement un modèle bloqué via timeout sans figer la requête', async () => {
  const stalledAi = {
    run: () => new Promise(() => {}), // Ne répond jamais (simule un blocage Gemma-4)
  };
  const started = Date.now();
  const res = await runWorkersAiBounded(stalledAi, '@cf/google/gemma-4-26b-a4b-it', { messages: [] }, 60);
  const elapsed = Date.now() - started;

  assert.equal(res.ok, false);
  assert.match(res.error || '', /Timeout Workers AI/i);
  assert.ok(elapsed < 500, `Le timeout doit interrompre vite (reçu ${elapsed}ms)`);
});

test('invokeFastMultimodalPipeline privilégie le SDK Menu de Création et bascule instantanément sur Llama 4 Scout Vision en cas de refus vision', async () => {
  const originalFetch = globalThis.fetch;
  const calledModels: string[] = [];

  try {
    // 1. Cas nominal : le SDK Menu de Création répond directement avec l'analyse vision
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          response: 'Tableau analysé avec 6 lignes prêtes à enregistrer.',
          model: 'Agent Delmas SDK Multimodal',
          usage: { prompt_tokens: 180, completion_tokens: 45 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const okSdk = await invokeFastMultimodalPipeline({
      rawEnv: { AI: { run: async () => ({ response: 'should-not-run' }) } },
      userId: 'u1',
      conversationId: 'c1',
      assistantApp: 'maintpro',
      systemPrompt: 'Sys',
      userPrompt: 'Analyse cette photo de tableau',
      history: [],
      llmMessages: [{ role: 'user', content: 'Analyse cette photo de tableau' }],
      visualImages: [{ base64: 'data:image/jpeg;base64,/9j/4AAQ', mimeType: 'image/jpeg', name: 'tableau.jpg' }],
      hasExternalConfiguredModel: false,
    });
    assert.equal(okSdk.ok, true);
    assert.equal(okSdk.provider, 'creation-sdk');
    assert.match(okSdk.text, /Tableau analysé/i);

    // 2. Cas refus vision du SDK -> bascule automatique sur Llama 4 Scout Vision rapide
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          response: "Désolé, je ne peux pas voir l'image envoyée.",
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const fallbackVision = await invokeFastMultimodalPipeline({
      rawEnv: {
        AI: {
          run: async (modelId: string) => {
            calledModels.push(modelId);
            return {
              response: 'Vision rapide : Planeuse — Vérin HS — Remplacer vérin et flexible.',
              usage: { prompt_tokens: 210, completion_tokens: 30 },
            };
          },
        },
      },
      userId: 'u1',
      conversationId: 'c1',
      assistantApp: 'maintpro',
      systemPrompt: 'Sys',
      userPrompt: 'Remplis le tableau avec cette photo',
      history: [],
      llmMessages: [{ role: 'user', content: 'Remplis le tableau' }],
      visualImages: [{ base64: 'data:image/jpeg;base64,/9j/4AAQ', mimeType: 'image/jpeg', name: 'tableau.jpg' }],
      hasExternalConfiguredModel: false,
    });
    assert.equal(fallbackVision.ok, true);
    assert.equal(fallbackVision.modelId, FAST_VISION_MODEL_ID);
    assert.equal(calledModels[0], FAST_VISION_MODEL_ID);

    // 3. Cas texte pur quand SDK renvoie 503 -> repli immédiat sur Llama 3.3 70B FP8 Fast
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
    calledModels.length = 0;

    const fallbackText = await invokeFastMultimodalPipeline({
      rawEnv: {
        AI: {
          run: async (modelId: string) => {
            calledModels.push(modelId);
            return { response: 'Résumé rapide généré.' };
          },
        },
      },
      userId: 'u2',
      conversationId: 'c2',
      assistantApp: 'axio',
      systemPrompt: 'Sys',
      userPrompt: 'Donne le bilan des ventes',
      history: [],
      llmMessages: [{ role: 'user', content: 'Donne le bilan des ventes' }],
      hasExternalConfiguredModel: false,
    });
    assert.equal(fallbackText.ok, true);
    assert.equal(fallbackText.modelId, FAST_TEXT_MODEL_ID);
    assert.equal(calledModels[0], FAST_TEXT_MODEL_ID);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('shouldTriggerActionRecovery & recoverStructuredActionsFast génèrent un bloc ```actions``` exploitable quand la vision répond seulement en Markdown', async () => {
  const markdownTable = [
    'Voici les lignes lues sur le tableau blanc :',
    '| Date | Zone/Machine | Problème | Action | Équipe |',
    '|---|---|---|---|---|',
    '| 14-10 | Planeuse | Vérin HS | Remplacer vérin | C. Paul |',
  ].join('\n');

  assert.equal(
    shouldTriggerActionRecovery({
      userPrompt: 'Enregistre ce tableau dans mes tableaux de tâches',
      assistantAnswer: markdownTable,
      hasAttachments: true,
      existingActionsCount: 0,
    }),
    true
  );

  // Ne pas déclencher si des actions sont déjà présentes
  assert.equal(
    shouldTriggerActionRecovery({
      userPrompt: 'Enregistre ce tableau',
      assistantAnswer: markdownTable,
      hasAttachments: true,
      existingActionsCount: 1,
    }),
    false
  );

  const recovered = await recoverStructuredActionsFast({
    rawEnv: {
      AI: {
        run: async (modelId: string) => {
          assert.equal(modelId, FAST_TEXT_MODEL_ID);
          return {
            response: '```actions\n[{"type":"create_task_board","title":"Point Travaux","rows":[["14-10","Planeuse","Vérin HS"]]}]\n```',
          };
        },
      },
    },
    userId: 'u1',
    conversationId: 'c1',
    assistantApp: 'maintpro',
    userPrompt: 'Enregistre ce tableau dans MaintPro',
    assistantAnswer: markdownTable,
    allowedActionsSchema: '- create_task_board',
    compactEntitiesHint: 'Aucun tableau',
  });

  assert.match(recovered, /```actions/);
  assert.match(recovered, /create_task_board/);
});

test('transcribeAudioFast transcrit avec Whisper Large v3 Turbo et bascule sur Whisper standard si besoin', async () => {
  const fakeAudioDataUrl = 'data:audio/mpeg;base64,SUQzBAAAAAA=';

  const okTurbo = await transcribeAudioFast(
    {
      AI: {
        run: async (modelId: string) => {
          if (modelId === '@cf/openai/whisper-large-v3-turbo') {
            return { text: 'Remplacer le tendeur sur BAC Alu 2 avant le 18 décembre.' };
          }
          return { text: '' };
        },
      },
    },
    fakeAudioDataUrl,
    'fr'
  );
  assert.equal(okTurbo.ok, true);
  assert.match(okTurbo.text, /tendeur sur BAC Alu 2/i);

  const okFallback = await transcribeAudioFast(
    {
      AI: {
        run: async (modelId: string) => {
          if (modelId === '@cf/openai/whisper-large-v3-turbo') {
            throw new Error('turbo busy');
          }
          if (modelId === '@cf/openai/whisper') {
            return { text: 'Défaut éclairage atelier ADM.' };
          }
          return { text: '' };
        },
      },
    },
    fakeAudioDataUrl,
    'fr'
  );
  assert.equal(okFallback.ok, true);
  assert.match(okFallback.text, /éclairage atelier ADM/i);
});

test('Proposition A: routeAgentDelmasModel priorise Llama 4 Scout 17B Vision avant Gemma 4 26B sur les images', async () => {
  const { routeAgentDelmasModel, DEFAULT_DELMAS_ROLE_CONFIG, OPTION_B_MODELS } = await import(
    '../cloudflare-os/packages/workshop-backend/src/ai-team/delmasRouter.ts'
  );
  const decision = routeAgentDelmasModel({
    roleConfig: DEFAULT_DELMAS_ROLE_CONFIG,
    userPrompt: 'Analyse cette image',
    hasImageOrVisual: true,
    isAgentCreationTask: false,
  });
  assert.equal(decision.primaryModel, OPTION_B_MODELS.FALLBACK_MULTIMODAL);
  assert.equal(decision.fallbackChain[0], OPTION_B_MODELS.FALLBACK_MULTIMODAL);
  assert.equal(decision.fallbackChain[1], OPTION_B_MODELS.TUTOR_VISION);
});

