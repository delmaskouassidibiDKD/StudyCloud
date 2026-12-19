import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  handleDriveProRoutes,
  computeDriveProStorageUsage,
  DriveProWorkerDeps,
} from '../worker/src/drivePro';

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT UNIQUE
    );
    INSERT INTO users (id, name, email) VALUES
      ('user_alice', 'Alice Pro', 'alice@enterprise.test'),
      ('user_bob', 'Bob Collaborateur', 'bob@enterprise.test'),
      ('user_charlie', 'Charlie Externe', 'charlie@enterprise.test');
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
    async get(key: string) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        key,
        size: item.bytes.byteLength,
        body: item.bytes,
        httpMetadata: item.httpMetadata,
        customMetadata: item.customMetadata,
        async arrayBuffer() {
          return item.bytes.buffer.slice(item.bytes.byteOffset, item.bytes.byteOffset + item.bytes.byteLength);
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
    conflictStrategy?: 'ask' | 'replace' | 'keep_both';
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

  // Partager à Bob en mode 'viewer'
  const shareRes = await h.callApi('/api/drive-pro/shares/user', {
    method: 'POST',
    token: 'token-alice',
    json: { resourceType: 'file', resourceId: file.id, recipient: 'bob@enterprise.test', permission: 'viewer' },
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
