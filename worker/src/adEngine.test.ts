import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCreativeMode,
  sanitizeAdOverrideEntry,
  sanitizePerProductOverridesMap,
  resolveProductAdCreative,
} from './adEngine';

test('normalizeCreativeMode respects explicit mode and falls back safely', () => {
  assert.equal(normalizeCreativeMode('per_product'), 'per_product');
  assert.equal(normalizeCreativeMode('PER_PRODUCT'), 'per_product');
  assert.equal(normalizeCreativeMode('global', { p1: { headline: 'Stale' } }), 'global');
  assert.equal(normalizeCreativeMode('', { p1: { headline: 'Legacy' } }), 'per_product');
  assert.equal(normalizeCreativeMode('unknown_mode'), 'global');
});

test('sanitizeAdOverrideEntry normalizes camelCase/snake_case, strips unsafe values, and validates flash prices', () => {
  const clean = sanitizeAdOverrideEntry({
    headline: ' <script>Promo</script>   Rentrée ',
    subtitle: 'Livraison <b>24h</b>',
    badge: 'TOP',
    cta: 'Commander',
    theme: 'flash_neon_pulse',
    flash_theme: 'xmas_emerald',
    image_url: 'https://cdn.example.com/card.webp',
    flash_original_price: 20000,
    flash_promo_price: 15000,
  });

  assert.equal(clean.error, undefined);
  assert.deepEqual(clean.entry, {
    headline: 'scriptPromo/script Rentrée',
    subtitle: 'Livraison b24h/b',
    badge: 'TOP',
    cta: 'Commander',
    theme: 'flash_neon_pulse',
    flashTheme: 'xmas_emerald',
    imageUrl: 'https://cdn.example.com/card.webp',
    flashOriginalPrice: 20000,
    flashPromoPrice: 15000,
    flashDiscountPct: 25,
  });

  const unsafe = sanitizeAdOverrideEntry({
    theme: 'invalid_theme_xyz',
    flashTheme: 'also_invalid',
    imageUrl: 'javascript:alert(1)',
    headline: 'Produit sûr',
  });
  assert.equal(unsafe.error, undefined);
  assert.deepEqual(unsafe.entry, { headline: 'Produit sûr' });

  const protocolRel = sanitizeAdOverrideEntry({
    imageUrl: '//evil.example/payload.png',
    headline: 'Test rel',
  });
  assert.deepEqual(protocolRel.entry, { headline: 'Test rel' });

  const badFlash = sanitizeAdOverrideEntry({
    flashOriginalPrice: 10000,
    flashPromoPrice: 12000,
  });
  assert.ok(badFlash.error && badFlash.error.length > 0);
});

test('sanitizePerProductOverridesMap prevents prototype pollution and enforces product ownership', () => {
  const payload = Object.create(null);
  payload['prod-owned'] = { headline: 'Mon produit', theme: 'orange' };
  payload['prod-foreign'] = { headline: 'Piratage', theme: 'dark' };
  Object.defineProperty(payload, '__proto__', {
    value: { polluted: true },
    enumerable: true,
  });
  payload['constructor'] = { headline: 'Bad' };

  const res = sanitizePerProductOverridesMap(payload, new Set(['prod-owned']));
  assert.equal(res.error, undefined);
  assert.deepEqual(Object.keys(res.map), ['prod-owned']);
  assert.equal(res.map['prod-owned'].headline, 'Mon produit');
  assert.equal(res.map['prod-foreign'], undefined);
});

test('resolveProductAdCreative applies collective mode uniformly and ignores stale per-product overrides', () => {
  const resolved = resolveProductAdCreative({
    creativeMode: 'global',
    adFormat: 'global_campaign',
    targetScope: 'selected_products',
    productIdsCount: 2,
    shopName: 'Boutique Campus',
    campaignName: 'Campagne Rentrée',
    targetCategory: 'Tech',
    creativeTheme: 'amber',
    creativeFlashTheme: 'flash_vip_black',
    creativeHeadline: 'Offre Spéciale Rentrée',
    creativeSubtitle: 'Valable cette semaine',
    creativeBadge: 'PROMO',
    creativeCta: 'Profiter',
    customCreativeImg: 'https://cdn.example.com/collective.jpg',
    shopFallbackImg: 'https://cdn.example.com/shop.jpg',
    flashOriginalPrice: 25000,
    flashPromoPrice: 17500,
    flashDiscountPct: 30,
    pr: {
      id: 'p1',
      title: 'Casque Audio Pro',
      category: 'Tech',
      numericPrice: 25000,
      image: 'https://cdn.example.com/p1.jpg',
    },
    prodOv: {
      headline: 'Override ignoré',
      theme: 'slate',
      flashTheme: 'flash_diagonal',
      imageUrl: 'https://cdn.example.com/override.jpg',
      flashOriginalPrice: 50000,
      flashPromoPrice: 10000,
    },
  });

  assert.equal(resolved.resolvedCarouselTheme, 'amber');
  assert.equal(resolved.resolvedFlashTheme, 'flash_vip_black');
  assert.equal(resolved.bannerImage, 'https://cdn.example.com/collective.jpg');
  assert.equal(resolved.productCardCustomImage, 'https://cdn.example.com/collective.jpg');
  assert.equal(resolved.cardTitle, 'Offre Spéciale Rentrée');
  assert.equal(resolved.productGridHeadline, ''); // multi-produit: garde le titre du produit dans la grille
  assert.equal(resolved.cardSub, 'Valable cette semaine');
  assert.equal(resolved.cardBadge, 'PROMO');
  assert.equal(resolved.cardCta, 'Profiter');
  assert.equal(resolved.resolvedPromo, 17500);
  assert.equal(resolved.pct, 30);
});

test('resolveProductAdCreative applies individual per_product card theme, image, text and falls back to campaign defaults', () => {
  const customProduct = resolveProductAdCreative({
    creativeMode: 'per_product',
    adFormat: 'global_campaign',
    targetScope: 'selected_products',
    productIdsCount: 2,
    shopName: 'Boutique Campus',
    campaignName: 'Campagne Multi',
    targetCategory: 'Tech',
    creativeTheme: 'dark',
    creativeFlashTheme: 'flash',
    creativeHeadline: 'Titre Collectif',
    creativeSubtitle: 'Sous-titre Collectif',
    creativeBadge: 'SPONSORISÉ',
    creativeCta: 'Découvrir',
    customCreativeImg: 'https://cdn.example.com/collective.jpg',
    shopFallbackImg: 'https://cdn.example.com/shop.jpg',
    flashOriginalPrice: 0,
    flashPromoPrice: 0,
    flashDiscountPct: 0,
    pr: {
      id: 'p1',
      title: 'Souris Sans Fil',
      category: 'Tech',
      numericPrice: 12000,
      image: 'https://cdn.example.com/p1.jpg',
    },
    prodOv: {
      theme: 'xmas_emerald',
      flashTheme: 'flash_diagonal',
      imageUrl: 'https://cdn.example.com/p1-custom.jpg',
      headline: 'Souris Gamer Édition Or',
      badge: 'VIP',
      cta: 'Acheter vite',
      flashOriginalPrice: 15000,
      flashPromoPrice: 9000,
    },
  });

  assert.equal(customProduct.resolvedCarouselTheme, 'xmas_emerald');
  assert.equal(customProduct.resolvedFlashTheme, 'flash_diagonal');
  assert.equal(customProduct.bannerImage, 'https://cdn.example.com/p1-custom.jpg');
  assert.equal(customProduct.productCardCustomImage, 'https://cdn.example.com/p1-custom.jpg');
  assert.equal(customProduct.cardTitle, 'Souris Gamer Édition Or');
  assert.equal(customProduct.productGridHeadline, 'Souris Gamer Édition Or');
  assert.equal(customProduct.cardSub, 'Sous-titre Collectif');
  assert.equal(customProduct.cardBadge, 'VIP');
  assert.equal(customProduct.cardCta, 'Acheter vite');
  assert.equal(customProduct.resolvedPromo, 9000);
  assert.equal(customProduct.pct, 40);

  // Produit sans personnalisation spécifique en mode individuel: utilise la photo produit et les défauts campagne
  const untouchedProduct = resolveProductAdCreative({
    creativeMode: 'per_product',
    adFormat: 'global_campaign',
    targetScope: 'selected_products',
    productIdsCount: 2,
    shopName: 'Boutique Campus',
    campaignName: 'Campagne Multi',
    targetCategory: 'Tech',
    creativeTheme: 'dark',
    creativeFlashTheme: 'flash',
    creativeHeadline: 'Titre Collectif',
    creativeSubtitle: '',
    creativeBadge: '',
    creativeCta: '',
    customCreativeImg: '',
    shopFallbackImg: 'https://cdn.example.com/shop.jpg',
    flashOriginalPrice: 0,
    flashPromoPrice: 0,
    flashDiscountPct: 0,
    pr: {
      id: 'p2',
      title: 'Clavier Mécanique',
      category: 'Tech',
      numericPrice: 28000,
      image: 'https://cdn.example.com/p2.jpg',
    },
    prodOv: {},
  });

  assert.equal(untouchedProduct.resolvedCarouselTheme, 'dark');
  assert.equal(untouchedProduct.resolvedFlashTheme, 'flash');
  assert.equal(untouchedProduct.bannerImage, 'https://cdn.example.com/p2.jpg');
  assert.equal(untouchedProduct.productCardCustomImage, '');
  assert.equal(untouchedProduct.cardTitle, 'Clavier Mécanique');
  assert.equal(untouchedProduct.productGridHeadline, '');
  assert.equal(untouchedProduct.cardCta, 'Voir le produit');
});
