import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildDocumentParts,
  resolveProgressiveCreationSlice,
  recordProgressiveCreationCoverage,
  extractGeneratedConceptSummaries,
  MAX_QCM_VF_QUESTIONS,
} from '../cloudflare-os/packages/workshop-backend/src/creations/progressiveCoverage.ts';
import { validateAndFormatCreation } from '../cloudflare-os/packages/workshop-backend/src/creations/validator.ts';
import {
  normalizeAndRebalanceCreation,
  runDeterministicQaAudit,
} from '../cloudflare-os/packages/workshop-backend/src/creations/deterministicQa.ts';
import { shouldUseSpecializedPole } from '../cloudflare-os/packages/workshop-backend/src/creations/specializedPoles.ts';
import { resolveOpenRouterApiKey } from '../cloudflare-os/packages/workshop-backend/src/openrouterControl.ts';
import { refundHeldReservationByCreationId } from '../cloudflare-os/packages/workshop-backend/src/billing/atomicCredits.ts';

function createMockCoverageD1() {
  const rows = new Map<string, any>();
  return {
    rows,
    prepare(sql: string) {
      const bound: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bound.push(...args);
          return stmt;
        },
        async run() {
          if (/INSERT INTO ai_document_section_coverage/i.test(sql)) {
            const [
              coverage_key,
              user_id,
              doc_fingerprint,
              tool_type,
              doc_name,
              total_parts,
              covered_parts_json,
              used_styles_json,
              covered_concepts_json,
              generations_count,
              updated_at,
            ] = bound;
            rows.set(coverage_key, {
              coverage_key,
              user_id,
              doc_fingerprint,
              tool_type,
              doc_name,
              total_parts,
              covered_parts_json,
              used_styles_json,
              covered_concepts_json,
              generations_count,
              updated_at,
            });
          }
          return { success: true, meta: { changes: 1 } };
        },
        async first() {
          if (/FROM ai_document_section_coverage/i.test(sql)) {
            const [coverage_key, user_id] = bound;
            const found = rows.get(coverage_key);
            if (found && found.user_id === user_id) return found;
            return null;
          }
          return null;
        },
      };
      return stmt;
    },
  };
}

function createMockRefundD1() {
  const reservations = new Map<string, any>([
    [
      'resv_stale_1',
      {
        reservation_id: 'resv_stale_1',
        user_id: 'user_alice',
        creation_id: 'crea_stale_1',
        held_credits: 0.35,
        held_from_gift: 0.25,
        held_from_purchased: 0.1,
        status: 'held',
      },
    ],
  ]);
  const balances = new Map<string, { gift: number; paid: number }>([
    ['user_alice', { gift: 10.0, paid: 5.0 }],
  ]);

  return {
    reservations,
    balances,
    prepare(sql: string) {
      const bound: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bound.push(...args);
          return stmt;
        },
        async first() {
          if (/FROM ai_credit_reservations/i.test(sql)) {
            const [creationId, userId] = bound;
            for (const r of reservations.values()) {
              if (r.creation_id === creationId && r.user_id === userId && r.status === 'held') {
                return r;
              }
            }
          }
          return null;
        },
        async run() {
          if (/UPDATE ai_credit_reservations/i.test(sql)) {
            const [_reason, _ts, resvId, userId] = bound;
            const r = reservations.get(resvId);
            if (r && r.user_id === userId && r.status === 'held') {
              r.status = 'refunded';
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          if (/UPDATE user_ai_credits/i.test(sql)) {
            const heldGift = Number(bound[0] || 0);
            const heldPaid = Number(bound[1] || 0);
            const uid = String(bound[bound.length - 1] || '');
            const b = balances.get(uid);
            if (b) {
              b.gift = Math.round((b.gift + heldGift) * 100) / 100;
              b.paid = Math.round((b.paid + heldPaid) * 100) / 100;
            }
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
}

function buildMultiPageCourse(pages = 12): string {
  const blocks: string[] = [];
  for (let p = 1; p <= pages; p++) {
    blocks.push(
      `[--- Page ${p} / ${pages} ---]\nChapitre ${p} : Comportement du circuit triphasé déséquilibré (partie ${p}). ` +
        `Analyse des impédances Z1, Z2, Z3, déplacement du point neutre VN et courants de phase I1, I2, I3 pour la page ${p}. ` +
        `Démonstration vectorielle et exercices numériques détaillés de la page ${p}. `.repeat(32)
    );
  }
  return blocks.join('\n\n');
}

test('buildDocumentParts découpe un long PDF en parties équilibrées et garde un document court en 1 partie', () => {
  const shortDoc = '--- PAGE 1 ---\nIntroduction au circuit triphasé équilibré et loi des mailles. '.repeat(20);
  const shortParts = buildDocumentParts(shortDoc, 'Cours_Court.pdf');
  assert.equal(shortParts.length, 1);
  assert.equal(shortParts[0].partIndex, 1);
  assert.equal(shortParts[0].totalParts, 1);

  const longDoc = buildMultiPageCourse(12);
  const longParts = buildDocumentParts(longDoc, 'Triphase_Complet.pdf');
  assert.ok(longParts.length >= 3 && longParts.length <= 6, `Attendu 3..6 parties, reçu ${longParts.length}`);
  assert.ok(longParts[0].label.includes('Pages'), `Label attendu avec Pages, reçu: ${longParts[0].label}`);
  assert.ok(longParts[0].pageNumbers.includes(1));
  assert.ok(longParts[longParts.length - 1].pageNumbers.includes(12));
});

test('resolveProgressiveCreationSlice + recordProgressiveCreationCoverage : progression Partie 1->2->3->Transversale, formats variés, anti-doublon et isolation user_id', async () => {
  const db = createMockCoverageD1();
  const longDoc = buildMultiPageCourse(12);
  const totalParts = buildDocumentParts(longDoc, 'Triphase.pdf').length;
  assert.ok(totalParts >= 3);

  // Création #1 (User A) -> Partie 1, style fondamentaux
  const s1 = await resolveProgressiveCreationSlice({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    fullDocText: longDoc,
    userPrompt: 'Crée un QCM',
  });
  assert.ok(s1 && s1.active);
  assert.equal(s1.coverageMeta.partIndex, 1);
  assert.equal(s1.coverageMeta.totalParts, totalParts);
  assert.equal(s1.coverageMeta.styleId, 'fondamentaux');
  assert.equal(s1.coverageMeta.maxQuestions, MAX_QCM_VF_QUESTIONS);
  assert.equal(MAX_QCM_VF_QUESTIONS, 12);
  assert.equal(s1.coverageMeta.nextPartIndex, 2);
  assert.equal(s1.coverageMeta.hasMoreParts, true);

  const c1Summaries = extractGeneratedConceptSummaries('questionnaire', {
    questions: [
      { question: 'Quelle est la formule du courant neutre IN en régime déséquilibré ?' },
      { question: 'Pourquoi le neutre se déplace-t-il en cas de coupure ?' },
    ],
  });
  await recordProgressiveCreationCoverage({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    coverageMeta: s1.coverageMeta,
    generatedConcepts: c1Summaries,
  });

  // Création #2 (User A) -> Partie 2 automatiquement, style cas_calculs, mémoire anti-doublon injectée
  const s2 = await resolveProgressiveCreationSlice({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    fullDocText: longDoc,
    userPrompt: 'Crée un autre QCM',
  });
  assert.ok(s2 && s2.active);
  assert.equal(s2.coverageMeta.partIndex, 2);
  assert.equal(s2.coverageMeta.styleId, 'cas_calculs');
  assert.ok(s2.promptDirective.includes('formule du courant neutre'), 'Mémoire anti-doublon manquante dans le prompt');

  await recordProgressiveCreationCoverage({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    coverageMeta: s2.coverageMeta,
    generatedConcepts: ['Calcul du courant neutre pour Z1=5 Ohm'],
  });

  // Création #3 (User A) -> Partie 3 automatiquement, style pieges_comparaisons
  const s3 = await resolveProgressiveCreationSlice({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    fullDocText: longDoc,
    userPrompt: 'Encore un QCM',
  });
  assert.ok(s3 && s3.active);
  assert.equal(s3.coverageMeta.partIndex, 3);
  assert.equal(s3.coverageMeta.styleId, 'pieges_comparaisons');

  // Isolation stricte inter-utilisateurs : User B sur le même document repart à Partie 1 sans aucune donnée de User A !
  const sUserB = await resolveProgressiveCreationSlice({
    db,
    userId: 'user_B',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    fullDocText: longDoc,
    userPrompt: 'Crée un QCM',
  });
  assert.ok(sUserB && sUserB.active);
  assert.equal(sUserB.coverageMeta.partIndex, 1);
  assert.equal(sUserB.coverageMeta.styleId, 'fondamentaux');
  assert.equal(sUserB.previousConcepts.length, 0);
  assert.ok(!sUserB.promptDirective.includes('formule du courant neutre'));

  // Sélection explicite d'une partie précise via requestedPartIndex
  const sExplicit = await resolveProgressiveCreationSlice({
    db,
    userId: 'user_A',
    docFingerprint: 'fp_triphase_001',
    toolType: 'questionnaire',
    docName: 'Triphase.pdf',
    fullDocText: longDoc,
    userPrompt: 'QCM',
    requestedPartIndex: 1,
  });
  assert.ok(sExplicit && sExplicit.coverageMeta.partIndex === 1);
});

test('Plafond strict de 12 questions max pour QCM et Vrai/Faux + activation du Pôle 1 rapide', () => {
  assert.equal(shouldUseSpecializedPole('questionnaire'), true);
  assert.equal(shouldUseSpecializedPole('questionnaire-test'), true);
  assert.equal(shouldUseSpecializedPole('vrai-ou-faux'), true);
  assert.equal(shouldUseSpecializedPole('vrai-ou-faux-test'), true);
  assert.equal(shouldUseSpecializedPole('carte-memoire'), true);

  const raw18Qcm = {
    decision: 'creation',
    creation_type: 'questionnaire',
    creation_title: 'Quiz Triphasé',
    creation_data: {
      title: 'Quiz Triphasé',
      questions: Array.from({ length: 18 }, (_, i) => ({
        id: `q_${i + 1}`,
        question: `Question triphasée numéro ${i + 1} sur le neutre ?`,
        options: ['Option alpha', 'Option beta', 'Option gamma', 'Option delta'],
        correct_index: 0,
        explanation: 'Explication pédagogique détaillée sur le comportement du circuit triphasé.',
      })),
    },
  };
  const validatedQcm = validateAndFormatCreation(JSON.stringify(raw18Qcm), 'questionnaire', 'Triphase.pdf');
  assert.equal(validatedQcm.creation_data.questions.length, 12);

  const normalizedQcm = normalizeAndRebalanceCreation('questionnaire', validatedQcm.creation_data, 'Quiz');
  assert.equal(normalizedQcm.data.questions.length, 12);
  const distinctIdx = new Set(normalizedQcm.data.questions.map((q: any) => q.correctIndex));
  assert.ok(distinctIdx.size >= 2, 'Les bonnes réponses doivent être réparties entre plusieurs positions');
  const qaQcm = runDeterministicQaAudit({ creationType: 'questionnaire', data: normalizedQcm.data, isScientificOrMath: true });
  assert.equal(qaQcm.passed, true);

  const raw18Vf = {
    decision: 'creation',
    creation_type: 'vrai-ou-faux',
    creation_title: 'Vrai ou Faux Triphasé',
    creation_data: {
      title: 'Vrai ou Faux Triphasé',
      affirmations: Array.from({ length: 18 }, (_, i) => ({
        id: i + 1,
        statement: `Affirmation triphasée numéro ${i + 1} sur la coupure du neutre.`,
        is_true: i % 2 === 0,
        explanation: 'Justification physique rigoureuse du comportement en régime déséquilibré.',
      })),
    },
  };
  const validatedVf = validateAndFormatCreation(JSON.stringify(raw18Vf), 'vrai-ou-faux', 'Triphase.pdf');
  assert.equal(validatedVf.creation_data.affirmations.length, 12);
});

test('resolveOpenRouterApiKey récupère proprement une clé sk-or-v1 collée dans secret_env_name', () => {
  const fakeKey = ['sk', 'or', 'v1', 'unit_test_dummy_token_placeholder_only'].join('-');
  const resolved = resolveOpenRouterApiKey({}, fakeKey, []);
  assert.equal(resolved.apiKey, fakeKey);
  assert.equal(resolved.secretNameUsed, 'D1_OPENROUTER_KEY');
});

test('refundHeldReservationByCreationId rembourse atomiquement et de manière idempotente une réservation stale', async () => {
  const mockDb = createMockRefundD1();
  const first = await refundHeldReservationByCreationId(mockDb, 'user_alice', 'crea_stale_1', 'stale_generation_timeout');
  assert.equal(first.refunded, true);
  assert.equal(first.refundedCredits, 0.35);
  assert.deepEqual(mockDb.balances.get('user_alice'), { gift: 10.25, paid: 5.1 });

  // 2e appel identique -> 0 double remboursement !
  const second = await refundHeldReservationByCreationId(mockDb, 'user_alice', 'crea_stale_1', 'stale_generation_timeout');
  assert.equal(second.refunded, false);
  assert.equal(second.refundedCredits, 0);
  assert.deepEqual(mockDb.balances.get('user_alice'), { gift: 10.25, paid: 5.1 });
});

test('Gardes statiques : Vision R2 parallèle + cache D1 + budgets temps + remboursement stale + UI CoverageProgressBar', () => {
  const root = process.cwd();
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );
  assert.ok(serverSrc.includes('resolveProgressiveCreationSlice'), 'server.ts doit appeler resolveProgressiveCreationSlice');
  assert.ok(serverSrc.includes('recordProgressiveCreationCoverage'), 'server.ts doit enregistrer la progression par partie');
  assert.ok(serverSrc.includes('parallelVisualTasks'), 'La lecture Vision R2 doit être exécutée en parallèle');
  assert.ok(serverSrc.includes('const llmPhaseStartedAt = Date.now()'), 'server.ts doit isoler le budget temps LLM');
  assert.ok(serverSrc.includes('refundHeldReservationByCreationId'), '/api/ai/creation-status doit rembourser les réservations stale');

  const uiModules = [
    'src/components/ai-creations/Questionnaire.tsx',
    'src/components/ai-creations/QuestionnaireTest.tsx',
    'src/components/ai-creations/VraiOuFaux.tsx',
    'src/components/ai-creations/VraiOuFauxTest.tsx',
    'src/components/ai-creations/CarteMemoire.tsx',
  ];
  for (const rel of uiModules) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(src.includes('<CoverageProgressBar'), `${rel} doit afficher CoverageProgressBar`);
  }

  const rightMenuSrc = fs.readFileSync(path.join(root, 'src/components/RightMenu.tsx'), 'utf8');
  assert.ok(
    rightMenuSrc.includes('studycloud-launch-next-creation-part'),
    'RightMenu.tsx doit écouter studycloud-launch-next-creation-part'
  );
});
