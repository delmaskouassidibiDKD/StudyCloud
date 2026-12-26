import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseDocumentIntoSections,
  buildDocumentOutline,
  searchSectionsBm25,
  extractUserScopeFocus,
  partitionSectionsIntoBatches,
} from '../dkd-studio-sandbox/src/documentSectionEngine';
import {
  computeSha256DocumentFingerprint,
  getCachedDocumentIngestion,
  saveDocumentVisionOcrCache,
} from '../cloudflare-os/packages/workshop-backend/src/creations/documentIngestionCache';

test('1. Multi-formats : parseDocumentIntoSections découpe proprement PDF, Word, PowerPoint, Excel et Markdown', () => {
  // PDF avec schémas
  const pdfText = [
    '\n[--- Page 1 / 4 ---]\nIntroduction à la biologie cellulaire et organisation générale.\n',
    '\n[--- Page 2 / 4 | Schéma/Visuel ---]\nLa mitose comporte quatre phases : prophase, métaphase, anaphase, télophase.\n',
    '\n[--- Page 3 / 4 ---]\nLa reproduction sexuée repose sur la méiose et la fécondation des gamètes.\n',
    '\n[--- Page 4 / 4 | Schéma/Visuel ---]\nCycle de développement et brassage génétique interchromosomique.\n',
  ].join('');
  const pdfSections = parseDocumentIntoSections(pdfText, 'biologie.pdf');
  assert.equal(pdfSections.length, 4);
  assert.equal(pdfSections[0].unitType, 'page');
  assert.equal(pdfSections[1].pageNumber, 2);
  assert.equal(pdfSections[1].hasVisual, true);
  assert.equal(pdfSections[2].hasVisual, false);

  // Word avec titres structurés
  const wordText = [
    '\n[--- Section 1 : Cadre juridique des contrats ---]\nLe contrat est un accord de volontés entre deux ou plusieurs personnes.\n',
    '\n[--- Section 2 : Nullité et résiliation ---]\nLa nullité sanctionne un vice de formation du contrat.\n',
  ].join('');
  const wordSections = parseDocumentIntoSections(wordText, 'droit.docx');
  assert.equal(wordSections.length, 2);
  assert.equal(wordSections[0].unitType, 'section');
  assert.match(wordSections[0].title, /Cadre juridique/i);

  // PowerPoint avec diapos & visuels
  const pptText = [
    '\n[--- Diapositive 1 / 3 ---]\nArchitecture Réseaux TCP/IP\n',
    '\n[--- Diapositive 2 / 3 | Schéma/Visuel ---]\nModèle OSI à 7 couches et encapsulation des trames\n',
    '\n[--- Diapositive 3 / 3 ---]\nProtocoles de routage OSPF et BGP\n',
  ].join('');
  const pptSections = parseDocumentIntoSections(pptText, 'reseaux.pptx');
  assert.equal(pptSections.length, 3);
  assert.equal(pptSections[1].unitType, 'slide');
  assert.equal(pptSections[1].pageNumber, 2);
  assert.equal(pptSections[1].hasVisual, true);

  // Excel multi-feuilles
  const excelText = [
    '\n[--- Feuille Excel 1/2 : "Ventes 2026" ---]\nMois,CA\nJanvier,150000\n',
    '\n[--- Feuille Excel 2/2 : "Bilan" ---]\nPoste,Montant\nActif,850000\n',
  ].join('');
  const excelSections = parseDocumentIntoSections(excelText, 'compta.xlsx');
  assert.equal(excelSections.length, 2);
  assert.equal(excelSections[1].unitType, 'sheet');
  assert.match(excelSections[1].title, /Bilan/i);

  // Sommaire compact
  const outline = buildDocumentOutline(pdfSections);
  assert.match(outline, /\[p\. 2\].*\[Schéma\/Visuel\]/);
});

test('2. Recherche BM25 et ciblage précis par pages, diapositives, feuille Excel, partie thématique ou schéma', () => {
  const bigCourse = Array.from({ length: 30 }, (_, idx) => {
    const p = idx + 1;
    if (p === 12) {
      return `\n[--- Page 12 / 30 ---]\nPartie sur la reproduction sexuée : gamétogenèse, spermatogenèse et ovogenèse chez les mammifères.\n`;
    }
    if (p === 13) {
      return `\n[--- Page 13 / 30 | Schéma/Visuel ---]\nSuite de la reproduction humaine : fécondation, nidation et régulation hormonale (LH, FSH, œstrogènes).\n`;
    }
    if (p === 14) {
      return `\n[--- Page 14 / 30 | Schéma/Visuel ---]\nSchéma de l'appareil reproducteur et rétrocontrôle hypothalamo-hypophysaire.\n`;
    }
    return `\n[--- Page ${p} / 30 ---]\nChapitre ${p} sur le métabolisme énergétique, la respiration cellulaire et la photosynthèse.\n`;
  }).join('');

  const sections = parseDocumentIntoSections(bigCourse, 'svt_complet.pdf');

  // Plage de pages explicite
  const pageRange = extractUserScopeFocus('Fais-moi un résumé des pages 12 à 14', sections);
  assert.equal(pageRange.scoped, true);
  assert.equal(pageRange.scopeKind, 'page_range');
  assert.deepEqual(
    pageRange.matchedSections.map((s) => s.pageNumber),
    [12, 13, 14]
  );

  // Partie thématique (sans numéro de page)
  const topicScope = extractUserScopeFocus('Crée un QCM sur la partie reproduction humaine', sections);
  assert.equal(topicScope.scoped, true);
  assert.equal(topicScope.scopeKind, 'topic_part');
  assert.ok(topicScope.matchedSections.some((s) => s.pageNumber === 12 || s.pageNumber === 13));
  assert.ok(!topicScope.matchedSections.some((s) => s.pageNumber === 28));

  // Demande d'explication d'un schéma sur une page donnée
  const visualReq = extractUserScopeFocus('Explique-moi le schéma de la page 14', sections);
  assert.equal(visualReq.scoped, true);
  assert.equal(visualReq.wantsVisualInspection, true);
  assert.equal(visualReq.requestedVisualPageNumber, 14);

  // BM25 retrouve immédiatement les pages reproduction en tête
  const bm25 = searchSectionsBm25(sections, 'reproduction hormonale fécondation', 3);
  assert.ok(bm25.length > 0);
  assert.ok(bm25[0].section.pageNumber === 13 || bm25[0].section.pageNumber === 12);
});

test('3. Map-Reduce : partitionSectionsIntoBatches couvre 100 % d un cours de 100 pages sans sauter le milieu', () => {
  const hundredPages = Array.from({ length: 100 }, (_, i) => {
    const p = i + 1;
    const filler = `Contenu détaillé de la page ${p} sur l'électrotechnique industrielle, les machines synchrones et transformateurs triphasés. `.repeat(10);
    return `\n[--- Page ${p} / 100 ---]\n${filler}\n`;
  }).join('');

  const sections = parseDocumentIntoSections(hundredPages, 'electrotech_100p.pdf');
  assert.equal(sections.length, 100);

  const batches = partitionSectionsIntoBatches(sections, 4, 35_000);
  assert.ok(batches.length >= 2 && batches.length <= 4);

  const combinedBatches = batches.map((b) => b.text).join('\n');
  // Vérifier que le début (p.1), le MILIEU (p.50) et la fin (p.100) sont TOUS couverts !
  assert.ok(combinedBatches.includes('Page 1'), 'Page 1 manquante');
  assert.ok(combinedBatches.includes('Page 50'), 'Page 50 (milieu) manquante');
  assert.ok(combinedBatches.includes('Page 100'), 'Page 100 manquante');
});

test('4. Sécurité & Isolation stricte par compte : aucune donnée OCR/Blueprint ne peut fuiter entre deux comptes', async () => {
  const sameDoc = 'Cours confidentiel sur le calcul des structures métalliques et résistance des matériaux selon Eurocode 3. '.repeat(5);

  // Compte anonyme / non authentifié -> jamais de fingerprint partagé
  const fpAnon = await computeSha256DocumentFingerprint({ userId: '', docContent: sameDoc });
  const fpDefault = await computeSha256DocumentFingerprint({ userId: 'default-user', docContent: sameDoc });
  assert.equal(fpAnon, '');
  assert.equal(fpDefault, '');

  // Deux comptes distincts sur le MÊME document -> 2 empreintes cryptographiques distinctes
  const fpA = await computeSha256DocumentFingerprint({ userId: 'user-compte-A', docContent: sameDoc });
  const fpB = await computeSha256DocumentFingerprint({ userId: 'user-compte-B', docContent: sameDoc });
  assert.ok(fpA.startsWith('sha256_'));
  assert.ok(fpB.startsWith('sha256_'));
  assert.notEqual(fpA, fpB);

  // Même si un attaquant devinait fpA et le demandait depuis le compte B, getCachedDocumentIngestion DOIT bloquer !
  const rows = new Map<string, any>();
  const mockDb: any = {
    prepare(sql: string) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      const stmt: any = {
        args: [] as any[],
        bind(...p: any[]) {
          stmt.args = p;
          return stmt;
        },
        async run() {
          if (norm.startsWith('INSERT INTO ai_document_ingestions')) {
            const [fp, owner, docName, docLen, visionText, createdAt, updatedAt] = stmt.args;
            rows.set(fp, {
              fingerprint: fp,
              owner_user_id: owner,
              doc_name: docName,
              doc_char_len: docLen,
              vision_ocr_text: visionText,
              blueprint_json: '',
              discipline: '',
              is_scientific_or_math: 0,
              hit_count: 0,
              saved_vision_calls: 0,
              created_at: createdAt,
              updated_at: updatedAt,
            });
          }
          return { success: true };
        },
        async first() {
          if (norm.includes('FROM ai_document_ingestions WHERE fingerprint = ?')) {
            return rows.get(stmt.args[0]) || null;
          }
          return null;
        },
      };
      return stmt;
    },
  };

  await saveDocumentVisionOcrCache({
    db: mockDb,
    fingerprint: fpA,
    userId: 'user-compte-A',
    docName: 'secret_A.pdf',
    docCharLen: sameDoc.length,
    visionOcrText: 'Contenu privé extrait visuellement uniquement pour le compte A.',
  });

  // Lecture légitime par le compte A -> autorisée
  const hitA = await getCachedDocumentIngestion(mockDb, fpA, 'user-compte-A');
  assert.ok(hitA);
  assert.match(hitA!.vision_ocr_text, /compte A/);

  // Tentative de lecture par le compte B -> STRICTEMENT BLOQUÉE (null)
  const leakB = await getCachedDocumentIngestion(mockDb, fpA, 'user-compte-B');
  assert.equal(leakB, null);
});

test('5. Gardes statiques Lot 2 : outils Yeux & Bras, isolation R2 par userId et extraction multi-formats complète', () => {
  const root = process.cwd();
  const extractorSrc = fs.readFileSync(path.join(root, 'src', 'services', 'documentTextExtractor.ts'), 'utf8');
  const agentSrc = fs.readFileSync(path.join(root, 'dkd-studio-sandbox', 'src', 'creationAgent.ts'), 'utf8');
  const bpSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'creations', 'documentBlueprint.ts'),
    'utf8'
  );
  const serverSrc = fs.readFileSync(
    path.join(root, 'cloudflare-os', 'packages', 'workshop-backend', 'src', 'server.ts'),
    'utf8'
  );

  // Extracteur multi-formats (PDF 200p, Word mammoth.convertToHtml, PPTX _rels, Excel 20 feuilles)
  assert.ok(extractorSrc.includes('Math.min(pdf.numPages, 200)'));
  assert.ok(extractorSrc.includes('mammoth.convertToHtml'));
  assert.ok(extractorSrc.includes('ppt/slides/_rels/slide'));
  assert.ok(extractorSrc.includes('workbook.SheetNames.slice(0, 20)'));

  // Outils Yeux & Bras + coffre-fort visuel R2 isolé par compte dans CreationAgent
  assert.ok(agentSrc.includes('get_document_outline: tool('));
  assert.ok(agentSrc.includes('read_document_pages: tool('));
  assert.ok(agentSrc.includes('inspect_visual_page: tool('));
  assert.ok(agentSrc.includes('users/${safeOwner}/creation-visuals/'));
  assert.ok(agentSrc.includes('if (!chosen.r2Key.startsWith(safeOwnerPrefix))'));

  // Map-Reduce 100 % couverture + isolation stricte user_id dans Blueprint et server.ts
  assert.ok(bpSrc.includes('partitionSectionsIntoBatches'));
  assert.ok(bpSrc.includes('WHERE blueprint_key = ? AND user_id = ?'));
  assert.ok(serverSrc.includes('extractUserScopeFocus'));
  assert.ok(serverSrc.includes('getCachedDocumentIngestion(db, docFingerprint, userId)'));
});
