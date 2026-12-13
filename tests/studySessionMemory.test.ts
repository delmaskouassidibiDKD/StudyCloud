import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
