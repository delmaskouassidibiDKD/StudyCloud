import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ingestSessionDocument,
  listSessionDocuments,
  loadSessionDocumentsContext,
  removeSessionDocument,
  updateSessionDocumentSelection,
  deleteAllSessionDocumentsForConversation,
  isInvalidOcrRefusal,
  isPlaceholderDocumentText,
  extractDocumentKeywords,
} from '../cloudflare-os/packages/workshop-backend/src/sessionDocuments';
import {
  extractPptxSlideTextFromXml,
  decodeXmlEntities,
  isPlaceholderExtractedText,
} from '../src/services/documentTextExtractor';
import {
  buildStratifiedDocumentExcerpt,
  computeCreationGroundingAudit,
  validateCreationDeliverableForBilling,
} from '../cloudflare-os/packages/workshop-backend/src/creations/deterministicQa';
import {
  reserveCreditsAtomically,
  settleCreditReservation,
  refundCreditReservation,
  reclaimExpiredHeldReservations,
} from '../cloudflare-os/packages/workshop-backend/src/billing/atomicCredits';
import {
  computeSha256DocumentFingerprint,
  saveDocumentVisionOcrCache,
  getCachedDocumentIngestion,
} from '../cloudflare-os/packages/workshop-backend/src/creations/documentIngestionCache';
import {
  upsertAiGeneratedContent,
  updateAsyncCreationStage,
  recordAiCreationRun,
} from '../cloudflare-os/packages/workshop-backend/src/creations/creationTelemetry';

interface MockDocRow {
  id: string;
  conversation_id: string;
  user_id: string;
  file_id: string;
  file_name: string;
  mime_type: string;
  r2_key: string;
  content_hash: string;
  extracted_text_r2_key: string;
  extracted_preview: string;
  char_count: number;
  page_count: number;
  keywords_json: string;
  status: string;
  error_message: string;
  is_currently_selected: number;
  created_at: string;
  updated_at: string;
}

function createMockD1AndR2() {
  const rows: MockDocRow[] = [];
  const r2Map = new Map<string, string>();

  const db: any = {
    rows,
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        args: [] as any[],
        bind(...params: any[]) {
          this.args = params;
          return this;
        },
        async run() {
          if (normalized.startsWith('CREATE TABLE') || normalized.startsWith('CREATE INDEX') || normalized.startsWith('CREATE UNIQUE INDEX')) {
            return { success: true };
          }
          if (normalized.startsWith('INSERT INTO conversation_documents')) {
            const isErrorInsert = normalized.includes("'error'");
            const isReadyCachedInsert = normalized.includes("'ready', '', ?, ?, ?") && this.args.length === 16;
            let row: MockDocRow;
            if (isErrorInsert) {
              const [id, convId, userId, fileId, fileName, mimeType, r2Key, contentHash, pageCount, errMsg, isSel, createdAt, updatedAt] = this.args;
              row = {
                id,
                conversation_id: convId,
                user_id: userId,
                file_id: fileId,
                file_name: fileName,
                mime_type: mimeType,
                r2_key: r2Key,
                content_hash: contentHash,
                extracted_text_r2_key: '',
                extracted_preview: '',
                char_count: 0,
                page_count: Number(pageCount || 0),
                keywords_json: '[]',
                status: 'error',
                error_message: errMsg,
                is_currently_selected: Number(isSel ?? 1),
                created_at: createdAt,
                updated_at: updatedAt,
              };
            } else {
              assert.ok(isReadyCachedInsert || this.args.length === 16);
              const [
                id,
                convId,
                userId,
                fileId,
                fileName,
                mimeType,
                r2Key,
                contentHash,
                extractedTextR2Key,
                extractedPreview,
                charCount,
                pageCount,
                keywordsJson,
                isSel,
                createdAt,
                updatedAt,
              ] = this.args;
              row = {
                id,
                conversation_id: convId,
                user_id: userId,
                file_id: fileId,
                file_name: fileName,
                mime_type: mimeType,
                r2_key: r2Key,
                content_hash: contentHash,
                extracted_text_r2_key: extractedTextR2Key,
                extracted_preview: extractedPreview,
                char_count: Number(charCount || 0),
                page_count: Number(pageCount || 0),
                keywords_json: keywordsJson,
                status: 'ready',
                error_message: '',
                is_currently_selected: Number(isSel ?? 1),
                created_at: createdAt,
                updated_at: updatedAt,
              };
            }
            const existingIdx = rows.findIndex(
              (r) => r.conversation_id === row.conversation_id && r.user_id === row.user_id && r.file_id === row.file_id
            );
            if (existingIdx >= 0) {
              rows[existingIdx] = { ...rows[existingIdx], ...row, r2_key: row.r2_key || rows[existingIdx].r2_key };
            } else {
              rows.push(row);
            }
            return { success: true };
          }
          if (normalized.startsWith('UPDATE conversation_documents SET is_currently_selected = 0')) {
            const [convId, userId] = this.args;
            for (const r of rows) {
              if (r.conversation_id === convId && r.user_id === userId) {
                r.is_currently_selected = 0;
              }
            }
            return { success: true };
          }
          if (normalized.startsWith('UPDATE conversation_documents SET is_currently_selected = 1')) {
            const [updatedAt, convId, userId, fid, id] = this.args;
            for (const r of rows) {
              if (r.conversation_id === convId && r.user_id === userId && (r.file_id === fid || r.id === id)) {
                r.is_currently_selected = 1;
                r.updated_at = updatedAt;
              }
            }
            return { success: true };
          }
          if (normalized.startsWith('DELETE FROM conversation_documents WHERE conversation_id = ? AND user_id = ? AND (id = ? OR file_id = ?)')) {
            const [convId, userId, id, fid] = this.args;
            for (let i = rows.length - 1; i >= 0; i--) {
              const r = rows[i];
              if (r.conversation_id === convId && r.user_id === userId && (r.id === id || r.file_id === fid)) {
                rows.splice(i, 1);
              }
            }
            return { success: true };
          }
          if (normalized.startsWith('DELETE FROM conversation_documents WHERE conversation_id = ? AND user_id = ?')) {
            const [convId, userId] = this.args;
            for (let i = rows.length - 1; i >= 0; i--) {
              if (rows[i].conversation_id === convId && rows[i].user_id === userId) {
                rows.splice(i, 1);
              }
            }
            return { success: true };
          }
          return { success: true };
        },
        async first() {
          if (normalized.includes('WHERE user_id = ? AND content_hash = ? AND status = \'ready\'')) {
            const [userId, hash] = this.args;
            return (
              rows
                .filter((r) => r.user_id === userId && r.content_hash === hash && r.status === 'ready' && r.char_count >= 20)
                .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] || null
            );
          }
          if (normalized.includes('WHERE conversation_id = ? AND user_id = ? AND file_id = ?')) {
            const [convId, userId, fileId] = this.args;
            return rows.find((r) => r.conversation_id === convId && r.user_id === userId && r.file_id === fileId) || null;
          }
          if (normalized.includes('WHERE conversation_id = ? AND user_id = ? AND (id = ? OR file_id = ?)')) {
            const [convId, userId, id, fid] = this.args;
            return rows.find((r) => r.conversation_id === convId && r.user_id === userId && (r.id === id || r.file_id === fid)) || null;
          }
          if (normalized.includes('SELECT COUNT(*) AS cnt FROM conversation_documents WHERE extracted_text_r2_key = ?')) {
            const [key] = this.args;
            return { cnt: rows.filter((r) => r.extracted_text_r2_key === key).length };
          }
          return null;
        },
        async all() {
          if (normalized.includes('SELECT extracted_text_r2_key FROM conversation_documents WHERE conversation_id = ? AND user_id = ?')) {
            const [convId, userId] = this.args;
            return {
              results: rows
                .filter((r) => r.conversation_id === convId && r.user_id === userId)
                .map((r) => ({ extracted_text_r2_key: r.extracted_text_r2_key })),
            };
          }
          if (normalized.includes('WHERE conversation_id = ? AND user_id = ?')) {
            const [convId, userId] = this.args;
            const matched = rows
              .filter((r) => r.conversation_id === convId && r.user_id === userId)
              .sort((a, b) => {
                if (a.is_currently_selected !== b.is_currently_selected) {
                  return b.is_currently_selected - a.is_currently_selected;
                }
                return b.updated_at.localeCompare(a.updated_at);
              });
            return { results: matched };
          }
          return { results: [] };
        },
      };
    },
  };

  const bucket: any = {
    store: r2Map,
    async put(key: string, value: string) {
      r2Map.set(key, String(value));
    },
    async get(key: string) {
      if (!r2Map.has(key)) return null;
      const val = r2Map.get(key)!;
      return {
        async text() {
          return val;
        },
      };
    },
    async delete(key: string) {
      r2Map.delete(key);
    },
  };

  return { db, bucket };
}

test('Lot 1 Backend: ingestion D1+R2, persistance après désélection/F5 et priorité du document actif', async () => {
  const { db, bucket } = createMockD1AndR2();

  const bioText =
    'Chapitre 1 : La mitose et la réplication de l ADN. La mitose comporte quatre phases principales : prophase, métaphase, anaphase et télophase. Les chromosomes dupliqués sont répartis équitablement entre les deux cellules filles.';
  const res1 = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_alice',
    conversationId: 'conv_bio_1',
    fileId: 'file_mitose',
    fileName: 'Cours_Biologie_Mitose.pdf',
    mimeType: 'application/pdf',
    extractedText: bioText,
    pageCount: 12,
    isSelected: true,
  });

  assert.equal(res1.success, true);
  assert.equal(res1.status, 'ready');
  assert.equal(res1.reusedFromCache, false);
  assert.ok(res1.document.extractedTextR2Key.startsWith('session-docs/user_alice/'));
  assert.equal(bucket.store.get(res1.document.extractedTextR2Key), bioText);
  assert.ok(res1.document.keywords.includes('mitose'));

  // Désélection du fichier à l'écran : le document reste mémorisé et hydratable après F5 !
  await updateSessionDocumentSelection(db, 'conv_bio_1', 'user_alice', []);
  const afterDeselect = await listSessionDocuments(db, 'conv_bio_1', 'user_alice');
  assert.equal(afterDeselect.length, 1);
  assert.equal(afterDeselect[0].isSelected, false);

  const hydratedAfterReload = await loadSessionDocumentsContext({
    db,
    bucket,
    conversationId: 'conv_bio_1',
    userId: 'user_alice',
  });
  assert.equal(hydratedAfterReload.hasDocuments, true);
  assert.equal(hydratedAfterReload.primaryDocName, 'Cours_Biologie_Mitose.pdf');
  assert.ok(hydratedAfterReload.combinedText.includes('prophase, métaphase, anaphase'));

  // Ajout d'un 2e document (Histoire) -> priorité au document actif (orange) et support preferPrimaryOnly
  const histText =
    'La Révolution française de 1789 marque la fin de la monarchie absolue avec la prise de la Bastille le 14 juillet et la Déclaration des droits de l homme et du citoyen.';
  await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_alice',
    conversationId: 'conv_bio_1',
    fileId: 'file_1789',
    fileName: 'Histoire_1789.pdf',
    extractedText: histText,
    isSelected: true,
  });

  const multiCtx = await loadSessionDocumentsContext({
    db,
    bucket,
    conversationId: 'conv_bio_1',
    userId: 'user_alice',
    primaryFileId: 'file_1789',
    preferPrimaryOnly: false,
  });
  assert.equal(multiCtx.allDocNames.length, 2);
  assert.equal(multiCtx.primaryDocName, 'Histoire_1789.pdf');
  assert.ok(multiCtx.combinedText.includes('Bastille'));
  assert.ok(multiCtx.combinedText.includes('prophase'));

  const singleCardCtx = await loadSessionDocumentsContext({
    db,
    bucket,
    conversationId: 'conv_bio_1',
    userId: 'user_alice',
    primaryFileId: 'file_1789',
    preferPrimaryOnly: true,
  });
  assert.equal(singleCardCtx.allDocNames.length, 1);
  assert.equal(singleCardCtx.primaryDocName, 'Histoire_1789.pdf');
  assert.ok(singleCardCtx.combinedText.includes('Bastille'));
  assert.ok(!singleCardCtx.combinedText.includes('prophase'));
});

test('Lot 1 Backend: déduplication isolée par user_id (zéro fuite inter-utilisateurs) et nettoyage R2 sûr', async () => {
  const { db, bucket } = createMockD1AndR2();
  const sharedText =
    'Théorème de Pythagore et trigonométrie : dans un triangle rectangle, le carré de l hypoténuse vaut la somme des carrés des deux autres côtés.';

  const alice1 = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_alice',
    conversationId: 'conv_a1',
    fileId: 'f1',
    fileName: 'Maths.pdf',
    extractedText: sharedText,
  });
  assert.equal(alice1.reusedFromCache, false);

  // Même utilisateur dans une 2e conversation -> réutilisation instantanée du cache
  const alice2 = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_alice',
    conversationId: 'conv_a2',
    fileId: 'f1',
    fileName: 'Maths.pdf',
    extractedText: sharedText,
  });
  assert.equal(alice2.reusedFromCache, true);
  assert.equal(alice2.document.extractedTextR2Key, alice1.document.extractedTextR2Key);

  // Autre utilisateur (Bob) -> empreinte différente et clé R2 isolée, jamais réutilisée depuis Alice
  const bob = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_bob',
    conversationId: 'conv_b1',
    fileId: 'f1',
    fileName: 'Maths.pdf',
    extractedText: sharedText,
  });
  assert.equal(bob.reusedFromCache, false);
  assert.notEqual(bob.document.contentHash, alice1.document.contentHash);
  assert.ok(bob.document.extractedTextR2Key.startsWith('session-docs/user_bob/'));

  // Suppression dans conv_a1 ne supprime PAS la clé R2 tant que conv_a2 la référence encore
  await removeSessionDocument(db, bucket, 'conv_a1', 'f1', 'user_alice');
  assert.ok(bucket.store.has(alice1.document.extractedTextR2Key));

  // Suppression de conv_a2 libère enfin la clé R2 d'Alice sans toucher à celle de Bob
  await deleteAllSessionDocumentsForConversation(db, bucket, 'conv_a2', 'user_alice');
  assert.equal(bucket.store.has(alice1.document.extractedTextR2Key), false);
  assert.equal(bucket.store.has(bob.document.extractedTextR2Key), true);
});

test('Lot 1 Backend: refus OCR, textes placeholders ou vides ne sont JAMAIS enregistrés comme ready', async () => {
  const { db, bucket } = createMockD1AndR2();

  assert.equal(isInvalidOcrRefusal("Je ne peux pas lire cette image car elle est floue."), true);
  assert.equal(isInvalidOcrRefusal("I cannot see the image you provided."), true);
  assert.equal(isPlaceholderDocumentText('[Document PDF : scan.pdf (en cours)]'), true);

  const refusedRes = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_test',
    conversationId: 'conv_err',
    fileId: 'scan_bad',
    fileName: 'scan_flou.jpg',
    imageBase64: 'data:image/jpeg;base64,' + 'A'.repeat(200),
    visionRunner: async () => "Je ne peux pas lire cette image, aucune image n'a été fournie.",
  });
  assert.equal(refusedRes.success, false);
  assert.equal(refusedRes.status, 'error');
  assert.ok(refusedRes.error && refusedRes.error.length > 10);

  // Vérifier que loadSessionDocumentsContext ignore les documents en erreur
  const ctx = await loadSessionDocumentsContext({
    db,
    bucket,
    conversationId: 'conv_err',
    userId: 'user_test',
  });
  assert.equal(ctx.hasDocuments, false);

  // Audio transcrit via Whisper -> ready
  const audioRes = await ingestSessionDocument({
    db,
    bucket,
    userId: 'user_test',
    conversationId: 'conv_audio',
    fileId: 'note_vocale_1',
    fileName: 'Cours_Economie.mp3',
    audioBase64: 'B'.repeat(200),
    whisperRunner: async () => 'La loi de l offre et de la demande détermine le prix d équilibre sur un marché concurrentiel.',
  });
  assert.equal(audioRes.success, true);
  assert.equal(audioRes.status, 'ready');
  assert.ok(extractDocumentKeywords(audioRes.document.preview, 'Cours_Economie.mp3').includes('equilibre') || audioRes.document.keywords.length > 0);
});

test('Lot 1 Frontend Extractor: PPTX xml:space="preserve" & entités XML décodés proprement', () => {
  const sampleSlideXml = `
    <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <a:p>
        <a:r><a:t xml:space="preserve">L&apos;équation d&apos;Einstein &amp; énergie</a:t></a:r>
        <a:r><a:t>E = mc&#178; &lt; 100 &quot;Joules&quot;</a:t></a:r>
      </a:p>
    </p:sld>
  `;
  const lines = extractPptxSlideTextFromXml(sampleSlideXml);
  assert.equal(lines.length, 2);
  assert.equal(lines[0], "L'équation d'Einstein & énergie");
  assert.equal(lines[1], 'E = mc² < 100 "Joules"');
  assert.equal(decodeXmlEntities('A &amp; B &gt; C'), 'A & B > C');
  assert.equal(isPlaceholderExtractedText('[Document PDF : cours.pdf]'), true);
  assert.equal(isPlaceholderExtractedText('Cours complet de thermodynamique et entropie.'), false);
});

test('Lot 1 Gardes statiques: persistance F5, suppression DOM img fallback, auth blob et routes backend', () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const extractorSrc = fs.readFileSync(path.join(root, 'src', 'services', 'documentTextExtractor.ts'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(root, 'src', 'components', 'AssistantChat.tsx'), 'utf8');
  const leftSrc = fs.readFileSync(path.join(root, 'src', 'components', 'LeftMenu.tsx'), 'utf8');
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );

  // App.tsx restaure studycloud_active_preview_item et ne supprime plus studycloud_current_conversation_id à la désélection
  assert.ok(appSrc.includes("localStorage.getItem('studycloud_active_preview_item')"));
  const setActiveBlock = appSrc.slice(appSrc.indexOf('const setActivePreviewItem ='), appSrc.indexOf('setIsPreviewLoading(true);'));
  assert.ok(!setActiveBlock.includes('studycloud_current_conversation_id'));

  // documentTextExtractor.ts utilise resolveCleanDocumentBlob et n'a plus de capture DOM <img> arbitraire
  assert.ok(extractorSrc.includes('resolveCleanDocumentBlob'));
  assert.ok(!extractorSrc.includes("document.querySelectorAll('img')"));

  // AssistantChat.tsx n'efface plus toutes les perceptions sur handleRemoveAttachment et ne mentionne plus le trombone fantôme
  assert.ok(!chatSrc.includes('clearAiFilePerceptions(currentUserId)'));
  assert.ok(!chatSrc.includes("document.querySelectorAll('img')"));
  assert.ok(!chatSrc.includes('cliquer sur le trombone'));

  // LeftMenu.tsx lit uploadUrl || url et purge isUploading au montage
  assert.ok(leftSrc.includes('const resolvedUrl = uploadUrl || url'));
  assert.ok(leftSrc.includes('"isUploading":true'));

  // server.ts importe callWhisperExpert, expose les 4 endpoints session-documents et nettoie à la suppression de conversation
  assert.ok(serverSrc.includes('import { callWhisperExpert } from "./ai-team/experts"'));
  assert.ok(serverSrc.includes('/api/ai/session-documents/ingest'));
  assert.ok(serverSrc.includes('/api/ai/session-documents/selection'));
  assert.ok(serverSrc.includes('loadSessionDocumentsContext'));
  assert.ok(serverSrc.includes('deleteAllSessionDocumentsForConversation'));
});

test('Lot 2 Backend: Grounding QA bloque un quiz hors-sujet (0 crédit) et valide un quiz ancré au document', () => {
  const lawDoc = `
    Cours de Droit Constitutionnel — Ve République.
    La séparation des pouvoirs selon Montesquieu distingue le pouvoir législatif (Parlement : Assemblée nationale et Sénat),
    le pouvoir exécutif (Président de la République et Premier ministre, Gouvernement) et l autorité judiciaire.
    Le Conseil constitutionnel exerce le contrôle de constitutionnalité des lois (a priori via l article 61 et a posteriori via la QPC).
    La hiérarchie des normes de Kelsen place la Constitution au sommet, suivie des traités internationaux (article 55),
    des lois organiques, des lois ordinaires et des règlements administratifs.
  `;

  // Quiz totalement hors-sujet (Biologie sur un document de Droit Constitutionnel)
  const offTopicBiologyQuiz = {
    title: 'Quiz de Biologie Cellulaire',
    questions: [
      {
        question: 'Quel organite assure la production d ATP par respiration cellulaire ?',
        options: ['La mitochondrie', 'Le ribosome', 'Le lysosome', 'Le centrosome'],
        correctIndex: 0,
        explanation: 'La mitochondrie produit l ATP grâce au cycle de Krebs et à la phosphorylation oxydative.',
      },
      {
        question: 'Où se déroule la photosynthèse chez les végétaux chlorophylliens ?',
        options: ['Dans le chloroplaste', 'Dans le noyau', 'Dans la vacuole', 'Dans le cytoplasme'],
        correctIndex: 0,
        explanation: 'Les thylakoïdes du chloroplaste captent l énergie lumineuse.',
      },
      {
        question: 'Quelle enzyme synthétise l ARN messager lors de la transcription ?',
        options: ['L ARN polymérase', 'L ADN ligase', 'L hélicase', 'La catalase'],
        correctIndex: 0,
        explanation: 'L ARN polymérase lit le brin matrice d ADN.',
      },
    ],
  };

  const badAudit = computeCreationGroundingAudit({
    creationData: offTopicBiologyQuiz,
    sourceText: lawDoc,
    docName: 'Droit_Constitutionnel_Ve_Republique.pdf',
  });
  assert.equal(badAudit.checked, true);
  assert.equal(badAudit.grounded, false);

  const badBilling = validateCreationDeliverableForBilling({
    creationType: 'questionnaire',
    data: offTopicBiologyQuiz,
    isScientificOrMath: false,
    sourceText: lawDoc,
    docName: 'Droit_Constitutionnel_Ve_Republique.pdf',
  });
  assert.equal(badBilling.valid, false);
  assert.ok(String(badBilling.reason || '').startsWith('off_topic_ungrounded'));

  // Quiz fidèle au cours de Droit Constitutionnel
  const groundedLawQuiz = {
    title: 'Droit Constitutionnel — Ve République',
    questions: [
      {
        question: 'Quelle institution assure le contrôle de constitutionnalité des lois via l article 61 et la QPC ?',
        options: ['Le Conseil constitutionnel', 'La Cour des comptes', 'Le Conseil économique', 'Le Sénat'],
        correctIndex: 0,
        explanation: 'Le Conseil constitutionnel vérifie la conformité des lois à la Constitution.',
      },
      {
        question: 'Selon la séparation des pouvoirs, quelles assemblées forment le Parlement (pouvoir législatif) ?',
        options: ['Assemblée nationale et Sénat', 'Gouvernement et Premier ministre', 'Président et ministres', 'Tribunaux et cours'],
        correctIndex: 0,
        explanation: 'Le Parlement bicaméral exerce le pouvoir législatif.',
      },
      {
        question: 'Dans la hiérarchie des normes de Kelsen, quel texte se situe au sommet ?',
        options: ['La Constitution', 'Les règlements administratifs', 'Les lois ordinaires', 'Les arrêtés municipaux'],
        correctIndex: 0,
        explanation: 'La Constitution domine les traités internationaux (article 55), les lois organiques et les règlements.',
      },
    ],
  };

  const goodAudit = computeCreationGroundingAudit({
    creationData: groundedLawQuiz,
    sourceText: lawDoc,
    docName: 'Droit_Constitutionnel_Ve_Republique.pdf',
  });
  assert.equal(goodAudit.checked, true);
  assert.equal(goodAudit.grounded, true);

  const goodBilling = validateCreationDeliverableForBilling({
    creationType: 'questionnaire',
    data: groundedLawQuiz,
    isScientificOrMath: false,
    sourceText: lawDoc,
    docName: 'Droit_Constitutionnel_Ve_Republique.pdf',
  });
  assert.equal(goodBilling.valid, true);
});

test('Lot 2 Backend: buildStratifiedDocumentExcerpt couvre Début + Milieu + Fin sur un long PDF de 90K chars', () => {
  const head = 'CHAPITRE_1_INTRO_THERMODYNAMIQUE ' + 'A'.repeat(44000);
  const mid = 'CHAPITRE_5_ENTROPIE_CENTRALE ' + 'B'.repeat(36000);
  const tail = 'C'.repeat(8000) + ' EXERCICE_TD_FINAL_CARNOT';
  const fullDoc = `${head}\n${mid}\n${tail}`;

  const excerpt = buildStratifiedDocumentExcerpt(fullDoc, 12000);
  assert.ok(excerpt.length <= 12500, `Extrait trop long : ${excerpt.length}`);
  assert.ok(excerpt.includes('CHAPITRE_1_INTRO_THERMODYNAMIQUE'), 'Doit conserver le début du cours');
  assert.ok(excerpt.includes('CHAPITRE_5_ENTROPIE_CENTRALE'), 'Doit conserver le milieu du cours');
  assert.ok(excerpt.includes('EXERCICE_TD_FINAL_CARNOT'), 'Doit conserver la fin / TD du cours');
});

test('Lot 2 Gardes statiques & Regex Chat: zéro faux positif "question", Power Mode docContent, rawApiKey, Vision active et Audio/Vidéo', () => {
  const root = process.cwd();
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );
  const chatSrc = fs.readFileSync(path.join(root, 'src', 'components', 'AssistantChat.tsx'), 'utf8');
  const apiSrc = fs.readFileSync(path.join(root, 'src', 'services', 'api.ts'), 'utf8');

  // 1. Zéro appel actif au modèle vision retiré llama-3.2-11b-vision-instruct dans server.ts
  assert.ok(!serverSrc.includes('@cf/meta/llama-3.2-11b-vision-instruct'));

  // 2. rawApiKey déclaré avant les branches Claude / OpenAI (zéro ReferenceError)
  const rawKeyIdx = serverSrc.indexOf('const rawApiKey = String(body.apiKey || body.apiToken || "").trim();');
  const claudeIdx = serverSrc.indexOf('rawApiKey.startsWith("sk-ant-")');
  assert.ok(rawKeyIdx > 0 && claudeIdx > rawKeyIdx, 'rawApiKey doit être défini avant son utilisation');

  // 3. OpenRouter Mode Puissant injecte le document réel (orDocSource + buildStratifiedDocumentExcerpt)
  assert.ok(serverSrc.includes('const orDocSource = combinedSourceForRouting.trim()'));
  assert.ok(serverSrc.includes('textContent: userTextWithDoc'));

  // 4. Garde-fous document vide HTTP 422 (0 crédit) + Grounding QA auto-repair + Video frames Vision OCR
  assert.ok(serverSrc.includes('code: "EMPTY_SOURCE_DOCUMENT"'));
  assert.ok(serverSrc.includes('computeCreationGroundingAudit'));
  assert.ok(serverSrc.includes('maxVideoFrames'));

  // 5. AssistantChat : plus de mot isolé `|questions?|` dans CREATION_TOOLS_REGEX ni detectAllCreationFormats
  const regexBlock = chatSrc.slice(
    chatSrc.indexOf('const CREATION_TOOLS_REGEX ='),
    chatSrc.indexOf('// 3. Carte Conceptuelle')
  );
  assert.ok(!regexBlock.includes('|questions?|'), 'Le mot isolé |questions?| ne doit plus déclencher un QCM');

  // 6. AssistantChat : Audio/Vidéo supportés en création + docChoice.targetedDoc réellement respecté
  assert.ok(chatSrc.includes('audioBase64: activeAudioInfo?.audioBase64'));
  assert.ok(chatSrc.includes('videoFrames: activeVideoInfo?.videoFrames'));
  assert.ok(chatSrc.includes('const chosenTargetDoc = docChoice?.targetedDoc || null;'));

  // 7. api.ts gère HTTP 422 / EMPTY_SOURCE_DOCUMENT proprement
  assert.ok(apiSrc.includes("response.status === 422 || err.code === 'EMPTY_SOURCE_DOCUMENT'"));
});

// ============================================================================
// LOT 3 — SÉCURITÉ AUTH/ADMIN, ATOMICITÉ FINANCIÈRE SQLITE & CACHE PAR USER
// ============================================================================

function createRealSqliteD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE user_ai_credits (
      user_id TEXT PRIMARY KEY,
      credits_balance REAL DEFAULT 50.0,
      remaining_credits REAL DEFAULT 50.0,
      gift_remaining REAL,
      purchased_remaining REAL DEFAULT 0.0,
      total_tokens_consumed INTEGER DEFAULT 0,
      total_credits_consumed REAL DEFAULT 0.0,
      is_blocked INTEGER DEFAULT 0,
      last_usage_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE ai_usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action_type TEXT,
      prompt_tokens INTEGER,
      completion_tokens INTEGER,
      total_tokens INTEGER,
      credits_deducted REAL,
      balance_after REAL,
      model_used TEXT,
      created_at TEXT
    );
  `);

  let batchCalls = 0;

  const makeStmt = (sql: string, args: any[] = []) => ({
    sql,
    args,
    bind(...params: any[]) {
      return makeStmt(sql, params);
    },
    async run() {
      const info = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(info.changes || 0) } };
    },
    async first() {
      const row = sqlite.prepare(sql).get(...args);
      return row ?? null;
    },
    async all() {
      const results = sqlite.prepare(sql).all(...args);
      return { success: true, results };
    },
  });

  const db: any = {
    sqlite,
    getBatchCalls: () => batchCalls,
    prepare(sql: string) {
      return makeStmt(sql, []);
    },
    async batch(stmts: any[]) {
      batchCalls++;
      const out: any[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const st of stmts) {
          const isSelect = /^\s*SELECT\b/i.test(st.sql);
          if (isSelect) {
            const results = sqlite.prepare(st.sql).all(...st.args);
            out.push({ success: true, results });
          } else {
            const info = sqlite.prepare(st.sql).run(...st.args);
            out.push({ success: true, meta: { changes: Number(info.changes || 0) } });
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return db;
}

test('Lot 3 atomicCredits (SQLite réel): compte hérité gift_remaining=NULL, delta > 0 atomique via db.batch, et delta < 0', async () => {
  const db = createRealSqliteD1Adapter();

  // Compte hérité : gift_remaining = NULL, total = 10.0, purchased = 4.0 -> gift effectif = 6.0
  db.sqlite
    .prepare(
      `INSERT INTO user_ai_credits (user_id, credits_balance, remaining_credits, gift_remaining, purchased_remaining)
       VALUES (?, ?, ?, NULL, ?)`
    )
    .run('u_legacy', 10.0, 10.0, 4.0);

  const resv = await reserveCreditsAtomically({
    db,
    userId: 'u_legacy',
    creationId: 'cr_1',
    actionType: 'resume',
    isAgentCreationTask: true,
  });
  assert.equal(resv.ok, true, 'La pré-réservation doit réussir même si gift_remaining IS NULL');
  assert.ok(resv.reservation);
  assert.equal(resv.reservation.heldCredits, 0.55);
  assert.equal(resv.reservation.heldFromGift, 0.55);
  assert.equal(resv.reservation.heldFromPurchased, 0);

  // Après pré-réservation : gift = 5.45, paid = 4.0, total = 9.45
  let row: any = db.sqlite.prepare('SELECT * FROM user_ai_credits WHERE user_id = ?').get('u_legacy');
  assert.equal(row.gift_remaining, 5.45);
  assert.equal(row.purchased_remaining, 4.0);
  assert.equal(row.credits_balance, 9.45);

  // Règlement avec delta > 0 (coût réel = 7.00 -> surplus 6.45 : vide les 5.45 gift restants + prend 1.00 sur purchased)
  const settled = await settleCreditReservation({
    db,
    reservation: resv.reservation,
    actualCredits: 7.0,
    totalTokens: 7000,
    promptTokens: 4000,
    completionTokens: 3000,
    actionType: 'resume',
    modelLabel: 'Agent Delmas',
  });
  assert.equal(settled.settled, true);
  assert.equal(settled.giftRemaining, 0);
  assert.equal(settled.purchasedRemaining, 3.0);
  assert.equal(settled.remainingCredits, 3.0);
  assert.equal(db.getBatchCalls(), 1, 'settleCreditReservation doit utiliser db.batch([...])');

  // Idempotence stricte : un 2e settle sur la même réservation est ignoré
  const settledTwice = await settleCreditReservation({
    db,
    reservation: { ...resv.reservation, settled: false },
    actualCredits: 7.0,
    totalTokens: 7000,
    promptTokens: 4000,
    completionTokens: 3000,
    actionType: 'resume',
    modelLabel: 'Agent Delmas',
  });
  assert.equal(settledTwice.settled, false);

  // Vérification delta < 0 (trop-perçu remboursé sur purchased)
  const resv2 = await reserveCreditsAtomically({
    db,
    userId: 'u_legacy',
    creationId: 'cr_2',
    actionType: 'devoir-complet',
    isAgentCreationTask: true,
  });
  assert.equal(resv2.ok, true);
  assert.equal(resv2.reservation?.heldCredits, 0.85);
  assert.equal(resv2.reservation?.heldFromPurchased, 0.85);

  const settled2 = await settleCreditReservation({
    db,
    reservation: resv2.reservation!,
    actualCredits: 0.25,
    totalTokens: 250,
    promptTokens: 150,
    completionTokens: 100,
    actionType: 'devoir-complet',
    modelLabel: 'Agent Delmas',
  });
  assert.equal(settled2.settled, true);
  assert.equal(settled2.purchasedRemaining, 2.75);
  assert.equal(settled2.remainingCredits, 2.75);
});

test('Lot 3 atomicCredits (SQLite réel): récupération des réservations orphelines > 12 min + refund dual-signature idempotent', async () => {
  const db = createRealSqliteD1Adapter();
  db.sqlite
    .prepare(
      `INSERT INTO user_ai_credits (user_id, credits_balance, remaining_credits, gift_remaining, purchased_remaining)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run('u_orphan', 8.3, 8.3, 5.3, 3.0);

  // Forcer la création de la table ai_credit_reservations
  await reclaimExpiredHeldReservations(db, 'u_orphan');

  const now = Date.now();
  // 1 hold orphelin expiré (15 min) : 1.2 cr (0.7 gift + 0.5 paid)
  db.sqlite
    .prepare(
      `INSERT INTO ai_credit_reservations (reservation_id, user_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'held', ?)`
    )
    .run('resv_expired', 'u_orphan', 'cr_old', 'studio_coder', 1.2, 0.7, 0.5, now - 15 * 60 * 1000);

  // 1 hold récent (2 min) qui NE DOIT PAS être remboursé
  db.sqlite
    .prepare(
      `INSERT INTO ai_credit_reservations (reservation_id, user_id, creation_id, action_type, held_credits, held_from_gift, held_from_purchased, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'held', ?)`
    )
    .run('resv_fresh', 'u_orphan', 'cr_new', 'chat', 0.5, 0.5, 0, now - 2 * 60 * 1000);

  const sweep = await reclaimExpiredHeldReservations(db, 'u_orphan', 12 * 60 * 1000);
  assert.equal(sweep.reclaimedCount, 1);
  assert.equal(sweep.reclaimedCredits, 1.2);

  const rowAfter: any = db.sqlite.prepare('SELECT * FROM user_ai_credits WHERE user_id = ?').get('u_orphan');
  assert.equal(rowAfter.gift_remaining, 6.0);
  assert.equal(rowAfter.purchased_remaining, 3.5);
  assert.equal(rowAfter.credits_balance, 9.5);

  const freshRow: any = db.sqlite
    .prepare('SELECT status FROM ai_credit_reservations WHERE reservation_id = ?')
    .get('resv_fresh');
  assert.equal(freshRow.status, 'held', 'Une réservation récente ne doit jamais être annulée prématurément');

  // Test refundCreditReservation en signature positionnelle (3 args) + idempotence en signature objet
  const resvObj = await reserveCreditsAtomically({
    db,
    userId: 'u_orphan',
    creationId: 'cr_refund',
    actionType: 'qcm',
    isAgentCreationTask: true,
  });
  assert.equal(resvObj.ok, true);
  const refunded1 = await refundCreditReservation(db, resvObj.reservation!, 'test_positional_refund');
  assert.equal(refunded1, true);
  const refunded2 = await refundCreditReservation({
    db,
    reservation: { ...resvObj.reservation!, settled: false },
    reason: 'duplicate_object_refund',
  });
  assert.equal(refunded2, false, 'Un double remboursement doit être bloqué par le verrou SQL');
});

test('Lot 3 documentIngestionCache (SQLite réel): cloisonnement SHA-256 par userId + rejet strict des refus OCR', async () => {
  const db = createRealSqliteD1Adapter();
  const sampleCourse =
    'Chapitre 4 : La thermodynamique statistique, l entropie de Boltzmann S = k ln W, les transformations adiabatiques réversibles et le cycle de Carnot pour les machines thermiques modernes.';

  const fpAlice = await computeSha256DocumentFingerprint({
    userId: 'user_alice',
    docName: 'Cours_Thermo.pdf',
    docContent: sampleCourse,
  });
  const fpBob = await computeSha256DocumentFingerprint({
    userId: 'user_bob',
    docName: 'Cours_Thermo.pdf',
    docContent: sampleCourse,
  });
  const fpAliceAgain = await computeSha256DocumentFingerprint({
    userId: 'user_alice',
    docName: 'Cours_Thermo_Copie.pdf',
    docContent: sampleCourse,
  });

  assert.ok(fpAlice.startsWith('sha256_'));
  assert.notEqual(fpAlice, fpBob, 'Deux utilisateurs ne doivent jamais partager la même empreinte de cache');
  assert.equal(fpAlice, fpAliceAgain, 'Un même utilisateur réutilise son cache sur le même document');

  // Tentative de cacher un refus OCR -> doit être ignorée
  await saveDocumentVisionOcrCache({
    db,
    fingerprint: fpAlice,
    docName: 'Scan_Flou.pdf',
    docCharLen: 200,
    visionOcrText:
      'Je ne peux pas lire cette image car le texte est illisible et je suis un assistant IA qui ne voit pas le document.',
  });
  const afterRefusal = await getCachedDocumentIngestion(db, fpAlice);
  assert.equal(afterRefusal, null, 'Un refus OCR ne doit jamais être enregistré en cache');

  // Enregistrement d un vrai OCR valide -> doit être conservé et relu
  const validOcr =
    'TRANSCRIPTION PAGE 1 : Théorème de Carnot — Le rendement maximal d une machine ditherme est eta = 1 - T_f / T_c avec T_f et T_c en Kelvin. Exercice 1 : Calculer le travail W pour un gaz parfait monoatomique.';
  await saveDocumentVisionOcrCache({
    db,
    fingerprint: fpAlice,
    docName: 'Cours_Thermo.pdf',
    docCharLen: sampleCourse.length,
    visionOcrText: validOcr,
  });
  const cachedAlice = await getCachedDocumentIngestion(db, fpAlice);
  assert.ok(cachedAlice);
  assert.equal(cachedAlice.vision_ocr_text, validOcr);

  // Bob ne voit PAS le cache d Alice
  const cachedBob = await getCachedDocumentIngestion(db, fpBob);
  assert.equal(cachedBob, null, 'Isolation stricte : Bob ne doit jamais lire le cache OCR d Alice');
});

test('Lot 3 Gardes statiques: Auth JWT stricte, Admin guard, 0 DDL/requête, 0 double docContent, 0 double facturation front', () => {
  const root = process.cwd();
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );
  const studioSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'studioCoder.ts'),
    'utf8'
  );
  const apiSrc = fs.readFileSync(path.join(root, 'src', 'services', 'api.ts'), 'utf8');

  // 1. Caches DDL au niveau module (AVANT export default { async fetch)
  const fetchIdx = serverSrc.indexOf('async fetch(req: Request');
  assert.ok(fetchIdx > 0);
  for (const cacheName of [
    '_ensuredAiBillingDbs',
    '_ensuredWorkersAiColsDbs',
    '_ensuredConversationsDbs',
    '_ensuredDkdStudioUsersDbs',
  ]) {
    const idx = serverSrc.indexOf(`const ${cacheName} = new WeakSet`);
    assert.ok(idx > 0 && idx < fetchIdx, `${cacheName} doit être déclaré au niveau module avant fetch()`);
  }

  // 2. Zéro CREATE TABLE inline dans executeGenerationAndPersist (remplacé par ensureConversationsSchema)
  const persistBlock = serverSrc.slice(
    serverSrc.indexOf('if (convId && !body.skipChatHistory)'),
    serverSrc.indexOf('// Table globale ai_generated_contents avec crédits')
  );
  assert.ok(persistBlock.includes('await ensureConversationsSchema(db);'));
  assert.ok(!persistBlock.includes('CREATE TABLE IF NOT EXISTS'));

  // 3. requireVerifiedAiUser + verifyWorkshopAdminAuth présents et branchés
  assert.ok(serverSrc.includes('const requireVerifiedAiUser = async'));
  assert.ok(serverSrc.includes('const verifyWorkshopAdminAuth = async'));
  assert.ok(serverSrc.includes('code: "AUTH_REQUIRED"'));
  assert.ok(serverSrc.includes('reclaimExpiredHeldReservations(db, targetUserId)'));

  // 4. Déduplication 2x docContent dans le chat Workers AI
  assert.ok(serverSrc.includes('const docAlreadyInSys ='));
  assert.ok(serverSrc.includes('const visionAlreadyInSys ='));

  // 5. studioCoder.ts utilise la signature 3 arguments de refundCreditReservation
  assert.ok(!studioSrc.includes('refundCreditReservation({'));

  // 6. api.ts ne double-déduit plus côté client après /api/ai/chat ou dans generateDirectAiCreation
  const workerChatBranchSlice = apiSrc.slice(
    apiSrc.indexOf("// Appel vers le Neurone d'Agent StudyCloud"),
    apiSrc.indexOf('export async function generateDirectAiCreation(')
  );
  const directStart = apiSrc.indexOf('export async function generateDirectAiCreation(');
  const directEnd = apiSrc.indexOf('\nexport ', directStart + 40);
  const directCreateSlice = apiSrc.slice(directStart, directEnd > directStart ? directEnd : directStart + 6000);
  assert.ok(workerChatBranchSlice.length > 500 && directCreateSlice.length > 500);
  assert.ok(!workerChatBranchSlice.includes('deductUserAiCredits('), 'La branche Worker /api/ai/chat ne doit plus double-facturer côté client');
  assert.ok(!directCreateSlice.includes('deductUserAiCredits('), 'generateDirectAiCreation ne doit plus double-facturer côté client');
});

// ============================================================================
// LOT 4 — FIABILITÉ ASYNC, REPRISE F5, ANTI-ÉCRASEMENT LOCALSTORAGE & TIMEOUTS
// ============================================================================

test('Lot 4 creationTelemetry (SQLite réel): cycle complet 4 étapes, échec async mettant à jour ai_creation_runs + ai_generated_contents et isolation WeakSet', async () => {
  const db1 = createRealSqliteD1Adapter();
  const db2 = createRealSqliteD1Adapter();

  // Étape 2/4 pendant exécution async
  await updateAsyncCreationStage({
    db: db1,
    creationId: 'crea_async_1',
    userId: 'u_student_1',
    conversationId: 'conv_1',
    toolType: 'questionnaire',
    title: 'Quiz Thermodynamique',
    stage: 2,
    customText: 'Étape 2/4 • Cartographie des notions clés...',
  });

  const runGenerating: any = db1.sqlite
    .prepare('SELECT status, stage, progress_percent, progress_text FROM ai_creation_runs WHERE id = ?')
    .get('crea_async_1');
  assert.equal(runGenerating.status, 'generating');
  assert.equal(runGenerating.stage, 2);
  assert.equal(runGenerating.progress_percent, 40);

  // Simulation d un crash async dans ctx.waitUntil -> mise à jour des DEUX tables (zéro spinner infini)
  const persistedErr = await upsertAiGeneratedContent({
    db: db1,
    id: 'crea_async_1',
    userId: 'u_student_1',
    conversationId: 'conv_1',
    toolType: 'questionnaire',
    title: 'Quiz Thermodynamique',
    contentObj: { status: 'failed', refunded: true, error: 'Génération interrompue (remboursée)' },
  });
  assert.equal(persistedErr, true);

  await recordAiCreationRun({
    db: db1,
    creationId: 'crea_async_1',
    userId: 'u_student_1',
    toolType: 'questionnaire',
    title: 'Quiz Thermodynamique',
    pole: 'pole1_evaluation',
    modelUsed: '@cf/google/gemma-4-26b-a4b-it',
    fanOutBranches: 1,
    surgicalRepairs: [],
    qaScore: 0,
    visionCacheHit: false,
    blueprintCacheHit: false,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    creditsDeducted: 0,
    latencyMs: 1200,
    status: 'insufficient_credits',
    progressText: 'Crédit insuffisant',
  });

  const runFailed: any = db1.sqlite
    .prepare('SELECT status, stage_key, progress_percent, progress_text FROM ai_creation_runs WHERE id = ?')
    .get('crea_async_1');
  assert.equal(runFailed.status, 'insufficient_credits');
  assert.equal(runFailed.stage_key, 'insufficient_credits');
  assert.equal(runFailed.progress_percent, 0);
  assert.equal(runFailed.progress_text, 'Crédit insuffisant');

  // Isolation WeakSet : une 2e instance SQLite vierge initialise bien ses tables sans être bloquée par db1
  const persistedDb2 = await upsertAiGeneratedContent({
    db: db2,
    id: 'crea_db2_1',
    userId: 'u_student_2',
    conversationId: 'conv_2',
    toolType: 'resume',
    title: 'Fiche Droit',
    contentObj: { status: 'ready', data: { overview: 'Synthese complete' } },
  });
  assert.equal(persistedDb2, true);
  const rowDb2: any = db2.sqlite.prepare('SELECT id, title FROM ai_generated_contents WHERE id = ?').get('crea_db2_1');
  assert.equal(rowDb2?.title, 'Fiche Droit');
});

test('Lot 4 Gardes statiques: async executeCreationApiCall, skipChatHistory découplé, bgPromise.catch -> ai_creation_runs, anti-écrasement convA->convB et timeouts fetch()', () => {
  const root = process.cwd();
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );
  const orSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'openrouterControl.ts'),
    'utf8'
  );
  const chatSrc = fs.readFileSync(path.join(root, 'src', 'components', 'AssistantChat.tsx'), 'utf8');
  const bgSrc = fs.readFileSync(path.join(root, 'src', 'services', 'aiBackgroundManager.ts'), 'utf8');
  const apiSrc = fs.readFileSync(path.join(root, 'src', 'services', 'api.ts'), 'utf8');

  // 1. server.ts : persistance création découplée de skipChatHistory + persistedToCloud retourné
  const skipBlockStart = serverSrc.indexOf('if (convId && !body.skipChatHistory)');
  const decoupledStart = serverSrc.indexOf('// 2. LOT 4 : Persistance création DÉCOUPLÉE de skipChatHistory');
  assert.ok(skipBlockStart > 0 && decoupledStart > skipBlockStart);
  const chatOnlyBlock = serverSrc.slice(skipBlockStart, decoupledStart);
  assert.ok(!chatOnlyBlock.includes('upsertAiGeneratedContent'), 'upsertAiGeneratedContent ne doit plus dépendre de !body.skipChatHistory');
  assert.ok(serverSrc.includes('persistedToCloud: Boolean(returnedPersistedToCloud)'));

  // 2. server.ts : bgPromise.catch met à jour ai_generated_contents ET ai_creation_runs
  const bgCatchSlice = serverSrc.slice(
    serverSrc.indexOf('const bgPromise = executeGenerationAndPersist().catch('),
    serverSrc.indexOf('if (ctx && typeof (ctx as any).waitUntil === "function")')
  );
  assert.ok(bgCatchSlice.includes('upsertAiGeneratedContent('), 'bgPromise.catch doit mettre à jour ai_generated_contents');
  assert.ok(bgCatchSlice.includes('recordAiCreationRun('), 'bgPromise.catch doit mettre à jour ai_creation_runs');

  // 3. Zéro appel fetch() LLM non borné par AbortController/fetchWithTimeout dans server.ts et openrouterControl.ts
  assert.ok(serverSrc.includes('async function fetchWithTimeout('));
  assert.ok(orSrc.includes('Timeout OpenRouter (55s)'));
  assert.ok(orSrc.includes('telemetryCtrl.signal'));

  // 4. AssistantChat.tsx : executeCreationApiCall gère async:true / status:'generating' AVANT hasRealCreationData
  const execStart = chatSrc.indexOf('const executeCreationApiCall = async');
  const asyncGuardIdx = chatSrc.indexOf("if ((aiResult as any)?.async === true || (aiResult as any)?.status === 'generating')", execStart);
  const realDataCheckIdx = chatSrc.indexOf('if (!finalContent || !hasRealCreationData(normType, finalContent))', execStart);
  assert.ok(asyncGuardIdx > execStart && realDataCheckIdx > asyncGuardIdx, 'executeCreationApiCall doit gérer le mode async avant de valider finalContent');

  // 5. AssistantChat.tsx : garde anti-écrasement inter-conversations (messagesOwnerConvIdRef) + isolation handleReady + déduplication D1
  assert.ok(chatSrc.includes('const messagesOwnerConvIdRef = useRef<string>(currentConversationId);'));
  assert.ok(chatSrc.includes('messagesOwnerConvIdRef.current === currentConversationId'));
  assert.ok(chatSrc.includes("messagesOwnerConvIdRef.current = '';"));
  assert.ok(chatSrc.includes('const serverAlreadyPersisted = Boolean((aiResult as any)?.persistedToCloud);'));
  assert.ok(chatSrc.includes('const alreadyPersisted = Boolean((creation as any)?.persistedToCloud);'));
  assert.ok(chatSrc.includes('if (targetConvId === currentConversationIdRef.current)'));

  // 6. aiBackgroundManager.ts & api.ts : reprise F5 autonome + /api/ai/creation-status + déduplication D1
  assert.ok(apiSrc.includes('async getAiCreationStatus(creationId: string)'));
  assert.ok(apiSrc.includes('persistedToCloud: Boolean(data.persistedToCloud)'));
  assert.ok(bgSrc.includes('cloudDispatched?: boolean;'));
  assert.ok(bgSrc.includes('StudyCloudAPI.getAiCreationStatus(task.creationId)'));
  assert.ok(bgSrc.includes('!resultCreation.persistedToCloud'));
  assert.ok(bgSrc.includes('aiBackgroundManager.processNextInQueue();'));
});
