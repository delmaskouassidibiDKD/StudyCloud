import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createMediaSignedToken,
  verifyMediaSignedToken,
  stripMediaTokenFromUrl,
  appendSignedMediaToken,
  extractResourceFromMediaUrl,
  isPublicStorageKey,
  sanitizeCloudFileId,
  validateStorageUploadKeyForUser,
  assertUserOwnsR2Key,
  isForbiddenRenameExtension,
  detectForbiddenUploadStrict,
  safeInlineJson,
  applyHardenedMediaHeaders,
  isSafeRasterImageMime,
} from '../worker/src/cloudMediaSecurity';
import {
  resolveFileExtension,
  resolveUnifiedMediaKind,
  getDocumentTheme,
  isThumbnailOnlyUrl,
  resolveRealFileUrl,
  resolveDownloadableFileUrl,
  CLOUD_GRID,
  CLOUD_CARD,
} from '../src/utils/fileTypeTheme';

const TEST_SECRET = 'studycloud-test-hmac-secret-2026-very-strong-key';
const ROOT = path.resolve(process.cwd());

test('1. HMAC signed media tokens: create, verify, bind resource, expiration, tamper & secure vault flag', async () => {
  const token = await createMediaSignedToken(TEST_SECRET, {
    uid: 'user_alice',
    res: 'user_alice/documents/cours-1.pdf',
    ttlSec: 300,
  });
  assert.ok(token.includes('.'), 'Token must have payload.sig format');

  // Valid resource match
  const verified = await verifyMediaSignedToken(TEST_SECRET, token, ['user_alice/documents/cours-1.pdf']);
  assert.ok(verified);
  assert.equal(verified?.u, 'user_alice');

  // Wrong resource rejected (anti-IDOR)
  const wrongRes = await verifyMediaSignedToken(TEST_SECRET, token, ['user_bob/documents/secret.pdf']);
  assert.equal(wrongRes, null);

  // Tampered signature rejected
  const tampered = token.slice(0, -3) + 'AAA';
  const tamperedRes = await verifyMediaSignedToken(TEST_SECRET, tampered, ['user_alice/documents/cours-1.pdf']);
  assert.equal(tamperedRes, null);

  // Expired token rejected
  const expiredRes = await verifyMediaSignedToken(
    TEST_SECRET,
    token,
    ['user_alice/documents/cours-1.pdf'],
    { nowSec: Math.floor(Date.now() / 1000) + 9999 }
  );
  assert.equal(expiredRes, null);

  // Non-secure token rejected when requireSecure is true
  const nonSecForVault = await verifyMediaSignedToken(
    TEST_SECRET,
    token,
    ['user_alice/documents/cours-1.pdf'],
    { requireSecure: true }
  );
  assert.equal(nonSecForVault, null);

  // Secure token accepted when requireSecure is true
  const secToken = await createMediaSignedToken(TEST_SECRET, {
    uid: 'user_alice',
    res: 'user_alice/secure/vault-1.pdf',
    sec: true,
    ttlSec: 300,
  });
  const secVerified = await verifyMediaSignedToken(
    TEST_SECRET,
    secToken,
    ['user_alice/secure/vault-1.pdf'],
    { requireSecure: true }
  );
  assert.ok(secVerified);
  assert.equal(secVerified?.s, 1);
});

test('2. URL media token append/strip/extract helpers preserve canonical D1 URLs', () => {
  const raw = 'https://api.studycloud.test/api/cloud/file/documents/user_1%2Ffile.pdf';
  const signed = appendSignedMediaToken(raw, 'abc.def');
  assert.ok(signed.includes('st=abc.def'));
  assert.equal(stripMediaTokenFromUrl(signed), raw);
  assert.equal(extractResourceFromMediaUrl(signed), 'user_1/file.pdf');
  assert.equal(appendSignedMediaToken('https://example.com/unrelated', 'abc.def'), 'https://example.com/unrelated');
  assert.equal(isPublicStorageKey('avatars/user_1/a.jpg'), true);
  assert.equal(isPublicStorageKey('user_1/documents/private.pdf'), false);
});

test('3. Path traversal & R2 tenant isolation guards', () => {
  assert.equal(sanitizeCloudFileId('doc-123_ok.pdf'), 'doc-123_ok.pdf');
  assert.equal(sanitizeCloudFileId('../etc/passwd'), '');
  assert.equal(sanitizeCloudFileId('foo/bar'), '');
  assert.equal(sanitizeCloudFileId('foo\\bar'), '');
  assert.equal(sanitizeCloudFileId('abc\0def'), '');

  assert.equal(validateStorageUploadKeyForUser('user_alice/docs/a.pdf', 'user_alice').ok, true);
  assert.equal(validateStorageUploadKeyForUser('avatars/user_alice/p.jpg', 'user_alice').ok, true);
  assert.equal(validateStorageUploadKeyForUser('user_bob/docs/a.pdf', 'user_alice').ok, false);
  assert.equal(validateStorageUploadKeyForUser('payment-methods/hack.png', 'user_alice').ok, false);
  assert.equal(validateStorageUploadKeyForUser('user_alice/../user_bob/a.pdf', 'user_alice').ok, false);
});

test('4. Strict upload validation: blocks macros, XML, disguised HTML/SVG, deep SVG XSS; allows authentic Office ZIP & clean SVG', () => {
  const enc = (s: string) => new TextEncoder().encode(s).buffer;

  // Macro Office documents blocked
  assert.equal(detectForbiddenUploadStrict('budget.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12', enc('PK\x03\x04')).blocked, true);
  assert.equal(detectForbiddenUploadStrict('contrat.docm', 'application/octet-stream', enc('PK\x03\x04')).blocked, true);
  assert.equal(detectForbiddenUploadStrict('slides.pptm', 'application/octet-stream', enc('PK\x03\x04')).blocked, true);

  // XML / HTML / JS / EXE blocked
  assert.equal(detectForbiddenUploadStrict('feed.xml', 'application/xml', enc('<root/>')).blocked, true);
  assert.equal(detectForbiddenUploadStrict('page.html', 'text/html', enc('<html><body>x</body></html>')).blocked, true);
  assert.equal(detectForbiddenUploadStrict('app.exe', 'application/octet-stream', new Uint8Array([0x4d, 0x5a, 0x90, 0x00]).buffer).blocked, true);

  // Disguised HTML renamed to .docx (no ZIP magic) blocked
  assert.equal(detectForbiddenUploadStrict('fake.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', enc('<html><script>alert(1)</script></html>')).blocked, true);

  // Authentic .docx with ZIP magic (PK\x03\x04) allowed
  const validDocxBuf = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]).buffer;
  assert.equal(detectForbiddenUploadStrict('rapport.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', validDocxBuf).blocked, false);

  // Disguised HTML renamed to .png blocked
  assert.equal(detectForbiddenUploadStrict('photo.png', 'image/png', enc('<!DOCTYPE html><script>alert(1)</script>')).blocked, true);

  // Deep SVG XSS past 32 KB (previously missed!) is now blocked
  const padding = ' '.repeat(40 * 1024);
  const deepMaliciousSvg = `<svg xmlns="http://www.w3.org/2000/svg">${padding}<animate attributeName="href" to="javascript:alert(1)"/></svg>`;
  assert.equal(detectForbiddenUploadStrict('icon.svg', 'image/svg+xml', enc(deepMaliciousSvg)).blocked, true);

  // SVG with xlink:href blocked
  const xlinkSvg = `<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="https://evil.test/x.svg#p"/></svg>`;
  assert.equal(detectForbiddenUploadStrict('icon2.svg', 'image/svg+xml', enc(xlinkSvg)).blocked, true);

  // Clean static SVG allowed
  const cleanSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#ea580c"/></svg>`;
  assert.equal(detectForbiddenUploadStrict('clean.svg', 'image/svg+xml', enc(cleanSvg)).blocked, false);

  // Raster image MIME guard for thumbnails & wallpapers
  assert.equal(isSafeRasterImageMime('image/jpeg'), true);
  assert.equal(isSafeRasterImageMime('image/png'), true);
  assert.equal(isSafeRasterImageMime('image/svg+xml'), false);
  assert.equal(isSafeRasterImageMime('text/html'), false);
});

test('5. safeInlineJson & applyHardenedMediaHeaders prevent script breakout and active content execution', () => {
  const escaped = safeInlineJson({ title: '</script><img src=x onerror=alert(1)>' });
  assert.equal(escaped.includes('</script>'), false);
  assert.ok(escaped.includes('\\u003c/script\\u003e'));

  const headers = new Headers();
  applyHardenedMediaHeaders(headers, {
    origin: 'https://evil.example',
    isTrustedOrigin: (o) => o === 'https://studycloud.app',
    ext: 'svg',
    mime: 'image/svg+xml',
    fileName: 'diagram.svg',
    isPrivate: true,
  });
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
  assert.ok((headers.get('Content-Disposition') || '').startsWith('attachment;'));
  assert.equal(headers.get('Access-Control-Allow-Origin'), null, 'Untrusted origin must not receive ACAO on private media');
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
});

test('6. Regression audit Lot 1: Worker & Dashboard Admin security invariants in source', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/src/index.ts'), 'utf8');
  const dashboardSrc = fs.readFileSync(path.join(ROOT, 'worker/WORKER_TABLEAU_DE_BORD.js'), 'utf8');

  // Secure folder GET/DELETE require x-secure-token & D1 persistent rate limiting on verify-pin/set-pin/share-pin
  assert.ok(workerSrc.includes('isRateLimitedD1(env.DB, setPinRateKey'), 'D1 rate limiting must protect Secure set-pin');
  assert.ok(workerSrc.includes('isRateLimitedD1(env.DB, pinRateKey'), 'D1 rate limiting must protect Secure verify-pin');
  assert.ok(workerSrc.includes('isRateLimitedD1(env.DB, sharePinRateKey'), 'D1 rate limiting must protect Share verify-pin');
  assert.ok(workerSrc.includes("request.headers.get('x-secure-token')"), 'Secure folder routes must require x-secure-token');
  assert.ok(workerSrc.includes('verifyMediaSignedToken'), 'Private media routes must verify HMAC ?st= token');
  assert.ok(workerSrc.includes('detectForbiddenUploadStrict'), 'Worker must use strict upload validator');
  assert.ok(workerSrc.includes('WHERE files.user_id = excluded.user_id'), 'UPSERT must guard against cross-tenant overwrite');
  assert.ok(dashboardSrc.includes('requireAdminRequestGuard'), 'Admin dashboard worker must enforce admin guard');
  assert.ok(dashboardSrc.includes('resolveAuthenticatedDashboardUserId'), 'Dashboard user endpoints must enforce JWT/user isolation');
});

test('7. Regression audit Lot 2: 100% D1, zero IndexedDB writes, zero local PIN bypass, zero base64 wallpapers in localStorage', () => {
  const storeSrc = fs.readFileSync(path.join(ROOT, 'src/services/cloudDataStore.ts'), 'utf8');
  const storageSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/cloudStorageService.ts'), 'utf8');
  const localStorageSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/localFileStorage.ts'), 'utf8');
  const wallpaperSrc = fs.readFileSync(path.join(ROOT, 'src/utils/wallpaperHelper.ts'), 'utf8');
  const page1Src = fs.readFileSync(path.join(ROOT, 'src/components/Page1FilesMenuView.tsx'), 'utf8');
  const secureViewSrc = fs.readFileSync(path.join(ROOT, 'src/components/SecureFolderMenuView.tsx'), 'utf8');
  const cloudSpaceSrc = fs.readFileSync(path.join(ROOT, 'src/components/CloudSpaceMenuView.tsx'), 'utf8');

  // Zero indexedDB.open() in CloudDataStore & localFileStorage
  assert.equal(storeSrc.includes('indexedDB.open('), false, 'cloudDataStore.ts must not open IndexedDB');
  assert.equal(localStorageSvcSrc.includes('indexedDB.open('), false, 'localFileStorage.ts must not open IndexedDB');
  assert.equal(storeSrc.includes("localStorage.setItem('studycloud_pinned_ids'"), false, 'cloudDataStore.ts must not dump pinned IDs to localStorage');
  assert.equal(storeSrc.includes("localStorage.setItem('studycloud_deleted_file_ids'"), false, 'cloudDataStore.ts must not dump deleted IDs to localStorage');
  assert.equal(storeSrc.includes("localStorage.setItem('sc_fallback_"), false, 'cloudDataStore.ts must not write fallback cache to localStorage');
  assert.ok(storeSrc.includes('if (hasSecureUnlockToken())'), 'cloudDataStore.sync must guard getSecureFiles behind hasSecureUnlockToken');

  // Zero local PIN bypass
  assert.equal(storageSvcSrc.includes('computeSaltedPinDigestSync'), false, 'cloudStorageService.ts must not store/verify PIN locally');
  assert.equal(page1Src.includes('verifyLocalSecurePin'), false, 'Page1FilesMenuView.tsx must not use local PIN bypass');
  assert.equal(secureViewSrc.includes('verifyLocalSecurePin'), false, 'SecureFolderMenuView.tsx must not use local PIN bypass');
  assert.equal(cloudSpaceSrc.includes('verifyLocalSecurePin'), false, 'CloudSpaceMenuView.tsx must not use local PIN bypass');

  // Zero base64 wallpaper dumps into localStorage
  assert.equal(wallpaperSrc.includes('localStorage.setItem(LS_WALLPAPER_LOCAL_KEY'), false, 'wallpaperHelper.ts must never write base64 wallpaper to localStorage');
});

test('8. Lot 3 unified theme & compact media grid invariants', () => {
  // resolveFileExtension: reads .name when .extension is missing, never defaults non-PDFs to PDF
  assert.equal(resolveFileExtension({ name: 'tableau.csv' }), 'CSV');
  assert.equal(resolveFileExtension({ name: 'rapport.docx', extension: '' }), 'DOCX');
  assert.equal(resolveFileExtension({ name: 'notes.txt', extension: 'FICHIER' }), 'TXT');
  assert.equal(resolveFileExtension({ name: 'SansExtension' }), 'DOC');
  assert.equal(resolveFileExtension({ name: 'memo', isNotepad: true }), 'TXT');

  // getDocumentTheme: consistent colors across Classeur and all sub-menus
  const pdfTheme = getDocumentTheme({ name: 'cours.pdf' });
  assert.equal(pdfTheme.accentHex, '#DC2626');
  assert.equal(pdfTheme.typeBadge, 'PDF');

  const wordTheme = getDocumentTheme({ name: 'these.docx' });
  assert.equal(wordTheme.accentHex, '#2563EB');
  assert.equal(wordTheme.typeBadge, 'DOCX');

  const csvTheme = getDocumentTheme({ name: 'donnees.csv' });
  assert.equal(csvTheme.accentHex, '#0D9488');
  assert.equal(csvTheme.typeBadge, 'CSV');

  const pptTheme = getDocumentTheme({ name: 'slides.pptx' });
  assert.equal(pptTheme.accentHex, '#EA580C');
  assert.equal(pptTheme.typeBadge, 'PPTX');

  const txtTheme = getDocumentTheme({ name: 'resume.txt' });
  assert.equal(txtTheme.accentHex, '#D97706');
  assert.equal(txtTheme.typeBadge, 'TXT');

  // resolveUnifiedMediaKind: detects real media kind even inside Classeur or Trash
  assert.equal(resolveUnifiedMediaKind({ name: 'photo.jpg', category: 'classeur' }), 'image');
  assert.equal(resolveUnifiedMediaKind({ name: 'clip.mp4', category: 'trash' }), 'video');
  assert.equal(resolveUnifiedMediaKind({ name: 'vocal.mp3', category: 'classeur' }), 'audio');
  assert.equal(resolveUnifiedMediaKind({ name: 'cours.pdf', category: 'classeur' }), 'document');

  // Compact mobile media grid & strict square cards
  assert.ok(CLOUD_GRID.mediaFull.includes('min-[420px]:grid-cols-4'), 'Mobile mediaFull must pack 4 compact columns on >=420px phones');
  assert.ok(CLOUD_GRID.mediaFull.includes('xl:grid-cols-6'), 'mediaFull must scale cleanly to 6 columns on xl');
  assert.ok(CLOUD_CARD.squareRadius.includes('aspect-square'), 'Unified cards must enforce 1:1 square aspect ratio');
});

test('9. Regression audit Lot 3: zero invalid Tailwind classes, zero non-square ratios, zero duplicate getDocumentTheme, signed video priority', () => {
  const checkedFiles = [
    'src/components/Page1FilesMenuView.tsx',
    'src/components/DocumentsMenuView.tsx',
    'src/components/ImagesMenuView.tsx',
    'src/components/VideosMenuView.tsx',
    'src/components/AudioMenuView.tsx',
    'src/components/DownloadsMenuView.tsx',
    'src/components/FavoritesMenuView.tsx',
    'src/components/SecureFolderMenuView.tsx',
    'src/components/CloudSpaceMenuView.tsx',
    'src/components/TrashMenuView.tsx',
    'src/components/DocumentCardPreview.tsx',
    'src/components/VideoCardPreview.tsx',
    'src/components/ImageCardPreview.tsx',
    'src/components/AudioCardPreview.tsx',
    'src/components/SkeletonWave.tsx',
  ];

  const violations: string[] = [];
  for (const rel of checkedFiles) {
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const ln = idx + 1;
      if (line.includes('sm:p-1.2')) violations.push(`${rel}:${ln} -> sm:p-1.2`);
      if (line.includes('py-0.2')) violations.push(`${rel}:${ln} -> py-0.2`);
      if (line.includes('aspect-[4/5]')) violations.push(`${rel}:${ln} -> aspect-[4/5]`);
      if (line.includes('aspect-[3/4]')) violations.push(`${rel}:${ln} -> aspect-[3/4]`);
      if (/function\s+getDocumentTheme\b|const\s+getDocumentTheme\s*=/.test(line)) violations.push(`${rel}:${ln} -> duplicate getDocumentTheme`);
      if (/grid\s+\$\{CLOUD_GRID\./.test(line)) violations.push(`${rel}:${ln} -> duplicate grid before CLOUD_GRID`);
    });
  }
  assert.deepEqual(violations, [], `Lot 3 UI regression violations found:\n${violations.join('\n')}`);

  // VideoCardPreview must prioritize signed URLs (vid.videoUrl / vid.url / vid.previewUrl) over unsigned getCleanR2Key fallback
  const videoPreviewSrc = fs.readFileSync(path.join(ROOT, 'src/components/VideoCardPreview.tsx'), 'utf8');
  const fnStart = videoPreviewSrc.indexOf('const resolveVideoStreamUrl');
  assert.ok(fnStart > -1, 'VideoCardPreview must define resolveVideoStreamUrl');
  const fnBody = videoPreviewSrc.slice(fnStart);
  const signedCandidateIdx = fnBody.indexOf('[vid.videoUrl, vid.url, vid.previewUrl]');
  const cleanKeyIdx = fnBody.indexOf('getCleanR2Key()');
  assert.ok(signedCandidateIdx > -1 && cleanKeyIdx > -1 && signedCandidateIdx < cleanKeyIdx, 'VideoCardPreview must check signed videoUrl/url before unsigned cleanKey fallback');
});

test('10. Lot 4 real-URL & download resolver prevents JPEG thumbnail downloads and supports TXT notes', async () => {
  assert.equal(isThumbnailOnlyUrl('https://api.studycloud.test/api/cloud/thumbnail/doc-1'), true);
  assert.equal(isThumbnailOnlyUrl('data:image/jpeg;base64,abc'), true);
  assert.equal(isThumbnailOnlyUrl('https://api.studycloud.test/api/cloud/file/documents/u1%2Fcours.pdf?st=abc.def'), false);

  // Document with HTTP thumbnail in previewUrl & real signed PDF in url MUST return real PDF url
  const pdfUrl = resolveRealFileUrl({
    name: 'cours.pdf',
    extension: 'PDF',
    previewUrl: 'https://api.studycloud.test/api/cloud/thumbnail/doc-123',
    url: 'https://api.studycloud.test/api/cloud/file/documents/u1%2Fcours.pdf?st=sig',
  });
  assert.equal(pdfUrl, 'https://api.studycloud.test/api/cloud/file/documents/u1%2Fcours.pdf?st=sig');

  // Document with ONLY a JPEG thumbnail previewUrl and NO url MUST NOT return the JPEG as a downloadable PDF
  const onlyThumbDoc = resolveRealFileUrl({
    name: 'rapport.pdf',
    extension: 'PDF',
    previewUrl: 'https://api.studycloud.test/thumbnails/rapport.jpg',
  });
  assert.equal(onlyThumbDoc, '');

  // Audio prioritizes audioUrl over previewUrl cover image
  const audioUrl = resolveRealFileUrl({
    name: 'podcast.mp3',
    previewUrl: 'data:image/png;base64,cover',
    audioUrl: 'https://api.studycloud.test/api/cloud/file/audio/u1%2Fpodcast.mp3?st=sig',
  });
  assert.equal(audioUrl, 'https://api.studycloud.test/api/cloud/file/audio/u1%2Fpodcast.mp3?st=sig');

  // Video prioritizes videoUrl over poster previewUrl
  const videoUrl = resolveRealFileUrl({
    name: 'cours.mp4',
    previewUrl: 'https://api.studycloud.test/api/cloud/thumbnail/vid-9',
    videoUrl: 'https://api.studycloud.test/api/cloud/file/videos/u1%2Fcours.mp4?st=sig',
  });
  assert.equal(videoUrl, 'https://api.studycloud.test/api/cloud/file/videos/u1%2Fcours.mp4?st=sig');

  // Image prioritizes original url over thumbnail previewUrl
  const imgUrl = resolveRealFileUrl({
    name: 'schema.png',
    previewUrl: 'https://api.studycloud.test/api/cloud/thumbnail/img-9',
    url: 'https://api.studycloud.test/api/cloud/file/images/u1%2Fschema.png?st=sig',
  });
  assert.equal(imgUrl, 'https://api.studycloud.test/api/cloud/file/images/u1%2Fschema.png?st=sig');

  // TXT Note without URL builds a revocable Blob URL
  const noteDl = await resolveDownloadableFileUrl({
    id: 'note-1',
    name: 'notes.txt',
    isNotepad: true,
    content: 'Révisions StudyCloud',
  });
  assert.ok(noteDl && noteDl.url.startsWith('blob:') && noteDl.revokeAfter === true, 'TXT notes must generate a downloadable Blob URL');
  if (noteDl?.revokeAfter) URL.revokeObjectURL(noteDl.url);
});

test('11. Regression audit Lot 4: zero seenSigs, zero name-based destructive deletion/locking, unified PIN >= 4, clean isMockFile & duplicates pool', () => {
  const mediaMenus = [
    'src/components/DocumentsMenuView.tsx',
    'src/components/ImagesMenuView.tsx',
    'src/components/VideosMenuView.tsx',
    'src/components/AudioMenuView.tsx',
  ];
  for (const rel of mediaMenus) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src.includes('seenSigs'), false, `${rel} must not deduplicate by seenSigs before duplicates filter`);
    assert.equal(src.includes('targetNameLower'), false, `${rel} must filter deletions/locks by id ONLY, never by filename`);
    assert.equal(src.includes('blockedNames'), false, `${rel} must not block files by name`);
  }

  // No previewUrl || url inversion in Downloads/Documents/Images/Favorites/nativeShare
  const urlChecked = [
    'src/components/DocumentsMenuView.tsx',
    'src/components/ImagesMenuView.tsx',
    'src/components/FavoritesMenuView.tsx',
    'src/utils/nativeShare.ts',
  ];
  for (const rel of urlChecked) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/previewUrl\s*\|\|\s*[a-zA-Z0-9_?.]+\.(url|videoUrl|audioUrl)/.test(src), false, `${rel} must not prioritize previewUrl over original url`);
  }

  // Page1FilesMenuView: unified PIN >= 4 & safe isMockFile
  const page1Src = fs.readFileSync(path.join(ROOT, 'src/components/Page1FilesMenuView.tsx'), 'utf8');
  assert.equal(page1Src.includes('trimmed.length <= 4'), false, 'Page1FilesMenuView must enforce >= 4 PIN length');
  assert.equal(page1Src.includes('newTrimmed.length <= 4'), false, 'Page1FilesMenuView handleChangePin must enforce >= 4 PIN length');
  assert.equal(page1Src.includes('plus de 4 caractères'), false, 'Page1FilesMenuView UI hints must state "au moins 4 caractères"');
  assert.equal(page1Src.includes('/^(doc|img|vid|aud|rec-cld|sec-doc|dl)-\\d+/i'), false, 'isMockFile must not reject real timestamped uploads');

  // HeaderMenuControls: duplicates pool excludes trash, downloads, recentFiles
  const headerCtrlSrc = fs.readFileSync(path.join(ROOT, 'src/components/HeaderMenuControls.tsx'), 'utf8');
  const dbFnStart = headerCtrlSrc.indexOf('export function getAllDatabaseFiles');
  const dbFnEnd = headerCtrlSrc.indexOf('export function isDuplicateFile');
  assert.ok(dbFnStart > -1 && dbFnEnd > dbFnStart);
  const dbFnBody = headerCtrlSrc.slice(dbFnStart, dbFnEnd);
  assert.equal(dbFnBody.includes('store.trash'), false, 'getAllDatabaseFiles must exclude store.trash');
  assert.equal(dbFnBody.includes('store.downloads'), false, 'getAllDatabaseFiles must exclude store.downloads');
  assert.equal(dbFnBody.includes('store.recentFiles'), false, 'getAllDatabaseFiles must exclude store.recentFiles');

  // DownloadsMenuView must not call CloudDataStore.removeFile (which deletes source file)
  const dlSrc = fs.readFileSync(path.join(ROOT, 'src/components/DownloadsMenuView.tsx'), 'utf8');
  assert.equal(dlSrc.includes('CloudDataStore.removeFile('), false, 'DownloadsMenuView must only remove from downloads, never call CloudDataStore.removeFile');
});

test('12. Deep Audit Security Helpers: assertUserOwnsR2Key, dl=0 signed tokens & forbidden rename extensions', async () => {
  // assertUserOwnsR2Key: tenant isolation + path traversal + vault guard
  assert.equal(assertUserOwnsR2Key('user_alice/documents/cours.pdf', 'user_alice').ok, true);
  assert.equal(assertUserOwnsR2Key('shared-links/files/user_alice/doc.pdf', 'user_alice', { allowSharedLinks: true }).ok, true);
  assert.equal(assertUserOwnsR2Key('shared-links/files/user_alice/doc.pdf', 'user_alice').ok, false);
  assert.equal(assertUserOwnsR2Key('published/files/user_alice/doc.pdf', 'user_alice', { allowPublished: true }).ok, true);
  assert.equal(assertUserOwnsR2Key('published/files/user_alice/doc.pdf', 'user_alice', { allowPublished: false }).ok, false);
  assert.equal(assertUserOwnsR2Key('user_bob/documents/secret.pdf', 'user_alice').ok, false);
  assert.equal(assertUserOwnsR2Key('user_alice/../user_bob/secret.pdf', 'user_alice').ok, false);
  assert.equal(assertUserOwnsR2Key('user_alice/secure/vault.pdf', 'user_alice').ok, false);
  assert.equal(assertUserOwnsR2Key('user_alice/secure/vault.pdf', 'user_alice', { allowSecure: true }).ok, true);
  assert.equal(assertUserOwnsR2Key('', 'user_alice', { allowEmpty: true }).ok, true);
  assert.equal(assertUserOwnsR2Key('', 'user_alice', { allowEmpty: false }).ok, false);

  // dl: 0 token enforces view-only share download restriction
  const viewOnlyToken = await createMediaSignedToken(TEST_SECRET, {
    uid: 'share:sh_123',
    res: 'shared-links/files/user_alice/cours.pdf',
    allowDownload: false,
    ttlSec: 300,
  });
  const verifiedViewOnly = await verifyMediaSignedToken(TEST_SECRET, viewOnlyToken, ['shared-links/files/user_alice/cours.pdf']);
  assert.ok(verifiedViewOnly);
  assert.equal(verifiedViewOnly?.dl, 0);

  // Forbidden rename extensions blocked; normal study/media extensions allowed
  assert.equal(isForbiddenRenameExtension('virus.exe'), true);
  assert.equal(isForbiddenRenameExtension('shell.html'), true);
  assert.equal(isForbiddenRenameExtension('payload.svg'), true);
  assert.equal(isForbiddenRenameExtension('macro.xlsm'), true);
  assert.equal(isForbiddenRenameExtension('script.js'), true);
  assert.equal(isForbiddenRenameExtension('rapport_final.pdf'), false);
  assert.equal(isForbiddenRenameExtension('cours_maths.docx'), false);
  assert.equal(isForbiddenRenameExtension('photo.jpg'), false);
});

test('13. Deep Audit Backend Security & Purge Regression (C1-C6, I1-I7)', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/src/index.ts'), 'utf8');
  const dashboardSrc = fs.readFileSync(path.join(ROOT, 'worker/WORKER_TABLEAU_DE_BORD.js'), 'utf8');

  // C1: published/files/ must NOT scan private user tables/prefixes or auto-heal private files into published/
  assert.equal(workerSrc.includes('recoveredFromFallback'), false, 'GET /api/storage/file/ must not scan/copy private user files on public published/files/ miss');
  assert.ok(workerSrc.includes('PUBLISHED_STORAGE_CAP_EXCEEDED'), 'PUT /api/storage/upload must cap published/files/ storage per user (C4)');
  assert.ok(workerSrc.includes('upload_storage_'), 'PUT /api/storage/upload must enforce D1 rate limiting (C4)');
  assert.ok(workerSrc.includes('upload_cloud_'), 'PUT /api/cloud/upload must enforce D1 rate limiting (C4)');

  // C2: assertUserOwnsR2Key enforced on metadata routes + published-documents
  assert.ok(workerSrc.includes('assertUserOwnsR2Key('), 'Metadata POST routes must enforce assertUserOwnsR2Key (C2)');
  assert.ok(workerSrc.includes('isForbiddenRenameExtension('), 'POST /api/cloud/rename must block dangerous rename extensions');

  // C3: Dashboard Worker removes hardcoded JWT fallback and enforces default-deny + sc_dash_csrf cookie
  assert.equal(dashboardSrc.includes('studycloud-jwt-secret-key'), false, 'WORKER_TABLEAU_DE_BORD.js must NOT contain hardcoded JWT fallback (C3)');
  assert.ok(dashboardSrc.includes('sc_dash_csrf'), 'WORKER_TABLEAU_DE_BORD.js must issue and verify HMAC sc_dash_csrf cookie (C3)');
  assert.ok(dashboardSrc.includes('isPublicOrUserApiRoute'), 'WORKER_TABLEAU_DE_BORD.js must enforce default-deny admin guard on /api/* (C3)');
  assert.ok(dashboardSrc.includes('DASHBOARD_TRUSTED_ORIGINS'), 'WORKER_TABLEAU_DE_BORD.js must restrict CORS to trusted origins (C3)');

  // C5: save-to-cloud rate limits PIN brute-force and copies R2 object into recipient namespace
  assert.ok(workerSrc.includes('savePinRateKey'), 'POST /api/shares/:id/save-to-cloud must enforce D1 PIN rate limiting (C5)');
  assert.ok(workerSrc.includes('sourceShareId: shareId'), 'save-to-cloud must copy R2 object physically into recipient namespace (I5)');
  assert.ok(workerSrc.includes('dlRateKey'), 'track-download must enforce D1 rate limiting');

  // C6: resolveValidatedToken rejects expired JWTs & expired auth_sessions without auto-extending
  assert.equal(workerSrc.includes('expiredAgeSec > 60 * 24 * 3600'), false, 'resolveValidatedToken must NOT accept 60-day expired JWTs (C6)');
  assert.ok(workerSrc.includes('ne JAMAIS prolonger une session DB déjà expirée'), 'resolveValidatedToken must NOT auto-extend expired DB sessions (C6)');

  // I1/I2/I3: Share expiration, cron purge, media_thumbnails real thumbByteLength, wallpaper cleanup
  assert.ok(workerSrc.includes('isShareFolderExpired'), 'Share endpoints must check expires_at (I1)');
  assert.ok(workerSrc.includes('let thumbByteLength = 0;'), 'PUT /api/cloud/upload must store real thumbnail byte length in media_thumbnails (I3)');
  assert.ok(workerSrc.includes('ignoreStagingRows: true'), 'DELETE /api/shares/:id must pass ignoreStagingRows: true (I2)');
  assert.ok(workerSrc.includes('[StudyCloud Shares Cron]'), 'scheduled() cron must purge expired shares & stale staging files (I1)');
  assert.equal(workerSrc.includes('SELECT thumbnail_r2_key AS k FROM media_thumbnails'), false, 'deleteUserCompletely must select r2_key (not nonexistent thumbnail_r2_key) from media_thumbnails');
});

test('14. Deep Audit Loading UX, Progressive Reveal & Multi-Device Sync Regression', () => {
  const storeSrc = fs.readFileSync(path.join(ROOT, 'src/services/cloudDataStore.ts'), 'utf8');
  const localFileSrc = fs.readFileSync(path.join(ROOT, 'src/services/localFileStorage.ts'), 'utf8');
  const trashSrc = fs.readFileSync(path.join(ROOT, 'src/components/TrashMenuView.tsx'), 'utf8');
  const page1Src = fs.readFileSync(path.join(ROOT, 'src/components/Page1FilesMenuView.tsx'), 'utf8');
  const cloudSpaceSrc = fs.readFileSync(path.join(ROOT, 'src/components/CloudSpaceMenuView.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  const sharePortalSrc = fs.readFileSync(path.join(ROOT, 'src/components/SharePortalView.tsx'), 'utf8');

  // Fresh Set() state isolation + per-category loaded flags + atomic favorites sync
  assert.ok(storeSrc.includes('function createDefaultState'), 'cloudDataStore must build fresh Set instances via createDefaultState (I8)');
  assert.ok(storeSrc.includes('loadingFolderIds'), 'cloudDataStore must track loadingFolderIds for Classeur skeleton loading');
  assert.ok(storeSrc.includes('loadedFolderIds'), 'cloudDataStore must track loadedFolderIds');
  assert.ok(storeSrc.includes('syncFavoritesFromServer'), 'cloudDataStore must provide atomic syncFavoritesFromServer');

  // Zero ?token= JWT query leak in localFileStorage
  assert.equal(localFileSrc.includes('?token='), false, 'localFileStorage must NEVER pass JWT in ?token= query param (I7)');

  // Trash multi-device truth (no resurrecting items deleted on Device B)
  assert.equal(trashSrc.includes('if (!srv) return localItem;'), false, 'TrashMenuView must not resurrect items deleted on another device');

  // Progressive wave reveal CSS + hook wired across Classeur & menus
  assert.ok(cssSrc.includes('@keyframes cloudCardReveal'), 'src/index.css must define @keyframes cloudCardReveal');
  assert.ok(page1Src.includes('useProgressiveGridReveal'), 'Page1FilesMenuView must use useProgressiveGridReveal for Classeur & folders');
  assert.ok(cloudSpaceSrc.includes('useProgressiveGridReveal'), 'CloudSpaceMenuView must use useProgressiveGridReveal');

  // Zero default = [] reference trap on React Query data destructuring across Espace Cloud views
  const queryViews = [
    'src/components/DocumentsMenuView.tsx',
    'src/components/ImagesMenuView.tsx',
    'src/components/VideosMenuView.tsx',
    'src/components/AudioMenuView.tsx',
    'src/components/DownloadsMenuView.tsx',
    'src/components/SecureFolderMenuView.tsx',
  ];
  for (const rel of queryViews) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/data:\s*server\w+\s*=\s*\[\]/.test(src), false, `${rel} must not default React Query data to = [] (breaks useEffect/skeleton lifecycle)`);
    assert.ok(src.includes('cloud-card-reveal'), `${rel} must apply progressive cloud-card-reveal wave`);
  }

  // Zero unsigned fabricated /api/cloud/thumbnail/ requests inside card previews
  const previewCards = [
    'src/components/ImageCardPreview.tsx',
    'src/components/VideoCardPreview.tsx',
    'src/components/DocumentCardPreview.tsx',
    'src/components/AudioCardPreview.tsx',
  ];
  for (const rel of previewCards) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src.includes('`/api/cloud/thumbnail/'), false, `${rel} must not fabricate unsigned /api/cloud/thumbnail/ URLs`);
  }

  // SharePortalView: no plaintext client password check, real server saveShareToCloud
  assert.equal(sharePortalSrc.includes('folder.password'), false, 'SharePortalView must not compare plaintext folder.password on client');
  assert.ok(sharePortalSrc.includes('saveShareToCloud'), 'SharePortalView must call server StudyCloudAPI.saveShareToCloud');
});
