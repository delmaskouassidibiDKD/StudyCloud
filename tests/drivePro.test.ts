import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  handleDriveProRoutes,
  computeDriveProStorageUsage,
  getDriveProShareImportEnabled,
  importSharedFilesIntoDrivePro,
  DriveProWorkerDeps,
} from '../worker/src/drivePro';

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT UNIQUE,
      avatar_url TEXT
    );
    INSERT INTO users (id, name, email, avatar_url) VALUES
      ('user_alice', 'Alice Pro', 'alice@enterprise.test', 'https://cdn.studycloud.test/avatars/alice.png'),
      ('user_bob', 'Bob Collaborateur', 'bob@enterprise.test', NULL),
      ('user_charlie', 'Charlie Externe', 'charlie@enterprise.test', NULL);
  `);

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

  return {
    sqlite,
    prepare(sql: string) {
      return makeStmt(sql, []);
    },
    async batch(stmts: any[]) {
      const out: any[] = [];
      sqlite.exec('BEGIN');
      try {
        for (const st of stmts) {
          if (/^\s*SELECT\b/i.test(st.sql)) {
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
}

function createMemoryR2() {
  const objects = new Map<string, { bytes: Uint8Array; httpMetadata?: any; customMetadata?: any }>();
  return {
    objects,
    async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: any) {
      const bytes =
        value instanceof Uint8Array
          ? new Uint8Array(value)
          : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : new TextEncoder().encode(String(value));
      objects.set(key, { bytes, httpMetadata: opts?.httpMetadata, customMetadata: opts?.customMetadata });
      return { key, size: bytes.byteLength };
    },
    async get(key: string, opts?: { range?: { offset?: number; length?: number } }) {
      const item = objects.get(key);
      if (!item) return null;
      let slice = item.bytes;
      if (opts?.range) {
        const start = Math.max(0, Number(opts.range.offset || 0));
        const end = opts.range.length !== undefined ? start + Number(opts.range.length) : item.bytes.byteLength;
        slice = item.bytes.slice(start, end);
      }
      return {
        key,
        size: item.bytes.byteLength,
        body: slice,
        httpMetadata: item.httpMetadata,
        customMetadata: item.customMetadata,
        async arrayBuffer() {
          return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
        },
      };
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

interface TestHarnessOptions {
  quotaLimitBytes?: number;
}

function createDriveProHarness(opts: TestHarnessOptions = {}) {
  const db = createSqliteD1();
  const bucket = createMemoryR2();
  const quotaLimitBytes = opts.quotaLimitBytes ?? 50 * 1024 * 1024;
  let recalcCalls = 0;

  const usersByToken: Record<string, { id: string; email: string; name: string }> = {
    'token-alice': { id: 'user_alice', email: 'alice@enterprise.test', name: 'Alice Pro' },
    'token-bob': { id: 'user_bob', email: 'bob@enterprise.test', name: 'Bob Collaborateur' },
    'token-charlie': { id: 'user_charlie', email: 'charlie@enterprise.test', name: 'Charlie Externe' },
  };

  const corsHeaders = (origin = '*') => ({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });

  const deps: DriveProWorkerDeps = {
    db,
    rawEnv: { BUCKET: bucket },
    origin: 'https://studycloud.delmaskouassidibi.workers.dev',
    jwtSecret: 'test-drive-pro-hmac-secret-2026',
    getAuthUser: async (req: Request) => {
      const auth = req.headers.get('Authorization') || '';
      const token = auth.replace(/^Bearer\s+/i, '').trim();
      return usersByToken[token] || null;
    },
    corsHeaders,
    jsonResponse: (data: any, status = 200, origin = '*') =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
      }),
    errorResponse: (message: string, status = 400, origin = '*') =>
      new Response(JSON.stringify({ error: message }), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
      }),
    checkStorageQuota: async (userId: string, incomingBytes = 0) => {
      const usage = await computeDriveProStorageUsage(db, userId);
      const totalUsedBytes = usage.totalBytes;
      const allowed = totalUsedBytes + incomingBytes <= quotaLimitBytes;
      return {
        allowed,
        totalAllowedBytes: quotaLimitBytes,
        totalUsedBytes,
        remainingBytes: Math.max(0, quotaLimitBytes - totalUsedBytes),
        totalAllowedMb: Math.round((quotaLimitBytes / (1024 * 1024)) * 100) / 100,
        totalUsedMb: Math.round((totalUsedBytes / (1024 * 1024)) * 100) / 100,
        error: allowed ? undefined : 'Quota de stockage dépassé.',
      };
    },
    recalculateUserStorage: async () => {
      recalcCalls++;
    },
  };

  async function callApi(
    path: string,
    init: { method?: string; token?: string | null; json?: any; body?: any; headers?: Record<string, string> } = {}
  ): Promise<Response> {
    const url = path.startsWith('http') ? path : `https://api-worker.dkd-technologies.com${path}`;
    const headers: Record<string, string> = { ...(init.headers || {}) };
    if (init.token) headers['Authorization'] = `Bearer ${init.token}`;
    let body = init.body;
    if (init.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    const parsedUrl = new URL(url);
    const req = new Request(url, {
      method: init.method || 'GET',
      headers,
      body,
    });
    const res = await handleDriveProRoutes(req, parsedUrl, parsedUrl.pathname, req.method, deps);
    assert.ok(res, `Route non prise en charge: ${path}`);
    return res;
  }

  async function uploadFile(params: {
    token: string;
    name: string;
    content: string | Uint8Array;
    mimeType?: string;
    folderId?: string | null;
    conflictStrategy?: 'fail' | 'replace' | 'keep_both';
  }): Promise<Response> {
    const form = new FormData();
    const bytes = typeof params.content === 'string' ? new TextEncoder().encode(params.content) : params.content;
    const file = new File([bytes], params.name, { type: params.mimeType || 'application/octet-stream' });
    form.append('file', file);
    if (params.folderId) form.append('folderId', params.folderId);
    if (params.conflictStrategy) form.append('collision', params.conflictStrategy);
    return callApi('/api/drive-pro/files/upload', {
      method: 'POST',
      token: params.token,
      body: form,
    });
  }

  return { db, bucket, deps, callApi, uploadFile, getRecalcCalls: () => recalcCalls };
}

test('1. Authentification obligatoire et isolation stricte multi-tenant', async () => {
  const h = createDriveProHarness();

  // Sans JWT -> 401
  const unauthBootstrap = await h.callApi('/api/drive-pro/bootstrap');
  assert.equal(unauthBootstrap.status, 401);

  const unauthItems = await h.callApi('/api/drive-pro/items');
  assert.equal(unauthItems.status, 401);

  // Alice crée un dossier + un fichier
  const fRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Confidential Finance' },
  });
  assert.equal(fRes.status, 201);
  const folder = (await fRes.json()).folder;
  assert.equal(folder.name, 'Confidential Finance');

  const upRes = await h.uploadFile({
    token: 'token-alice',
    name: 'Budget_2026.csv',
    content: 'dept,amount\nR&D,120000\n',
    mimeType: 'text/csv',
    folderId: folder.id,
  });
  assert.equal(upRes.status, 201);
  const file = (await upRes.json()).file;

  // Bob (sans partage) ne peut ni lister, ni voir les détails, ni signer, ni renommer, ni supprimer
  const bobItems = await (await h.callApi('/api/drive-pro/items', { token: 'token-bob' })).json();
  assert.equal(bobItems.folders.length, 0);
  assert.equal(bobItems.files.length, 0);

  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}/details`, { token: 'token-bob' })).status, 404);
  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}/signed-url`, { token: 'token-bob' })).status, 404);
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${file.id}`, { method: 'PATCH', token: 'token-bob', json: { name: 'Hack.csv' } })).status,
    404
  );
  assert.equal(
    (await h.callApi(`/api/drive-pro/folders/${folder.id}`, { method: 'DELETE', token: 'token-bob' })).status,
    404
  );
});

test('2. Arborescence imbriquée, unicité 409 et prévention stricte des cycles de dossiers', async () => {
  const h = createDriveProHarness();

  const aRes = await h.callApi('/api/drive-pro/folders', { method: 'POST', token: 'token-alice', json: { name: 'Projets' } });
  const folderA = (await aRes.json()).folder;

  // Doublon au même niveau -> 409
  const dupRes = await h.callApi('/api/drive-pro/folders', { method: 'POST', token: 'token-alice', json: { name: 'Projets' } });
  assert.equal(dupRes.status, 409);

  // Sous-dossier B dans A, puis C dans B
  const bRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Client Alpha', parentFolderId: folderA.id },
  });
  const folderB = (await bRes.json()).folder;

  const cRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Livrables', parentFolderId: folderB.id },
  });
  const folderC = (await cRes.json()).folder;

  // Déplacer A dans A -> 400 (auto-cycle interdit)
  const selfCycle = await h.callApi(`/api/drive-pro/folders/${folderA.id}`, {
    method: 'PATCH',
    token: 'token-alice',
    json: { parentFolderId: folderA.id },
  });
  assert.equal(selfCycle.status, 400);

  // Déplacer A dans C (descendant) -> 400 (cycle profond interdit)
  const deepCycle = await h.callApi(`/api/drive-pro/folders/${folderA.id}`, {
    method: 'PATCH',
    token: 'token-alice',
    json: { parentFolderId: folderC.id },
  });
  assert.equal(deepCycle.status, 400);
});

test('3. Upload binaire R2, sécurité extensions bloquées, quota 413, collision & versioning + restauration', async () => {
  const h = createDriveProHarness({ quotaLimitBytes: 5000 });

  // Extension exécutable dangereuse bloquée -> 400
  const exeRes = await h.uploadFile({
    token: 'token-alice',
    name: 'malware.exe',
    content: 'MZ...',
    mimeType: 'application/octet-stream',
  });
  assert.equal(exeRes.status, 400);

  // Upload v1 valide
  const v1Res = await h.uploadFile({
    token: 'token-alice',
    name: 'Contrat_Client.txt',
    content: 'Version 1 du contrat entreprise.',
    mimeType: 'text/plain',
  });
  assert.equal(v1Res.status, 201);
  const v1File = (await v1Res.json()).file;
  assert.equal(v1File.versionNumber, 1);
  assert.ok(v1File.checksum && v1File.checksum.length === 64);

  // Vérification collision détectée
  const colRes = await h.callApi('/api/drive-pro/files/check-collision', {
    method: 'POST',
    token: 'token-alice',
    json: { names: ['Contrat_Client.txt', 'Nouveau.pdf'], folderId: null },
  });
  const colJson = await colRes.json();
  assert.equal(colJson.collisions.length, 1);
  assert.equal(colJson.collisions[0].name, 'Contrat_Client.txt');

  // Stratégie keep_both -> crée Contrat_Client (2).txt
  const keepRes = await h.uploadFile({
    token: 'token-alice',
    name: 'Contrat_Client.txt',
    content: 'Copie parallele',
    mimeType: 'text/plain',
    conflictStrategy: 'keep_both',
  });
  assert.equal(keepRes.status, 201);
  const keepFile = (await keepRes.json()).file;
  assert.equal(keepFile.name, 'Contrat_Client (2).txt');

  // Stratégie replace -> incrémente en version 2 et conserve v1 dans dp_file_versions
  const v2Res = await h.uploadFile({
    token: 'token-alice',
    name: 'Contrat_Client.txt',
    content: 'Version 2 révisée et signée.',
    mimeType: 'text/plain',
    conflictStrategy: 'replace',
  });
  assert.equal(v2Res.status, 200);
  const v2Json = await v2Res.json();
  assert.equal(v2Json.replaced, true);
  assert.equal(v2Json.file.versionNumber, 2);

  // Détails expose bien 2 versions (v2 + v1)
  const detailsRes = await h.callApi(`/api/drive-pro/files/${v1File.id}/details`, { token: 'token-alice' });
  const details = await detailsRes.json();
  assert.equal(details.versions.length, 2);
  const v1Meta = details.versions.find((v: any) => v.versionNumber === 1);
  assert.ok(v1Meta);

  // Restaurer v1 -> le fichier actif repointe sur le contenu v1
  const restoreRes = await h.callApi(`/api/drive-pro/files/${v1File.id}/versions/${v1Meta.id}/restore`, {
    method: 'POST',
    token: 'token-alice',
  });
  assert.equal(restoreRes.status, 200);

  // Vérifier que le contenu téléchargé via URL signée est bien v1
  const signJson = await (await h.callApi(`/api/drive-pro/files/${v1File.id}/signed-url`, { token: 'token-alice' })).json();
  const mediaRes = await h.callApi(signJson.url);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(await mediaRes.text(), 'Version 1 du contrat entreprise.');

  // Tamper signature -> 403
  const tamperedUrl = new URL(signJson.url);
  tamperedUrl.searchParams.set('sig', '0000deadbeef');
  assert.equal((await h.callApi(tamperedUrl.toString())).status, 403);

  // Quota dépassé (> 5000 octets) -> 413
  const bigRes = await h.uploadFile({
    token: 'token-alice',
    name: 'GrosFichier.bin',
    content: new Uint8Array(6000),
    mimeType: 'application/octet-stream',
  });
  assert.equal(bigRes.status, 413);
});

test('4. Partage utilisateur (Lecteur / Éditeur / Révocation) & Lien public révocable protégé par mot de passe', async () => {
  const h = createDriveProHarness();

  const upRes = await h.uploadFile({
    token: 'token-alice',
    name: 'Rapport_Annuel.html',
    content: '<h1>Confidentiel</h1><script>alert(1)</script>',
    mimeType: 'text/html',
  });
  const file = (await upRes.json()).file;

  // Anti-XSS : un fichier HTML demandé en inline est forcé en attachment
  const htmlSign = await (await h.callApi(`/api/drive-pro/files/${file.id}/signed-url`, { token: 'token-alice' })).json();
  const htmlMedia = await h.callApi(htmlSign.url);
  assert.equal(htmlMedia.status, 200);
  assert.ok((htmlMedia.headers.get('Content-Disposition') || '').startsWith('attachment;'));

  // Partager à Bob en mode 'viewer' (e-mail + nom StudyCloud requis)
  const shareRes = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'bob@enterprise.test', recipientName: 'Bob Collaborateur', permission: 'viewer' },
  });
  assert.equal(shareRes.status, 201);
  const recipientShare = (await shareRes.json()).share;

  // Bob (viewer) peut lire et obtenir une URL signée, mais ne peut PAS renommer (403)
  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}/signed-url`, { token: 'token-bob' })).status, 200);
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${file.id}`, { method: 'PATCH', token: 'token-bob', json: { name: 'Interdit.html' } })).status,
    403
  );

  // Alice passe Bob en 'editor' -> Bob peut renommer
  assert.equal(
    (await h.callApi(`/api/drive-pro/shares/user/${recipientShare.id}`, {
      method: 'PATCH',
      token: 'token-alice',
      json: { permission: 'editor' },
    })).status,
    200
  );
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${file.id}`, { method: 'PATCH', token: 'token-bob', json: { name: 'Rapport_Q4.html' } })).status,
    200
  );

  // Alice révoque Bob -> Bob perd immédiatement l'accès (404)
  assert.equal(
    (await h.callApi(`/api/drive-pro/shares/user/${recipientShare.id}`, { method: 'DELETE', token: 'token-alice' })).status,
    200
  );
  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}/signed-url`, { token: 'token-bob' })).status, 404);

  // Lien public révocable protégé par mot de passe
  const linkRes = await h.callApi('/api/drive-pro/shares/link', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, password: 'Secret2026!' },
  });
  assert.equal(linkRes.status, 201);
  const link = (await linkRes.json()).link;

  // GET public -> formulaire mot de passe (pas de lien de téléchargement exposé)
  const pageRes = await h.callApi(`/drive-share/${link.shareCode}`);
  assert.equal(pageRes.status, 200);
  const pageHtml = await pageRes.text();
  assert.ok(pageHtml.includes('type="password"'));
  assert.ok(!pageHtml.includes('/api/drive-pro/media/'));

  // Mauvais mot de passe -> 401
  const wrongUnlock = await h.callApi(`/drive-share/${link.shareCode}/unlock`, {
    method: 'POST',
    json: { password: 'WrongPassword' },
  });
  assert.equal(wrongUnlock.status, 401);

  // Bon mot de passe -> 200 avec lien signé valide
  const okUnlock = await h.callApi(`/drive-share/${link.shareCode}/unlock`, {
    method: 'POST',
    json: { password: 'Secret2026!' },
  });
  assert.equal(okUnlock.status, 200);
  const unlockedHtml = await okUnlock.text();
  assert.ok(unlockedHtml.includes('/api/drive-pro/media/'));

  // Révocation du lien -> 404 immédiat
  assert.equal(
    (await h.callApi(`/api/drive-pro/shares/link/${link.id}`, { method: 'DELETE', token: 'token-alice' })).status,
    200
  );
  assert.equal((await h.callApi(`/drive-share/${link.shareCode}`)).status, 404);
});

test('5. Corbeille logique, restauration, purge définitive R2 et comptage stockage unifié StudyCloud', async () => {
  const h = createDriveProHarness();

  const upRes = await h.uploadFile({
    token: 'token-alice',
    name: 'Archive_Factures.txt',
    content: 'A'.repeat(2048),
    mimeType: 'text/plain',
  });
  const file = (await upRes.json()).file;
  assert.equal(h.bucket.objects.size, 1);

  // Stockage mesuré >= 2048 octets
  const usageBefore = await computeDriveProStorageUsage(h.db, 'user_alice');
  assert.equal(usageBefore.r2FilesCount, 1);
  assert.equal(usageBefore.r2Bytes, 2048);

  // Mise en corbeille logique -> blob R2 conservé mais fichier retiré de la vue active
  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}`, { method: 'DELETE', token: 'token-alice' })).status, 200);
  assert.equal(h.bucket.objects.size, 1);
  const activeItems = await (await h.callApi('/api/drive-pro/items?scope=files', { token: 'token-alice' })).json();
  assert.equal(activeItems.files.length, 0);
  const trashItems = await (await h.callApi('/api/drive-pro/items?scope=trash', { token: 'token-alice' })).json();
  assert.equal(trashItems.files.length, 1);

  // Restauration depuis la corbeille
  assert.equal((await h.callApi(`/api/drive-pro/files/${file.id}/restore`, { method: 'POST', token: 'token-alice' })).status, 200);
  const restoredItems = await (await h.callApi('/api/drive-pro/items?scope=files', { token: 'token-alice' })).json();
  assert.equal(restoredItems.files.length, 1);

  // Suppression définitive -> purge R2 + D1 + recalcul quota StudyCloud appelé
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${file.id}?permanent=1`, { method: 'DELETE', token: 'token-alice' })).status,
    200
  );
  assert.equal(h.bucket.objects.size, 0);
  const usageAfter = await computeDriveProStorageUsage(h.db, 'user_alice');
  assert.equal(usageAfter.r2FilesCount, 0);
  assert.equal(usageAfter.r2Bytes, 0);
  assert.ok(h.getRecalcCalls() >= 2);
});

test('6. Anti-XSS strict (SVG/XML), Unicode RFC 5987, HTTP Range 206/416, corbeille /media 404, malware.exe. & 0-byte .gitkeep', async () => {
  const h = createDriveProHarness();

  // Contournements d'extensions bloqués (point final, scripts, macros Office)
  for (const badName of ['malware.exe.', 'dropper.js', 'macro.docm', 'shell.sh', 'backdoor.php']) {
    const r = await h.uploadFile({
      token: 'token-alice',
      name: badName,
      content: 'payload',
      mimeType: 'application/octet-stream',
    });
    assert.equal(r.status, 400, `Devrait bloquer ${badName}`);
  }

  // Fichier 0 octet autorisé (.gitkeep lors d'un import de dossier)
  const emptyRes = await h.uploadFile({
    token: 'token-alice',
    name: '.gitkeep',
    content: new Uint8Array(0),
    mimeType: 'text/plain',
  });
  assert.equal(emptyRes.status, 201);

  // SVG & XML forcés en attachment + application/octet-stream + CSP sandbox (anti-XSS)
  for (const item of [
    { name: 'logo.svg', mime: 'image/svg+xml', content: '<svg onload="alert(1)"></svg>' },
    { name: 'feed.xml', mime: 'application/xml', content: '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>' },
  ]) {
    const up = await h.uploadFile({ token: 'token-alice', name: item.name, content: item.content, mimeType: item.mime });
    assert.equal(up.status, 201);
    const f = (await up.json()).file;
    const sign = await (await h.callApi(`/api/drive-pro/files/${f.id}/signed-url`, { token: 'token-alice' })).json();
    const res = await h.callApi(sign.url);
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('Content-Disposition') || '').startsWith('attachment;'), `${item.name} doit être en attachment`);
    assert.equal(res.headers.get('Content-Type'), 'application/octet-stream');
    assert.equal(res.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
    assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
  }

  // Nom Unicode (> Latin-1 : — € ’ é) : ne crash jamais HTTP 500 + RFC 5987 filename* + Range 206/416
  const uniUp = await h.uploadFile({
    token: 'token-alice',
    name: 'Rapport — Budget €’2026.txt',
    content: '0123456789ABCDEF',
    mimeType: 'text/plain',
  });
  assert.equal(uniUp.status, 201);
  const uniFile = (await uniUp.json()).file;
  const uniSign = await (await h.callApi(`/api/drive-pro/files/${uniFile.id}/signed-url`, { token: 'token-alice' })).json();

  const uniRes = await h.callApi(uniSign.url);
  assert.equal(uniRes.status, 200);
  const cd = uniRes.headers.get('Content-Disposition') || '';
  assert.ok(cd.includes("filename*=UTF-8''"), `RFC 5987 attendu dans ${cd}`);
  assert.equal(uniRes.headers.get('Accept-Ranges'), 'bytes');

  // HTTP Range 206 Partial Content
  const rangeRes = await h.callApi(uniSign.url, { headers: { Range: 'bytes=0-3' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('Content-Range'), 'bytes 0-3/16');
  assert.equal(await rangeRes.text(), '0123');

  // HTTP Range hors limites -> 416
  const badRangeRes = await h.callApi(uniSign.url, { headers: { Range: 'bytes=999-1000' } });
  assert.equal(badRangeRes.status, 416);

  // Après mise en corbeille, une URL déjà signée retourne immédiatement 404
  assert.equal((await h.callApi(`/api/drive-pro/files/${uniFile.id}`, { method: 'DELETE', token: 'token-alice' })).status, 200);
  assert.equal((await h.callApi(uniSign.url)).status, 404);
  assert.equal((await h.callApi(`/api/drive-pro/files/${uniFile.id}/signed-url`, { token: 'token-alice' })).status, 404);
});

test('7. Anti-escalade collaborateur editor, anti-fuite breadcrumbs & copyFile sécurisé', async () => {
  const h = createDriveProHarness();

  // Alice crée PrivateRoot > SharedSub > DeepChild + SecretSibling
  const privRes = await h.callApi('/api/drive-pro/folders', { method: 'POST', token: 'token-alice', json: { name: 'Secret_Direction' } });
  const privRoot = (await privRes.json()).folder;
  const sharedRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Projet_Commun', parentFolderId: privRoot.id },
  });
  const sharedFolder = (await sharedRes.json()).folder;
  const childRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Sous_Dossier', parentFolderId: sharedFolder.id },
  });
  const childFolder = (await childRes.json()).folder;
  const secretSibRes = await h.callApi('/api/drive-pro/folders', { method: 'POST', token: 'token-alice', json: { name: 'RH_Prive' } });
  const secretSibling = (await secretSibRes.json()).folder;

  const docRes = await h.uploadFile({
    token: 'token-alice',
    name: 'Plan.txt',
    content: 'Contenu collaboratif',
    mimeType: 'text/plain',
    folderId: childFolder.id,
  });
  const sharedFile = (await docRes.json()).file;

  // Alice partage SharedSub à Bob en mode editor (e-mail + nom StudyCloud)
  const shareFolderRes = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'folder', resourceId: sharedFolder.id, recipient: 'bob@enterprise.test', recipientName: 'Bob Collaborateur', permission: 'editor' },
  });
  assert.equal(shareFolderRes.status, 201);

  // Anti-fuite breadcrumbs : Bob ouvrant DeepChild ne voit PAS Secret_Direction
  const bobItems = await (await h.callApi(`/api/drive-pro/items?folderId=${childFolder.id}`, { token: 'token-bob' })).json();
  const crumbNames = (bobItems.breadcrumbs || []).map((b: any) => b.name);
  assert.deepEqual(crumbNames, ['Projet_Commun', 'Sous_Dossier']);
  assert.ok(!crumbNames.includes('Secret_Direction'));

  // Anti-fuite locationPath dans details
  const bobDetails = await (await h.callApi(`/api/drive-pro/files/${sharedFile.id}/details`, { token: 'token-bob' })).json();
  assert.ok(!String(bobDetails.file.locationPath).includes('Secret_Direction'));

  // Anti-escalade editor : Bob ne peut déplacer ni dossier ni fichier vers la racine d'Alice ou RH_Prive (403)
  assert.equal(
    (await h.callApi(`/api/drive-pro/folders/${childFolder.id}`, {
      method: 'PATCH',
      token: 'token-bob',
      json: { parentFolderId: null },
    })).status,
    403
  );
  assert.equal(
    (await h.callApi(`/api/drive-pro/folders/${childFolder.id}`, {
      method: 'PATCH',
      token: 'token-bob',
      json: { parentFolderId: secretSibling.id },
    })).status,
    403
  );
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${sharedFile.id}`, {
      method: 'PATCH',
      token: 'token-bob',
      json: { folderId: secretSibling.id },
    })).status,
    403
  );
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${sharedFile.id}`, {
      method: 'PATCH',
      token: 'token-bob',
      json: { folderId: null },
    })).status,
    403
  );

  // Déplacement à l'intérieur du dossier partagé (vers sharedFolder) reste autorisé pour editor (200)
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${sharedFile.id}`, {
      method: 'PATCH',
      token: 'token-bob',
      json: { folderId: sharedFolder.id },
    })).status,
    200
  );

  // copyFile sur fichier partagé : destination explicite vers dossier d'Alice bloquée (403), copie par défaut va à la racine de Bob (folderId = null)
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${sharedFile.id}/copy`, {
      method: 'POST',
      token: 'token-bob',
      json: { folderId: secretSibling.id },
    })).status,
    403
  );
  const bobCopyRes = await h.callApi(`/api/drive-pro/files/${sharedFile.id}/copy`, {
    method: 'POST',
    token: 'token-bob',
    json: {},
  });
  assert.equal(bobCopyRes.status, 201);
  const bobCopy = (await bobCopyRes.json()).file;
  assert.equal(bobCopy.folderId, null);
  assert.equal(bobCopy.name, 'Plan (2).txt');

  // Une seconde copie génère automatiquement Plan (3).txt sans collision
  const bobCopy2Res = await h.callApi(`/api/drive-pro/files/${sharedFile.id}/copy`, {
    method: 'POST',
    token: 'token-bob',
    json: {},
  });
  assert.equal(bobCopy2Res.status, 201);
  assert.equal((await bobCopy2Res.json()).file.name, 'Plan (3).txt');
});

test('8. Versioning post-restauration (v3 sans doublon), doublon PATCH 409 et sécurité batch', async () => {
  const h = createDriveProHarness();

  const v1 = (await (await h.uploadFile({ token: 'token-alice', name: 'Spec.txt', content: 'v1', mimeType: 'text/plain' })).json()).file;
  const v2 = (await (await h.uploadFile({ token: 'token-alice', name: 'Spec.txt', content: 'v2', mimeType: 'text/plain', conflictStrategy: 'replace' })).json()).file;
  assert.equal(v2.versionNumber, 2);

  const det1 = await (await h.callApi(`/api/drive-pro/files/${v1.id}/details`, { token: 'token-alice' })).json();
  const ver1 = det1.versions.find((v: any) => v.versionNumber === 1);
  assert.equal((await h.callApi(`/api/drive-pro/files/${v1.id}/versions/${ver1.id}/restore`, { method: 'POST', token: 'token-alice' })).status, 200);

  // Remplacer après restauration v1 doit créer v3 (et non un second v2)
  const v3Res = await h.uploadFile({ token: 'token-alice', name: 'Spec.txt', content: 'v3', mimeType: 'text/plain', conflictStrategy: 'replace' });
  assert.equal(v3Res.status, 200);
  const v3 = (await v3Res.json()).file;
  assert.equal(v3.versionNumber, 3);

  // Doublon lors d'un PATCH renommage -> 409
  const otherFile = (await (await h.uploadFile({ token: 'token-alice', name: 'Autre.txt', content: 'x', mimeType: 'text/plain' })).json()).file;
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${otherFile.id}`, { method: 'PATCH', token: 'token-alice', json: { name: 'Spec.txt' } })).status,
    409
  );

  // Batch favorite cross-tenant bloqué (Bob ne peut pas ajouter le fichier privé d'Alice en favori)
  const bobBatchFav = await (await h.callApi('/api/drive-pro/batch', {
    method: 'POST',
    token: 'token-bob',
    json: { action: 'favorite', items: [{ type: 'file', id: v1.id }] },
  })).json();
  assert.equal(bobBatchFav.affected, 0);

  // Batch trash -> restore -> delete_permanent pour Alice
  const trashRes = await (await h.callApi('/api/drive-pro/batch', {
    method: 'POST',
    token: 'token-alice',
    json: { action: 'trash', items: [{ type: 'file', id: otherFile.id }] },
  })).json();
  assert.equal(trashRes.affected, 1);

  const restoreRes = await (await h.callApi('/api/drive-pro/batch', {
    method: 'POST',
    token: 'token-alice',
    json: { action: 'restore', items: [{ type: 'file', id: otherFile.id }] },
  })).json();
  assert.equal(restoreRes.affected, 1);

  const permRes = await (await h.callApi('/api/drive-pro/batch', {
    method: 'POST',
    token: 'token-alice',
    json: { action: 'delete_permanent', items: [{ type: 'file', id: otherFile.id }] },
  })).json();
  assert.equal(permRes.affected, 1);
});

test('9. Liens publics PBKDF2 v2, dossier récursif, sécurité headers/expiration 410, refus corbeille/userId & activities SQL', async () => {
  const h = createDriveProHarness();

  // Arborescence dossier + sous-dossier + fichier imbriqué
  const rootDir = (await (await h.callApi('/api/drive-pro/folders', { method: 'POST', token: 'token-alice', json: { name: 'Kit_Client' } })).json()).folder;
  const subDir = (await (await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: { name: 'Maquettes', parentFolderId: rootDir.id },
  })).json()).folder;
  await h.uploadFile({ token: 'token-alice', name: 'Brief.txt', content: 'Brief', mimeType: 'text/plain', folderId: rootDir.id });
  const nestedFile = (await (await h.uploadFile({ token: 'token-alice', name: 'Hero.txt', content: 'Hero', mimeType: 'text/plain', folderId: subDir.id })).json()).file;

  // Refus partage par userId brut (seule une adresse e-mail valide est acceptée)
  assert.equal(
    (await h.callApi('/api/drive-pro/shares/user', {
      method: 'POST',
      token: 'token-alice',
      json: { resourceType: 'folder', resourceId: rootDir.id, recipient: 'user_bob', permission: 'viewer' },
    })).status,
    400
  );

  // Refus expiration déjà passée -> 400
  assert.equal(
    (await h.callApi('/api/drive-pro/shares/link', {
      method: 'POST',
      token: 'token-alice',
      json: { resourceType: 'folder', resourceId: rootDir.id, expiresAt: Date.now() - 5000 },
    })).status,
    400
  );

  // Lien public protégé par mot de passe sur dossier (vérifie PBKDF2 v2:, masquage titre/email avant unlock, headers sécurité, listing récursif)
  const linkRes = await h.callApi('/api/drive-pro/shares/link', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'folder', resourceId: rootDir.id, password: '  ProPass2026!  ' },
  });
  assert.equal(linkRes.status, 201);
  const link = (await linkRes.json()).link;

  // Vérifier en D1 que le hash est bien en PBKDF2 v2:
  const shareRow: any = await h.db.prepare('SELECT password_hash FROM dp_shares WHERE id = ?').bind(link.id).first();
  assert.ok(String(shareRow.password_hash).startsWith('v2:'), `Hash PBKDF2 v2 attendu, reçu: ${shareRow.password_hash}`);

  // Avant unlock : pas de fuite du titre confidentiel ni de l'e-mail du propriétaire + headers sécurité stricts
  const lockedPage = await h.callApi(`/drive-share/${link.shareCode}`);
  assert.equal(lockedPage.status, 200);
  assert.equal(lockedPage.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(lockedPage.headers.get('Referrer-Policy'), 'no-referrer');
  assert.ok((lockedPage.headers.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"));
  const lockedHtml = await lockedPage.text();
  assert.ok(!lockedHtml.includes('Kit_Client'), 'Le titre ne doit pas fuiter avant le mot de passe');
  assert.ok(!lockedHtml.includes('alice@enterprise.test'), 'L’e-mail du propriétaire ne doit jamais être exposé publiquement');

  // Sous-chemin inconnu -> 404
  assert.equal((await h.callApi(`/drive-share/${link.shareCode}/anything`)).status, 404);

  // Unlock avec mot de passe -> liste récursivement Brief.txt ET Maquettes/Hero.txt
  const unlockedRes = await h.callApi(`/drive-share/${link.shareCode}/unlock`, {
    method: 'POST',
    json: { password: 'ProPass2026!' },
  });
  assert.equal(unlockedRes.status, 200);
  const unlockedHtml = await unlockedRes.text();
  assert.ok(unlockedHtml.includes('Kit_Client'));
  assert.ok(unlockedHtml.includes('Brief.txt'));
  assert.ok(unlockedHtml.includes('Maquettes/Hero.txt'), 'Le sous-dossier imbriqué doit être listé');

  // Lien expiré -> 410 et sans fuite du titre
  await h.db.prepare('UPDATE dp_shares SET expires_at = ? WHERE id = ?').bind(Date.now() - 1000, link.id).run();
  const expiredRes = await h.callApi(`/drive-share/${link.shareCode}`);
  assert.equal(expiredRes.status, 410);
  const expiredHtml = await expiredRes.text();
  assert.ok(!expiredHtml.includes('Kit_Client'));

  // Refus de partager un fichier placé en corbeille -> 400
  assert.equal((await h.callApi(`/api/drive-pro/files/${nestedFile.id}`, { method: 'DELETE', token: 'token-alice' })).status, 200);
  assert.equal(
    (await h.callApi('/api/drive-pro/shares/link', {
      method: 'POST',
      token: 'token-alice',
      json: { resourceType: 'file', resourceId: nestedFile.id },
    })).status,
    400
  );

  // Purge définitive + vérification que GET /activities?action=trash inclut delete_permanent filtré en SQL
  assert.equal(
    (await h.callApi(`/api/drive-pro/files/${nestedFile.id}?permanent=1`, { method: 'DELETE', token: 'token-alice' })).status,
    200
  );
  const actsRes = await (await h.callApi('/api/drive-pro/activities?action=trash&limit=10', { token: 'token-alice' })).json();
  assert.ok(actsRes.activities.some((a: any) => a.action === 'delete_permanent'));
  assert.ok(actsRes.activities.every((a: any) => ['trash', 'delete_permanent', 'empty_trash', 'restore', 'restore_version'].includes(a.action)));
});

test('10. Double vérification partage (e-mail + nom anti-énumération), avatar StudyCloud, notifications on/off & vidage activités lié au stockage', async () => {
  const h = createDriveProHarness();

  // Bootstrap renvoie bien la vraie photo de profil (users.avatar_url) et notificationsEnabled = true
  const boot1 = await (await h.callApi('/api/drive-pro/bootstrap', { token: 'token-alice' })).json();
  assert.equal(boot1.user.avatarUrl, 'https://cdn.studycloud.test/avatars/alice.png');
  assert.equal(boot1.preferences.notificationsEnabled, true);

  // Créer un fichier pour tester le partage double vérification
  const up = await h.uploadFile({
    token: 'token-alice',
    name: 'Confidentiel.txt',
    content: 'Document entreprise',
    mimeType: 'text/plain',
  });
  const file = (await up.json()).file;

  // 1) Sans nom StudyCloud -> 400
  const noName = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'bob@enterprise.test', permission: 'viewer' },
  });
  assert.equal(noName.status, 400);

  // 2) Bon e-mail + mauvais nom -> 404 avec le MÊME message anti-énumération qu'un e-mail inexistant
  const wrongNameRes = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'bob@enterprise.test', recipientName: 'Faux Nom', permission: 'viewer' },
  });
  const unknownEmailRes = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'inconnu@enterprise.test', recipientName: 'Faux Nom', permission: 'viewer' },
  });
  assert.equal(wrongNameRes.status, 404);
  assert.equal(unknownEmailRes.status, 404);
  assert.equal((await wrongNameRes.json()).error, (await unknownEmailRes.json()).error);

  // 3) Bon e-mail + nom valide (insensible casse/espaces) -> 201 + recalcul stockage
  const recalcBeforeShare = h.getRecalcCalls();
  const okShare = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'BOB@enterprise.test', recipientName: '  bob   collaborateur  ', permission: 'viewer' },
  });
  assert.equal(okShare.status, 201);
  assert.ok(h.getRecalcCalls() > recalcBeforeShare);

  // 4) Désactivation persistante des notifications + échelle de cartes bornée [50..100] en D1
  const prefRes = await h.callApi('/api/drive-pro/preferences', {
    method: 'PUT',
    token: 'token-alice',
    json: { notificationsEnabled: false, cardScale: 20 },
  });
  assert.equal(prefRes.status, 200);
  const prefJson = await prefRes.json();
  assert.equal(prefJson.preferences.cardScale, 50);
  const prefRes2 = await h.callApi('/api/drive-pro/preferences', {
    method: 'PUT',
    token: 'token-alice',
    json: { cardScale: 75 },
  });
  assert.equal(prefRes2.status, 200);
  const boot2 = await (await h.callApi('/api/drive-pro/bootstrap', { token: 'token-alice' })).json();
  assert.equal(boot2.preferences.notificationsEnabled, false);
  assert.equal(boot2.preferences.cardScale, 75);

  // 5) Vider toutes les activités / notifications -> purge D1 réelle + baisse du stockage comptabilisé + recalcul quota
  const usageBeforeClear = await computeDriveProStorageUsage(h.db, 'user_alice');
  const actsBefore = await (await h.callApi('/api/drive-pro/activities', { token: 'token-alice' })).json();
  assert.ok(actsBefore.activities.length >= 2);

  const recalcBeforeClear = h.getRecalcCalls();
  const clearRes = await h.callApi('/api/drive-pro/activities', {
    method: 'DELETE',
    token: 'token-alice',
  });
  assert.equal(clearRes.status, 200);
  const clearJson = await clearRes.json();
  assert.ok(clearJson.cleared >= 2);
  assert.ok(h.getRecalcCalls() > recalcBeforeClear);

  const usageAfterClear = await computeDriveProStorageUsage(h.db, 'user_alice');
  assert.ok(usageAfterClear.d1RowsCount < usageBeforeClear.d1RowsCount, 'Les lignes D1 doivent diminuer après purge des activités');
  assert.ok(usageAfterClear.totalBytes < usageBeforeClear.totalBytes, 'Le stockage total doit diminuer après purge des activités');

  const actsAfter = await (await h.callApi('/api/drive-pro/activities', { token: 'token-alice' })).json();
  assert.equal(actsAfter.activities.length, 0);
  const boot3 = await (await h.callApi('/api/drive-pro/bootstrap', { token: 'token-alice' })).json();
  assert.equal(boot3.recentActivities.length, 0);
});

test('11. Personnalisation des modèles de dossiers 3D (D1, réinitialisation, isolation & anti-XSS strict)', async () => {
  const h = createDriveProHarness();

  // 1) Création d'un dossier personnalisé Modèle 2 (Bicolore + Badge)
  const createRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: {
      name: 'Finances 2026',
      categoryTag: 'documents',
      color: '#29B8D7',
      folderStyle: {
        model: 2,
        variantId: 'm2-2',
        primaryColor: '#29b8d7',
        secondaryColor: '#cee4fd',
        badge: 'FINANCES 2026',
        textDark: true,
      },
    },
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.folder.color, '#29B8D7');
  assert.equal(created.folder.folderStyle.model, 2);
  assert.equal(created.folder.folderStyle.badge, 'FINANCES 2026');

  // 2) Vérifier persistance D1 lors du listage
  const list1 = await (await h.callApi('/api/drive-pro/items?scope=files', { token: 'token-alice' })).json();
  const persisted = list1.folders.find((f: any) => f.id === created.folder.id);
  assert.ok(persisted);
  assert.equal(persisted.folderStyle.model, 2);
  assert.equal(persisted.folderStyle.primaryColor, '#29B8D7');
  assert.equal(persisted.folderStyle.secondaryColor, '#CEE4FD');

  // 3) Sécurité : payload malveillant XSS / injection dans folderStyle -> strictement nettoyé
  const xssRes = await h.callApi('/api/drive-pro/folders', {
    method: 'POST',
    token: 'token-alice',
    json: {
      name: 'Test Securite',
      folderStyle: {
        model: 99,
        variantId: '../<script>',
        primaryColor: 'javascript:alert(1)',
        secondaryColor: 'expression(bad)',
        badge: '<script>alert("xss")</script>SAFE',
        iconType: '../../etc/passwd',
      },
    },
  });
  assert.equal(xssRes.status, 201);
  const xssFolder = (await xssRes.json()).folder;
  assert.equal(xssFolder.color, '#F4B94F');
  assert.equal(xssFolder.folderStyle, null); // model retombé à 0 + couleur par défaut -> null propre

  // 4) Modification d'un dossier vers Modèle 3 + contrôle d'accès Bob refusé
  const bobForbidden = await h.callApi(`/api/drive-pro/folders/${created.folder.id}`, {
    method: 'PATCH',
    token: 'token-bob',
    json: {
      folderStyle: { model: 3, primaryColor: '#18C76A', iconType: 'flask' },
    },
  });
  assert.equal(bobForbidden.status, 404);

  const patchM3 = await h.callApi(`/api/drive-pro/folders/${created.folder.id}`, {
    method: 'PATCH',
    token: 'token-alice',
    json: {
      folderStyle: {
        model: 3,
        variantId: 'm3-6',
        primaryColor: '#18c76a',
        iconType: 'flask',
        badge: '<b>TEST</b>',
      },
    },
  });
  assert.equal(patchM3.status, 200);
  const patchedM3 = (await patchM3.json()).folder;
  assert.equal(patchedM3.folderStyle.model, 3);
  assert.equal(patchedM3.folderStyle.iconType, 'flask');
  assert.ok(!String(patchedM3.folderStyle.badge || '').includes('<'));

  // 5) Réinitialisation vers le dossier jaune classique (folderStyle: null)
  const resetRes = await h.callApi(`/api/drive-pro/folders/${created.folder.id}`, {
    method: 'PATCH',
    token: 'token-alice',
    json: { folderStyle: null },
  });
  assert.equal(resetRes.status, 200);
  const resetFolder = (await resetRes.json()).folder;
  assert.equal(resetFolder.color, '#F4B94F');
  assert.equal(resetFolder.folderStyle, null);
});

test('12. Import direct depuis liens partagés (opt-in D1 isolé, classement auto, anti-malware, quota & rapport par fichier)', async () => {
  const h = createDriveProHarness();

  // 1) Par défaut, allowShareImport est STRICTEMENT DÉSACTIVÉ (false) pour tous les utilisateurs
  const bootDefault = await (await h.callApi('/api/drive-pro/bootstrap', { token: 'token-alice' })).json();
  assert.equal(bootDefault.preferences.allowShareImport, false);
  assert.equal(await getDriveProShareImportEnabled(h.db, 'user_alice'), false);
  assert.equal(await getDriveProShareImportEnabled(h.db, 'user_bob'), false);

  // 2) Alice active l'option dans ses paramètres -> activée UNIQUEMENT pour Alice (jamais pour Bob !)
  const enableRes = await h.callApi('/api/drive-pro/preferences', {
    method: 'PUT',
    token: 'token-alice',
    json: { allowShareImport: true },
  });
  assert.equal(enableRes.status, 200);
  const enableData = await enableRes.json();
  assert.equal(enableData.preferences.allowShareImport, true);
  assert.equal(await getDriveProShareImportEnabled(h.db, 'user_alice'), true);
  assert.equal(await getDriveProShareImportEnabled(h.db, 'user_bob'), false);

  // 3) Import d'un lot mixte : PNG valide + PDF authentique + exécutable .exe + faux PDF HTML + SVG XSS + fichier vide
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).buffer;
  const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF').buffer;
  const exeBytes = new TextEncoder().encode('MZ\x90\x00FAKE_EXE_PAYLOAD').buffer;
  const fakePdfHtml = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>').buffer;
  const xssSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').buffer;

  const summary = await importSharedFilesIntoDrivePro({
    db: h.db,
    rawEnv: { BUCKET: h.bucket },
    userId: 'user_alice',
    shareId: 'share_test_99',
    shareTitle: 'Cours <script>Physique</script> 2026',
    items: [
      { fileId: 'f1', name: 'schema.png', mimeType: 'image/png', bytes: pngBytes },
      { fileId: 'f2', name: 'chapitre1.pdf', mimeType: 'application/pdf', bytes: pdfBytes },
      { fileId: 'f3', name: 'malware.exe', mimeType: 'application/octet-stream', bytes: exeBytes },
      { fileId: 'f4', name: 'piege.pdf', mimeType: 'application/pdf', bytes: fakePdfHtml },
      { fileId: 'f5', name: 'xss.svg', mimeType: 'image/svg+xml', bytes: xssSvg },
      { fileId: 'f6', name: 'manquant.jpg', mimeType: 'image/jpeg', bytes: null, missingReason: 'Objet R2 absent' },
    ],
    checkStorageQuota: async () => ({
      allowed: true,
      totalAllowedBytes: 100 * 1024 * 1024,
      totalUsedBytes: 0,
      remainingBytes: 100 * 1024 * 1024,
      totalAllowedMb: 100,
      totalUsedMb: 0,
    }),
  });

  // Seuls les 2 fichiers sains doivent être importés ; les 4 fichiers dangereux/manquants sont explicitement signalés
  assert.equal(summary.importedCount, 2);
  assert.equal(summary.failedCount, 4);
  assert.equal(summary.parentFolderName, 'Partages reçus');
  assert.ok(!summary.folderName.includes('<') && !summary.folderName.includes('>'), 'Folder name must be sanitized against XSS');

  const resById = new Map(summary.results.map((r) => [r.fileId, r]));
  assert.equal(resById.get('f1')?.ok, true);
  assert.equal(resById.get('f1')?.categoryTag, 'images');
  assert.equal(resById.get('f2')?.ok, true);
  assert.equal(resById.get('f2')?.categoryTag, 'documents');
  assert.equal(resById.get('f3')?.ok, false);
  assert.equal(resById.get('f3')?.code, 'BLOCKED_EXTENSION');
  assert.equal(resById.get('f4')?.ok, false);
  assert.equal(resById.get('f4')?.code, 'SECURITY_BLOCKED');
  assert.equal(resById.get('f5')?.ok, false);
  assert.equal(resById.get('f5')?.code, 'SECURITY_BLOCKED');
  assert.equal(resById.get('f6')?.ok, false);
  assert.equal(resById.get('f6')?.code, 'SOURCE_MISSING');

  // 4) Isolation stricte multi-comptes : les fichiers importés n'apparaissent QUE chez Alice, ZERO chez Bob !
  const aliceImages = await (await h.callApi('/api/drive-pro/items?scope=files&category=images', { token: 'token-alice' })).json();
  assert.equal(aliceImages.files.some((f: any) => f.name === 'schema.png'), true);
  const bobItems = await (await h.callApi('/api/drive-pro/items?scope=files&category=files', { token: 'token-bob' })).json();
  assert.equal(bobItems.files.length, 0);
  assert.equal(bobItems.folders.length, 0);

  // 5) Contrôle strict du quota : si le quota est insuffisant, refus propre + aucune écriture R2 orpheline
  const r2CountBefore = h.bucket.objects.size;
  const quotaBlocked = await importSharedFilesIntoDrivePro({
    db: h.db,
    rawEnv: { BUCKET: h.bucket },
    userId: 'user_alice',
    shareId: 'share_test_100',
    shareTitle: 'Gros Dossier',
    items: [{ fileId: 'f7', name: 'autre.pdf', mimeType: 'application/pdf', bytes: pdfBytes }],
    checkStorageQuota: async () => ({
      allowed: false,
      totalAllowedBytes: 100,
      totalUsedBytes: 100,
      remainingBytes: 0,
      totalAllowedMb: 1,
      totalUsedMb: 1,
      error: 'Espace de stockage saturé',
    }),
  });
  assert.equal(quotaBlocked.importedCount, 0);
  assert.equal(quotaBlocked.failedCount, 1);
  assert.equal(quotaBlocked.results[0].code, 'STORAGE_QUOTA_EXCEEDED');
  assert.equal(h.bucket.objects.size, r2CountBefore);
});
