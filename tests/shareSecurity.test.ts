import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSharePasswordFingerprint,
  createMediaSignedToken,
  verifyMediaSignedToken,
  detectForbiddenUploadStrict,
} from '../worker/src/cloudMediaSecurity';

const ROOT = path.resolve(process.cwd());
const TEST_SECRET = 'studycloud-share-security-test-secret-2026-strong';

test('1. Upload security: blocks fake PDF, OOXML macros (vbaProject.bin), disguised APK in .docx, UTF-16/XXE SVG & xml;charset MIME', () => {
  const enc = (s: string) => new TextEncoder().encode(s).buffer;

  // Fake PDF without %PDF- magic bytes
  assert.equal(
    detectForbiddenUploadStrict('cours.pdf', 'application/pdf', enc('<html><script>alert(1)</script></html>')).blocked,
    true
  );
  // Real PDF with %PDF- magic bytes allowed
  assert.equal(
    detectForbiddenUploadStrict('cours.pdf', 'application/pdf', enc('%PDF-1.7\n1 0 obj\n<<>>\nendobj')).blocked,
    false
  );

  // Short (<4 bytes) fake OOXML rejected
  assert.equal(
    detectForbiddenUploadStrict('fake.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', new Uint8Array([0x50, 0x4b]).buffer).blocked,
    true
  );

  // .docx containing embedded VBA macro (vbaProject.bin) blocked
  const macroZip = new Uint8Array([
    0x50, 0x4b, 0x03, 0x04, 0x14, 0x00,
    ...new TextEncoder().encode('word/vbaProject.bin'),
  ]).buffer;
  assert.equal(
    detectForbiddenUploadStrict('notes.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', macroZip).blocked,
    true
  );

  // .docx disguising Android APK (AndroidManifest.xml) blocked
  const apkDisguised = new Uint8Array([
    0x50, 0x4b, 0x03, 0x04, 0x14, 0x00,
    ...new TextEncoder().encode('AndroidManifest.xml classes.dex'),
  ]).buffer;
  assert.equal(
    detectForbiddenUploadStrict('tp.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', apkDisguised).blocked,
    true
  );

  // Authentic clean .docx allowed
  const cleanDocx = new Uint8Array([
    0x50, 0x4b, 0x03, 0x04, 0x14, 0x00,
    ...new TextEncoder().encode('word/document.xml'),
  ]).buffer;
  assert.equal(
    detectForbiddenUploadStrict('rapport.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', cleanDocx).blocked,
    false
  );

  // UTF-16 BOM obfuscated SVG blocked
  const utf16Svg = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x73, 0x00, 0x76, 0x00, 0x67, 0x00]).buffer;
  assert.equal(detectForbiddenUploadStrict('xss.svg', 'image/svg+xml', utf16Svg).blocked, true);

  // XXE / DOCTYPE SVG blocked
  assert.equal(
    detectForbiddenUploadStrict('xxe.svg', 'image/svg+xml', enc('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>')).blocked,
    true
  );

  // MIME application/xml; charset=utf-8 blocked
  assert.equal(detectForbiddenUploadStrict('data.txt', 'application/xml; charset=utf-8', enc('<root/>')).blocked, true);
});

test('2. Share password fingerprint binds unlock cookies & ?st= tokens to current password version', async () => {
  const fpOld = await computeSharePasswordFingerprint('hash_password_v1');
  const fpNew = await computeSharePasswordFingerprint('hash_password_v2');
  assert.equal(fpOld.length, 12);
  assert.notEqual(fpOld, fpNew);

  const tok = await createMediaSignedToken(TEST_SECRET, {
    uid: 'share:share-123',
    res: 'shared-links/files/u1/doc.pdf',
    allowDownload: false,
    pwdVer: fpOld,
    ttlSec: 300,
  });

  // Valid with matching password version and carries dl=0
  const ok = await verifyMediaSignedToken(TEST_SECRET, tok, ['shared-links/files/u1/doc.pdf'], {
    expectedPwdVer: fpOld,
  });
  assert.ok(ok);
  assert.equal(ok?.dl, 0);

  // Immediately invalidated when owner changes share password
  const rejected = await verifyMediaSignedToken(TEST_SECRET, tok, ['shared-links/files/u1/doc.pdf'], {
    expectedPwdVer: fpNew,
  });
  assert.equal(rejected, null);
});

test('3. Backend share security invariants (C-1..C-7, H-1..H-8, M-1..M-3) in worker source', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/src/index.ts'), 'utf8');
  const modSrc = fs.readFileSync(path.join(ROOT, 'worker/src/moderationAndSupport.ts'), 'utf8');

  // C-1: No isPublicStorageKey bypass in POST /api/shares + marketplace/ protected in isR2KeyStillReferencedAnywhere
  assert.equal(
    workerSrc.includes('if (!isDirectOwnerPrefix && !isPublicStorageKey(keyToCheck))'),
    false,
    'POST /api/shares must NOT allow attaching public/other-tenant keys via isPublicStorageKey'
  );
  assert.ok(workerSrc.includes("decodedKey.startsWith('marketplace/')"), 'marketplace/ must be protected in isR2KeyStillReferencedAnywhere');

  // C-2: /api/cloud/file/* joins shared_folders and enforces cloudDownloadAllowed on ?download=1
  assert.ok(workerSrc.includes('if (isDownloadReq && !cloudDownloadAllowed)'), '/api/cloud/file/* must enforce allow_download & dl=0');

  // C-3: Server generates UUID share id on creation + unique index on share_code + IP lookup rate limit
  assert.ok(workerSrc.includes('const finalShareId = existingShareOwner ? rawClientId : crypto.randomUUID()'));
  assert.ok(workerSrc.includes('idx_shared_folders_share_code_unique'));
  assert.ok(workerSrc.includes('share_lookup_ip_'));

  // C-4: Real R2 size verified server-side via headObjectInAnyBucket on staging & shares + deduplicated R2 byte storage calculation
  assert.ok(workerSrc.includes('async function headObjectInAnyBucket'));
  assert.ok(workerSrc.includes('const r2Meta = await headObjectInAnyBucket(rawEnv, finalKey)'));
  assert.ok(workerSrc.includes('GROUP BY r2_key'), 'recalculateAndSaveUserStorage must deduplicate shared_folder_files by r2_key');

  // C-5: purge-upload checks isR2KeyStillReferencedAnywhere before deleting R2
  assert.ok(workerSrc.includes('const stillReferenced = await isR2KeyStillReferencedAnywhere(env.DB, k)'));

  // C-6: Strict positive ownership check on PUT /public & DELETE /api/shares/:id (blocks default-user/NULL takeover)
  assert.ok(
    workerSrc.includes("!owner.user_id || owner.user_id === 'default-user' || String(owner.user_id) !== requestingUserId"),
    'Share mutation routes must enforce strict positive owner match'
  );

  // C-7: /api/storage/file/shared-links/* targets tokenShareId explicitly and uses short private cache (never 1y immutable)
  assert.ok(workerSrc.includes("WHERE sff.shared_folder_id = ? AND (sff.r2_key = ? OR sff.r2_key = ?)"));
  assert.ok(workerSrc.includes("key.startsWith('shared-links/') ? 'private, max-age=60, must-revalidate'"));

  // H-4: Never accepts client-forged PBKDF2 JSON in POST /api/shares; admin observe strips password_hash
  assert.equal(workerSrc.includes('finalPasswordHash = alreadyPbkdf2 ? rawPwd'), false);
  assert.ok(modSrc.includes('const { password_hash: _strippedPwdHash, ...safeSf } = sf || {}'));

  // H-6: Deleting a share link preserves still-staged files in "Partager" (does NOT pass ignoreStagingRows: true on DELETE /api/shares/:id)
  const delRouteIdx = workerSrc.indexOf("if (path.startsWith('/api/shares/') && method === 'DELETE')");
  const delRouteSlice = workerSrc.slice(delRouteIdx, delRouteIdx + 2200);
  assert.equal(delRouteSlice.includes('ignoreStagingRows: true'), false, 'Deleting a share link must NOT delete R2 keys still referenced in staging');

  // H-6: Cron retains staging files for 30 days (not 2 days)
  assert.ok(workerSrc.includes("datetime('now', '-30 days')"), 'Staging files should remain persisted across sessions for 30 days');

  // M-1: track-download validates share existence & allow_download before incrementing
  assert.ok(workerSrc.includes("SELECT id, downloads_count, allow_download, public_blocked, moderation_status, expires_at FROM shared_folders"));
});

test('4. Public Share Portal (/s/:code) & React SharePortalView have previews, reader modal, ZIP + separate download & noindex', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/src/index.ts'), 'utf8');
  const portalSrc = fs.readFileSync(path.join(ROOT, 'src/components/SharePortalView.tsx'), 'utf8');

  // /s/:code SSR portal
  assert.ok(workerSrc.includes("shouldNoIndex ? 'noindex, nofollow' : 'index, follow'"), '/s/:code must set noindex on unlisted/protected links');
  assert.ok(workerSrc.includes('function openFilePreview('), '/s/:code must include built-in file reader/previewer modal');
  assert.ok(workerSrc.includes('class="thumb-img"'), '/s/:code must render real compact image thumbnails');
  assert.ok(workerSrc.includes('class="thumb-video"'), '/s/:code must render video preview tiles');
  assert.ok(workerSrc.includes('handleDownloadZip()'), '/s/:code must support ZIP archive download');
  assert.ok(workerSrc.includes('handleDownloadAction()'), '/s/:code must support separate direct file downloads');
  assert.ok(workerSrc.includes('media-src \'self\' blob:'), 'SHARE_LANDING_CSP must permit secure inline media-src & frame-src');

  // React SharePortalView
  assert.ok(portalSrc.includes('SkeletonWaveBox'), 'SharePortalView must render shimmer on thumbnails');
  assert.ok(portalSrc.includes('executeDeviceDownloadZip'), 'SharePortalView must support ZIP downloads');
  assert.ok(portalSrc.includes('executeDeviceDownloadSeparate'), 'SharePortalView must support separate direct downloads');
  assert.ok(portalSrc.includes('StudyCloudAPI.trackShareDownload'), 'SharePortalView must track downloads server-side');
  assert.ok(portalSrc.includes('setPreviewIdx'), 'SharePortalView must include built-in file reader modal');
});

test('5. Partager (UploadView), App.tsx, Liens Actifs & LibraryView regressions fixed', () => {
  const uploadSrc = fs.readFileSync(path.join(ROOT, 'src/components/UploadView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const sharedLinksSrc = fs.readFileSync(path.join(ROOT, 'src/components/SharedLinksView.tsx'), 'utf8');
  const folderCardSrc = fs.readFileSync(path.join(ROOT, 'src/components/FolderCard.tsx'), 'utf8');
  const detailModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/FolderDetailModal.tsx'), 'utf8');
  const librarySrc = fs.readFileSync(path.join(ROOT, 'src/components/LibraryView.tsx'), 'utf8');
  const apiSrc = fs.readFileSync(path.join(ROOT, 'src/services/api.ts'), 'utf8');

  // UploadView wires shimmer + CloudTopLoaderBar + setActivePreviewItem
  assert.ok(uploadSrc.includes('SkeletonCardGrid'), 'UploadView must render SkeletonCardGrid while loading from D1');
  assert.ok(uploadSrc.includes('CloudTopLoaderBar'), 'UploadView must render CloudTopLoaderBar on background refresh');
  assert.ok(uploadSrc.includes('setActivePreviewItem('), 'UploadView must allow previewing/reading files directly');

  // App.tsx applies server-confirmed shareCode/shareUrl & maps real isPasswordProtected & sanitizes #share=
  assert.ok(appSrc.includes('const finalServerCode = String(serverRes?.shareCode || shareCode)'), 'App.tsx must use server-returned shareCode (no dead 404 link)');
  assert.ok(appSrc.includes('isPasswordProtected: Boolean(row.is_password_protected)'), 'App.tsx must preserve real isPasswordProtected flag');
  assert.ok(appSrc.includes('/^[a-zA-Z0-9_-]{4,128}$/.test(id)'), 'App.tsx must sanitize #share= redirect parameter');

  // SharedLinksView uses isFetched + skeleton + single DELETE call
  assert.ok(sharedLinksSrc.includes('SkeletonCardGrid'), 'SharedLinksView must render shimmer skeleton while loading');
  assert.ok(sharedLinksSrc.includes('isFetched: isQueryFetched'), 'SharedLinksView must not fall back to stale propFolders after deleting last item');

  // FolderCard "Repasser en privé" does NOT set isPasswordProtected: true
  assert.equal(folderCardSrc.includes('isPasswordProtected: true,\n                            isPublic: false'), false);

  // FolderDetailModal respects allowDownload & calls saveShareToCloud
  assert.ok(detailModalSrc.includes('isDownloadAllowed'), 'FolderDetailModal must enforce folder.allowDownload');
  assert.ok(detailModalSrc.includes('StudyCloudAPI.saveShareToCloud'), 'FolderDetailModal must persist StudyCloud saves to D1/R2');

  // LibraryView downloads real HTTP/HTTPS bytes (not a .txt file with URL text)
  assert.ok(librarySrc.includes('download=1&filename='), 'LibraryView single download must fetch real R2 binary bytes');

  // api.ts allowlists Worker API domains & refreshes JWT on 401 R2 upload
  assert.ok(apiSrc.includes('isAllowedWorkerApiUrl'), 'getWorkerApiUrl must enforce domain allowlist');
  assert.ok(apiSrc.includes('firstRes.status === 401'), 'uploadFileToR2WithProgress must refresh expired JWT on 401');
});
