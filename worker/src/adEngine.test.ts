import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VALID_AD_TEMPLATE_IDS,
  sanitizeAdTemplateId,
  sanitizeProductAdCardsMap,
  resolveProductCardCreative,
} from './adEngine';

test('sanitizeAdTemplateId accepts all 13 templates and safely falls back on invalid inputs', () => {
  assert.equal(VALID_AD_TEMPLATE_IDS.length, 13);
  for (const tpl of VALID_AD_TEMPLATE_IDS) {
    assert.equal(sanitizeAdTemplateId(tpl, 'dark'), tpl);
  }
  assert.equal(sanitizeAdTemplateId('xmas_emerald', 'orange'), 'xmas_emerald');
  assert.equal(sanitizeAdTemplateId('flash_vip_black', 'dark'), 'flash_vip_black');
  assert.equal(sanitizeAdTemplateId('<script>alert(1)</script>', 'orange'), 'orange');
  assert.equal(sanitizeAdTemplateId('', 'flash'), 'flash');
});

test('sanitizeProductAdCardsMap enforces ownership allowlist, strips unsafe URLs, and clamps flash numbers', () => {
  const sanitized = sanitizeProductAdCardsMap(
    {
      prod_owned_1: {
        theme: 'xmas_emerald',
        headline: '  MacBook Pro <b>M3</b> ',
        subtitle: 'Livraison express campus',
        badge: 'VIP',
        cta: 'Acheter',
        image_url: 'https://cdn.example.com/macbook.jpg',
        flash_discount_pct: 120,
        flash_original_price: 950000,
        flash_promo_price: -50,
      },
      prod_owned_2: {
        theme: 'invalid_theme',
        headline: 'Casque Studio',
        image_url: 'javascript:alert(1)',
        flash_discount_pct: 25,
      },
      prod_other_seller: {
        theme: 'flash_vip_black',
        headline: 'IDOR Hijack Attempt',
      },
    },
    {
      allowedProductIds: new Set(['prod_owned_1', 'prod_owned_2']),
      defaultTheme: 'orange',
    }
  );

  assert.equal(Object.keys(sanitized).length, 2);
  assert.equal(sanitized.prod_other_seller, undefined, 'Must drop product IDs not owned by seller');

  assert.equal(sanitized.prod_owned_1.theme, 'xmas_emerald');
  assert.equal(sanitized.prod_owned_1.headline, 'MacBook Pro bM3/b');
  assert.equal(sanitized.prod_owned_1.image_url, 'https://cdn.example.com/macbook.jpg');
  assert.equal(sanitized.prod_owned_1.flash_discount_pct, 95);
  assert.equal(sanitized.prod_owned_1.flash_original_price, 950000);
  assert.equal(sanitized.prod_owned_1.flash_promo_price, 0);

  assert.equal(sanitized.prod_owned_2.theme, 'orange');
  assert.equal(sanitized.prod_owned_2.image_url, '', 'Must strip unsafe javascript: URLs');
  assert.equal(sanitized.prod_owned_2.flash_discount_pct, 25);
});

test('resolveProductCardCreative resolves collective vs individual modes accurately', () => {
  const baseCamp = {
    ad_format: 'carousel_banner',
    target_scope: 'selected_products',
    name: 'Campagne Rentrée',
    creative_theme: 'xmas_midnight',
    creative_headline: 'Offre Spéciale Rentrée',
    creative_subtitle: 'Jusqu’à épuisement du stock',
    creative_badge: 'RENTRÉE',
    creative_cta: 'Découvrir',
    creative_image_url: 'https://cdn.example.com/banner-collective.jpg',
    flash_discount_pct: 15,
    flash_original_price: 20000,
    flash_promo_price: 17000,
    card_customization_mode: 'collective',
    product_cards_json: JSON.stringify({
      p1: {
        theme: 'promo_ticket',
        headline: 'Calculatrice FX-92',
        subtitle: 'Remise étudiante directe',
        badge: 'COUPON',
        cta: 'Prendre',
        image_url: 'https://cdn.example.com/p1-custom.jpg',
        flash_discount_pct: 40,
        flash_original_price: 15000,
        flash_promo_price: 9000,
      },
    }),
  };

  const prod1 = { id: 'p1', title: 'Calculatrice Originale', image_urls_json: '["https://cdn.example.com/p1-db.jpg"]' };
  const prod2 = { id: 'p2', title: 'Sac à dos Étudiant', image_urls_json: '["https://cdn.example.com/p2-db.jpg"]' };

  // In collective mode, all products ignore product_cards_json overrides and share the campaign card
  const collectiveP1 = resolveProductCardCreative(baseCamp, 'p1', prod1, 'https://cdn.example.com/shop.jpg');
  assert.equal(collectiveP1.cardMode, 'collective');
  assert.equal(collectiveP1.theme, 'xmas_midnight');
  assert.equal(collectiveP1.headline, 'Offre Spéciale Rentrée');
  assert.equal(collectiveP1.badge, 'RENTRÉE');
  assert.equal(collectiveP1.imageUrl, 'https://cdn.example.com/banner-collective.jpg');
  assert.equal(collectiveP1.flashDiscountPct, 15);

  // In individual mode, p1 gets its own customized card & fields while p2 falls back cleanly to its own product title/image + campaign defaults
  const individualCamp = { ...baseCamp, card_customization_mode: 'individual' };
  const indivP1 = resolveProductCardCreative(individualCamp, 'p1', prod1, 'https://cdn.example.com/shop.jpg');
  assert.equal(indivP1.cardMode, 'individual');
  assert.equal(indivP1.theme, 'promo_ticket');
  assert.equal(indivP1.headline, 'Calculatrice FX-92');
  assert.equal(indivP1.subtitle, 'Remise étudiante directe');
  assert.equal(indivP1.badge, 'COUPON');
  assert.equal(indivP1.cta, 'Prendre');
  assert.equal(indivP1.imageUrl, 'https://cdn.example.com/p1-custom.jpg');
  assert.equal(indivP1.flashDiscountPct, 40);
  assert.equal(indivP1.flashPromoPrice, 9000);

  const indivP2 = resolveProductCardCreative(individualCamp, 'p2', prod2, 'https://cdn.example.com/shop.jpg');
  assert.equal(indivP2.cardMode, 'individual');
  assert.equal(indivP2.theme, 'xmas_midnight');
  assert.equal(indivP2.headline, 'Sac à dos Étudiant');
  assert.equal(indivP2.imageUrl, 'https://cdn.example.com/p2-db.jpg');
  assert.equal(indivP2.flashDiscountPct, 15);
});
