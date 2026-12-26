import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isGenuineInsufficientCreditsError } from '../src/services/aiBackgroundManager';
import {
  hydrateSessionDocumentsFromAgent,
  getPrimarySessionDocument,
  getPrioritySessionFileId,
  setPrioritySessionFileId,
  getSessionDocumentsSnapshot,
  clearSessionDocumentsForConversation,
  markSessionDocumentReadyLocally,
  removeSessionDocumentFromMemory,
} from '../src/services/sessionDocumentService';
import { detectExplicitTargetFile, type TargetableFileEntry } from '../dkd-studio-sandbox/src/fileTargeting';
import { reserveCreditsAtomically } from '../cloudflare-os/packages/workshop-backend/src/billing/atomicCredits';
import { loadSessionDocumentsContext } from '../cloudflare-os/packages/workshop-backend/src/sessionDocuments';

test('1. isGenuineInsufficientCreditsError ne classe JAMAIS EMPTY_SOURCE_DOCUMENT ("Aucun crédit prélevé") ni 422 en crédit insuffisant', () => {
  assert.equal(
    isGenuineInsufficientCreditsError(
      new Error("Le contenu de ce document n'a pas pu être lu. Aucun crédit n'a été prélevé.")
    ),
    false
  );
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 422,
      code: 'EMPTY_SOURCE_DOCUMENT',
      message: "Contenu introuvable. Aucun crédit n'a été prélevé.",
    }),
    false
  );
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 422,
      code: 'CREATION_REJECTED_REFUNDED',
      message: 'Création rejetée — crédits remboursés intégralement.',
    }),
    false
  );
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 403,
      code: 'PURCHASED_CREDITS_REQUIRED',
      message: 'Ce modèle exige des crédits achetés.',
    }),
    false
  );
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 403,
      code: 'MODEL_NOT_ASSIGNED_TO_APP',
      message: 'Modèle non affecté à cette application.',
    }),
    false
  );
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 413,
      code: 'STORAGE_LIMIT_EXCEEDED',
      message: 'Quota stockage atteint.',
    }),
    false
  );

  // Vrais cas d'épuisement de crédits :
  assert.equal(
    isGenuineInsufficientCreditsError({
      status: 402,
      code: 'INSUFFICIENT_CREDITS',
      message: 'Crédits insuffisants',
    }),
    true
  );
  assert.equal(
    isGenuineInsufficientCreditsError(new Error('HTTP 402: Solde de crédits insuffisant pour lancer cette création')),
    true
  );
  assert.equal(
    isGenuineInsufficientCreditsError({ status: 402, message: 'Payment Required' }),
    true
  );
});

test('2. sessionDocumentService persiste le fichier principal (dernier envoyé par défaut) et survit au rechargement', async () => {
  const convId = `conv-test-primary-${Date.now()}`;
  const storageMap = new Map<string, string>();
  const origLocalStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
    setItem: (k: string, v: string) => storageMap.set(k, String(v)),
    removeItem: (k: string) => storageMap.delete(k),
  };

  try {
    const baseTs = Date.now() - 60_000;
    hydrateSessionDocumentsFromAgent(convId, [
      {
        fileId: 'f-1',
        fileName: 'chapitre1.pdf',
        mimeType: 'application/pdf',
        charCount: 1500,
        pageCount: 4,
        keywords: ['droit'],
        addedAt: baseTs,
        lastUsedAt: baseTs,
        isPriority: false,
      },
      {
        fileId: 'f-2',
        fileName: 'exercices.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        charCount: 2200,
        pageCount: 3,
        keywords: ['exercices'],
        addedAt: baseTs + 10_000,
        lastUsedAt: baseTs + 10_000,
        isPriority: false,
      },
      {
        fileId: 'f-3',
        fileName: 'schema_electrique.png',
        mimeType: 'image/png',
        charCount: 850,
        pageCount: 1,
        keywords: ['circuit'],
        addedAt: baseTs + 20_000,
        lastUsedAt: baseTs + 20_000,
        isPriority: false,
      },
    ]);

    // Sans priorité explicite, le DERNIER fichier envoyé (f-3) doit être le fichier principal
    const snap1 = getSessionDocumentsSnapshot(convId);
    assert.equal(snap1.primaryDocument?.fileId, 'f-3');
    assert.equal(getPrimarySessionDocument(convId)?.fileName, 'schema_electrique.png');

    // Si l'utilisateur choisit explicitement f-1 comme principal, la priorité est conservée
    setPrioritySessionFileId(convId, 'f-1');
    assert.equal(getPrioritySessionFileId(convId), 'f-1');
    assert.equal(getPrimarySessionDocument(convId)?.fileId, 'f-1');

    // L'envoi d'un nouveau fichier f-4 le promeut automatiquement comme nouveau fichier principal
    markSessionDocumentReadyLocally({
      conversationId: convId,
      userId: 'test-user',
      item: {
        id: 'f-4',
        name: 'cours_final.pdf',
        type: 'application/pdf',
      },
      extractedText: 'Contenu complet du cours final sur les machines synchrones et alternateurs triphasés.',
    });
    assert.equal(getPrimarySessionDocument(convId)?.fileId, 'f-4');

    // Si f-4 est supprimé, le dernier fichier restant (f-3) reprend automatiquement la priorité
    await removeSessionDocumentFromMemory(convId, 'f-4', 'test-user');
    assert.equal(getPrimarySessionDocument(convId)?.fileId, 'f-3');

    clearSessionDocumentsForConversation(convId);
    assert.equal(getPrimarySessionDocument(convId), null);
  } finally {
    if (origLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = origLocalStorage;
    }
  }
});

test('3. fileTargeting cible correctement par numéro (#2, 3e), dernier fichier, type de fichier (PDF, Word, image) ou nom', () => {
  const files: TargetableFileEntry[] = [
    { fileId: 'f1', fileName: 'Cours_Droit.pdf', isPriority: false, keywords: ['droit', 'constitution'] },
    { fileId: 'f2', fileName: 'TD_Compta.docx', isPriority: false, keywords: ['bilan', 'comptabilite'] },
    { fileId: 'f3', fileName: 'Schema_Moteur.png', isPriority: true, keywords: ['stator', 'rotor'] },
  ];

  // Par numéro et ordinal
  assert.equal(detectExplicitTargetFile('Crée une carte mentale sur le 2e fichier', files)?.file.fileId, 'f2');
  assert.equal(detectExplicitTargetFile('Fais un QCM sur le fichier #1', files)?.file.fileId, 'f1');
  assert.equal(detectExplicitTargetFile('Fais une fiche sur le troisième fichier', files)?.file.fileId, 'f3');

  // Dernier fichier
  assert.equal(detectExplicitTargetFile('Fais un résumé du dernier fichier', files)?.file.fileId, 'f3');

  // Par type de fichier
  assert.equal(detectExplicitTargetFile('Crée une carte mentale sur le fichier PDF', files)?.file.fileId, 'f1');
  assert.equal(detectExplicitTargetFile('Génère un quiz à partir du document Word', files)?.file.fileId, 'f2');
  assert.equal(detectExplicitTargetFile("Crée des flashcards sur l'image", files)?.file.fileId, 'f3');

  // Par nom de fichier
  assert.equal(detectExplicitTargetFile('Crée une carte mentale sur TD Compta', files)?.file.fileId, 'f2');

  // Sans précision explicite -> null (l'orchestrateur utilise le fichier principal actif)
  assert.equal(detectExplicitTargetFile('Crée-moi une carte mentale', files), null);
});

test('4. reserveCreditsAtomically accepte les crédits gratuits/cadeaux même si gift_remaining était désynchronisé avec credits_balance', async () => {
  const userState: Record<string, any> = {
    user_id: 'u-gift-owner',
    credits_balance: 4094.87,
    remaining_credits: 4094.87,
    gift_remaining: 0, // Cas désynchronisé : solde total > 0 mais colonnes gift/purchased à 0
    purchased_remaining: 0,
    is_blocked: 0,
  };

  const mockDb: any = {
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        args: [] as any[],
        bind(...params: any[]) {
          this.args = params;
          return this;
        },
        async first() {
          if (normalized.includes('FROM user_ai_credits WHERE user_id = ?')) {
            return { ...userState };
          }
          return null;
        },
        async run() {
          if (normalized.startsWith('UPDATE user_ai_credits SET gift_remaining = ?')) {
            const [gift, paid, bal, rem] = this.args;
            userState.gift_remaining = gift;
            userState.purchased_remaining = paid;
            userState.credits_balance = bal;
            userState.remaining_credits = rem;
            return { success: true, meta: { changes: 1 } };
          }
          if (normalized.startsWith('UPDATE user_ai_credits SET gift_remaining = ROUND')) {
            const [holdGift, holdPaid] = this.args;
            userState.gift_remaining = Math.max(0, Number((userState.gift_remaining - holdGift).toFixed(2)));
            userState.purchased_remaining = Math.max(0, Number((userState.purchased_remaining - holdPaid).toFixed(2)));
            userState.credits_balance = Number((userState.gift_remaining + userState.purchased_remaining).toFixed(2));
            userState.remaining_credits = userState.credits_balance;
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
  };

  const resv = await reserveCreditsAtomically({
    db: mockDb,
    userId: 'u-gift-owner',
    creationId: `crea-gift-sync-${Date.now()}`,
    actionType: 'carte-mentale',
    isAgentCreationTask: true,
    purchasedOnly: false,
  });

  assert.equal(resv.ok, true);
  assert.ok(resv.reservation?.reservationId);
  assert.ok((resv.reservation?.heldFromGift || 0) > 0);
  assert.equal(resv.reservation?.heldFromPurchased, 0);
  assert.ok(userState.credits_balance > 4090);
});

test('5. loadSessionDocumentsContext sélectionne le fichier le plus récent par défaut et tolère un extrait court (>= 10 chars)', async () => {
  const rows = [
    {
      id: 'd1',
      conversation_id: 'c-order',
      user_id: 'u1',
      file_id: 'file-old',
      file_name: 'ancien.pdf',
      mime_type: 'application/pdf',
      r2_key: '',
      content_hash: 'h1',
      extracted_text_r2_key: '',
      extracted_preview: 'Contenu ancien document complet.',
      char_count: 32,
      page_count: 1,
      keywords_json: '[]',
      status: 'ready',
      error_message: '',
      is_currently_selected: 1,
      created_at: '2026-12-26T09:00:00Z',
      updated_at: '2026-12-26T09:00:00Z',
    },
    {
      id: 'd2',
      conversation_id: 'c-order',
      user_id: 'u1',
      file_id: 'file-new',
      file_name: 'nouveau.docx',
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      r2_key: '',
      content_hash: 'h2',
      extracted_text_r2_key: '',
      extracted_preview: 'Contenu nouveau document principal.',
      char_count: 35,
      page_count: 1,
      keywords_json: '[]',
      status: 'ready',
      error_message: '',
      is_currently_selected: 1,
      created_at: '2026-12-26T10:00:00Z',
      updated_at: '2026-12-26T10:00:00Z',
    },
  ];
  const mockDb: any = {
    prepare() {
      const stmt: any = {
        bind() { return stmt; },
        async run() { return { success: true }; },
        async first() { return null; },
        async all() { return { results: rows }; },
      };
      return stmt;
    },
  };

  const ctx = await loadSessionDocumentsContext({
    db: mockDb,
    bucket: null,
    conversationId: 'c-order',
    userId: 'u1',
  });
  assert.equal(ctx.hasDocuments, true);
  assert.equal(ctx.docsMeta.length, 2);
  assert.equal(ctx.primaryFileId, 'file-new');
  assert.equal(ctx.primaryDocName, 'nouveau.docx');
});

test('6. Gardes statiques : LeftMenu ne purge plus l extraction à la désélection, AssistantChat lance toujours les agents sur demande de création', () => {
  const root = process.cwd();
  const leftSrc = fs.readFileSync(path.join(root, 'src', 'components', 'LeftMenu.tsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(root, 'src', 'components', 'AssistantChat.tsx'), 'utf8');
  const agentSrc = fs.readFileSync(path.join(root, 'dkd-studio-sandbox', 'src', 'creationAgent.ts'), 'utf8');

  // LeftMenu ne détruit plus le document serveur lors de la simple désélection
  assert.ok(!leftSrc.includes('purgeDeselectedFileFromSession'));
  assert.ok(leftSrc.includes('purgeDeletedFileFromSession'));

  // AssistantChat empêche le CreationAgent WS de court-circuiter une vraie demande de création
  assert.ok(chatSrc.includes('!isExplicitCreationRequest'));
  assert.ok(chatSrc.includes('const needsMultiDocClarification = false;'));
  assert.ok(chatSrc.includes('hydrateSessionDocumentsFromAgent'));
  assert.ok(chatSrc.includes('primaryLinkedConversationFile'));

  // CreationAgent DO privilégie le dernier fichier envoyé (files[files.length - 1])
  assert.ok(agentSrc.includes('files[files.length - 1]'));

  // workshop-backend lit le token Cloudflare AI depuis env OU robot_rouge_global_config (D1)
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );
  assert.ok(serverSrc.includes('async function resolveCloudflareAiToken'));
  assert.ok(serverSrc.includes("SELECT cf_ai_token FROM robot_rouge_global_config"));

  // Pack A Carte Mentale (Markmap) & Carte Conceptuelle (React Flow + Dagre) : dépliées par défaut + vue Plan
  const mmSrc = fs.readFileSync(path.join(root, 'src', 'components', 'ai-creations', 'CarteMentale.tsx'), 'utf8');
  const mm2Src = fs.readFileSync(
    path.join(root, 'src', 'components', 'ai-creations', 'CarteMentaleConceptuelle.tsx'),
    'utf8'
  );
  assert.ok(mmSrc.includes('useState<number>(-1)') && mmSrc.includes('initialExpandLevel: expandLevel'));
  assert.ok(mmSrc.includes('renderOutlineNode') && mmSrc.includes('Markmap.create'));
  assert.ok(mm2Src.includes('ReactFlowProvider') && mm2Src.includes('layoutWithDagre'));
});
