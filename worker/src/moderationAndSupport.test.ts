import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateSupportImageUpload,
  handleModerationAndSupportRoutes,
  resetModerationSchemaCacheForTests,
  isUserShopBlocked,
  isSharedFolderPublicBlocked,
  PUBLIC_LINK_BLOCKED_MESSAGE,
} from './moderationAndSupport';

// Petit mock D1 en mémoire basé sur SQLite natif de Node (ou mock léger pour valider la logique pure)
test('validateSupportImageUpload accepte uniquement JPEG, PNG, WEBP <= 5 Mo et bloque tout autre format', () => {
  const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  assert.equal(validateSupportImageUpload(validJpeg, 'image/jpeg', 'capture.jpg').valid, true);

  const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(validateSupportImageUpload(validPng, 'image/png', 'screen.png').valid, true);

  const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(validateSupportImageUpload(validWebp, 'image/webp', 'photo.webp').valid, true);

  // Bloquer PDF
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  assert.equal(validateSupportImageUpload(pdfBytes, 'application/pdf', 'doc.pdf').valid, false);
  // Bloquer PDF renommé en .jpg !
  assert.equal(validateSupportImageUpload(pdfBytes, 'image/jpeg', 'fake.jpg').valid, false);

  // Bloquer SVG (XSS)
  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(validateSupportImageUpload(svgBytes, 'image/svg+xml', 'evil.svg').valid, false);

  // Bloquer ZIP
  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  assert.equal(validateSupportImageUpload(zipBytes, 'application/zip', 'archive.zip').valid, false);

  // Bloquer image > 5 Mo
  const hugeJpeg = new Uint8Array(5 * 1024 * 1024 + 10);
  hugeJpeg[0] = 0xff;
  hugeJpeg[1] = 0xd8;
  hugeJpeg[2] = 0xff;
  assert.equal(validateSupportImageUpload(hugeJpeg, 'image/jpeg', 'huge.jpg').valid, false);
});

test('Routes admin refusent les appels sans X-Admin-Key valide', async () => {
  resetModerationSchemaCacheForTests();
  const dummyDb = {
    prepare: () => ({
      bind: () => ({ run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) }),
      run: async () => ({}),
      first: async () => null,
      all: async () => ({ results: [] }),
    }),
  };
  const req = new Request('https://api-worker.dkd-technologies.com/api/admin/moderation/reports', {
    method: 'GET',
    headers: { 'X-Admin-Key': 'wrong-secret' },
  });
  const res = await handleModerationAndSupportRoutes(
    req,
    new URL(req.url),
    '/api/admin/moderation/reports',
    'GET',
    {
      db: dummyDb,
      rawEnv: { ADMIN_API_SECRET: 'real-secret-123' },
      origin: 'https://dashboard.example.com',
      getAuthUser: async () => null,
      jsonResponse: (d, s = 200) => new Response(JSON.stringify(d), { status: s }),
      errorResponse: (m, s = 400) => new Response(JSON.stringify({ error: m }), { status: s }),
    }
  );
  assert.ok(res);
  assert.equal(res!.status, 403);
});

test('isUserShopBlocked et isSharedFolderPublicBlocked détectent les blocages de manière cohérente', async () => {
  resetModerationSchemaCacheForTests();
  const mockDb = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return {
            run: async () => ({ success: true }),
            all: async () => ({ results: [] }),
            first: async () => {
              if (sql.includes('FROM user_moderation_restrictions') && args[0] === 'seller-blocked') {
                return {
                  user_id: 'seller-blocked',
                  shop_blocked: 1,
                  shop_block_reason: 'Produits contrefaits',
                  shop_blocked_at: '2026-11-28T10:00:00Z',
                  resource_publish_blocked: 0,
                  public_link_blocked: 0,
                };
              }
              if (sql.includes('FROM shared_folders') && args[0] === 'share-blocked') {
                return {
                  id: 'share-blocked',
                  user_id: 'u1',
                  public_blocked: 1,
                  public_block_reason: PUBLIC_LINK_BLOCKED_MESSAGE,
                };
              }
              return null;
            },
          };
        },
        run: async () => ({ success: true }),
        first: async () => null,
        all: async () => ({ results: [] }),
      };
    },
  };

  const shopCheck = await isUserShopBlocked(mockDb, 'seller-blocked');
  assert.equal(shopCheck.blocked, true);
  assert.equal(shopCheck.reason, 'Produits contrefaits');

  const okShop = await isUserShopBlocked(mockDb, 'seller-clean');
  assert.equal(okShop.blocked, false);

  const linkCheck = await isSharedFolderPublicBlocked(mockDb, 'share-blocked');
  assert.equal(linkCheck.blocked, true);
  assert.ok(linkCheck.reason.includes("violation des règles d'utilisation"));
});
