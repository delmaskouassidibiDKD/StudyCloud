import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRealDiscountPercent,
  computeProductQualityScore,
  computeShopCompletenessScore,
  rankMarketplaceProducts,
} from './marketplaceRecommendation';

const NOW = new Date('2026-12-05T12:00:00Z').getTime();

function makeProduct(overrides: Record<string, any> = {}) {
  return {
    id: overrides.id || 'p1',
    seller_id: overrides.seller_id || 's1',
    title: overrides.title || 'Calculatrice scientifique',
    description: overrides.description || 'Description courte',
    price: overrides.price ?? '15000',
    category: overrides.category || 'Fournitures',
    subcategory: overrides.subcategory || '',
    image_urls_json: overrides.image_urls_json || '["https://cdn.example.com/1.jpg"]',
    created_at: overrides.created_at || '2026-12-04T12:00:00Z',
    views: overrides.views ?? 5,
    sales: overrides.sales ?? 1,
    favorites_count: overrides.favorites_count ?? 0,
    ...overrides,
  };
}

test('computeRealDiscountPercent detects real promo_price and compare_at_price reductions', () => {
  assert.equal(computeRealDiscountPercent({ price: '20000', promo_price: '15000' }), 25);
  assert.equal(computeRealDiscountPercent({ price: '10000', compare_at_price: '16000' }), 38);
  assert.equal(computeRealDiscountPercent({ price: '10000', promo_price: '10000' }), 0);
  assert.equal(computeRealDiscountPercent({ price: '10000' }), 0);
});

test('quality & shop completeness strongly reward videos, discounts, vitrine, logo, hours, and specific info', () => {
  const bare = makeProduct({ id: 'bare' });
  const rich = makeProduct({
    id: 'rich',
    video_url: 'https://cdn.example.com/demo.mp4',
    price: '30000',
    promo_price: '21000',
    image_urls_json: '["https://a/1.jpg","https://a/2.jpg","https://a/3.jpg","https://a/4.jpg"]',
    description:
      'Calculatrice complète programmable avec écran haute résolution, mode examen certifié et manuel complet en français.',
    brand: 'Casio',
    warranty: '12 mois',
    condition_state: 'Neuf',
    origin_country: 'Japon',
    prep_delay: '24h',
    custom_specs_json: '{"alimentation":"Solaire + pile"}',
    avg_rating: 4.8,
    reviews_count: 12,
    shop_banner_url: 'https://cdn.example.com/banner.jpg',
    shop_avatar_url: 'https://cdn.example.com/logo.png',
    shop_hours_json: JSON.stringify({ lundi: { open: '08:00', close: '19:00', isOpen: true } }),
    shop_description: 'Boutique officielle dédiée aux équipements étudiants et scolaires.',
    shop_city: 'Abidjan',
    shop_country: "Côte d'Ivoire",
    shop_category: 'Fournitures',
    shop_terms_of_sale: 'Livraison rapide 24h partout en ville.',
    shop_return_policy: 'Retour accepté sous 7 jours.',
    seller_whatsapp: '+2250700000000',
    shop_is_verified: 1,
  });

  const qBare = computeProductQualityScore(bare, new Set(), new Set());
  const qRich = computeProductQualityScore(rich, new Set(['rich']), new Set(['s1']));
  const sBare = computeShopCompletenessScore(bare);
  const sRich = computeShopCompletenessScore(rich);

  assert.ok(qRich > qBare + 45, `Expected rich product (${qRich}) >> bare (${qBare})`);
  assert.ok(sRich > sBare + 35, `Expected complete shop (${sRich}) >> bare (${sBare})`);
});

test('seenIds pushes previously displayed items down so fresh products rise to the top', () => {
  const catalog = Array.from({ length: 12 }, (_, idx) =>
    makeProduct({
      id: `prod-${idx + 1}`,
      seller_id: `seller-${(idx % 6) + 1}`,
      category: ['Tech', 'Livres', 'Mode', 'Fournitures'][idx % 4],
      title: `Produit ${idx + 1}`,
    })
  );

  const firstVisit = rankMarketplaceProducts({
    products: catalog,
    sessionSeed: 'session-A',
    seenIds: [],
    nowMs: NOW,
  });

  const topFourFirstVisit = firstVisit.slice(0, 4).map((p) => p.id);

  const secondVisit = rankMarketplaceProducts({
    products: catalog,
    sessionSeed: 'session-B',
    seenIds: topFourFirstVisit,
    nowMs: NOW,
  });

  const topFourSecondVisit = secondVisit.slice(0, 4).map((p) => p.id);
  const overlap = topFourSecondVisit.filter((id) => topFourFirstVisit.includes(id));
  assert.equal(overlap.length, 0, `Expected fresh top 4 after seenIds, got overlap: ${overlap.join(',')}`);
});

test('same sessionSeed is deterministic for pagination while different seeds rotate the feed', () => {
  const catalog = Array.from({ length: 16 }, (_, idx) =>
    makeProduct({
      id: `p-${idx + 1}`,
      seller_id: `s-${(idx % 8) + 1}`,
      category: ['Tech', 'Livres', 'Mode', 'Audio'][idx % 4],
    })
  );

  const run1 = rankMarketplaceProducts({ products: catalog, sessionSeed: 'seed-1', nowMs: NOW }).map((p) => p.id);
  const run2 = rankMarketplaceProducts({ products: catalog, sessionSeed: 'seed-1', nowMs: NOW }).map((p) => p.id);
  const run3 = rankMarketplaceProducts({ products: catalog, sessionSeed: 'seed-2', nowMs: NOW }).map((p) => p.id);

  assert.deepEqual(run1, run2);
  assert.notDeepEqual(run1.slice(0, 6), run3.slice(0, 6));
});

test('diversity prevents a followed seller with many products from monopolizing consecutive top slots', () => {
  const catalog = [
    ...Array.from({ length: 6 }, (_, i) =>
      makeProduct({ id: `vip-${i}`, seller_id: 'vip-seller', category: 'Tech', title: `VIP Tech ${i}` })
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      makeProduct({ id: `other-${i}`, seller_id: `other-seller-${i}`, category: ['Livres', 'Mode', 'Audio'][i % 3], title: `Other ${i}` })
    ),
  ];

  const ranked = rankMarketplaceProducts({
    products: catalog,
    userId: 'u1',
    sessionSeed: 'seed-div',
    followedSellerIds: ['vip-seller'],
    nowMs: NOW,
  });

  // Check no 3 consecutive products belong to vip-seller
  for (let i = 0; i < ranked.length - 2; i++) {
    const trio = [ranked[i].seller_id, ranked[i + 1].seller_id, ranked[i + 2].seller_id];
    assert.ok(
      !(trio[0] === 'vip-seller' && trio[1] === 'vip-seller' && trio[2] === 'vip-seller'),
      `Detected 3 consecutive items from vip-seller at index ${i}`
    );
  }
});

test('user activity boosts similar new products in preferred category instead of repeating the already-viewed item', () => {
  const catalog = [
    makeProduct({ id: 'laptop-viewed', seller_id: 's1', category: 'Informatique', brand: 'HP', title: 'PC Portable HP ProBook' }),
    makeProduct({ id: 'laptop-new', seller_id: 's2', category: 'Informatique', brand: 'HP', title: 'PC Portable HP EliteBook' }),
    makeProduct({ id: 'shoe-1', seller_id: 's3', category: 'Chaussures', brand: 'Nike', title: 'Baskets sport' }),
    makeProduct({ id: 'book-1', seller_id: 's4', category: 'Livres', brand: 'Dunod', title: 'Algèbre linéaire' }),
  ];

  const ranked = rankMarketplaceProducts({
    products: catalog,
    userId: 'u1',
    sessionSeed: 'seed-aff',
    seenIds: ['laptop-viewed'],
    interactions: [
      { product_id: 'laptop-viewed', interaction_type: 'favorite', created_at: '2026-12-05T10:00:00Z' },
    ],
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'laptop-new', `Expected similar unseen product laptop-new first, got ${ranked[0].id}`);
});

import {
  scoreSponsoredCandidate,
  interleaveSponsoredProducts,
  type SponsoredCampaignCandidate,
} from './marketplaceRecommendation';

test('Phase 2 AdRank enforces Paid before Free Privileged and skips CPC/CPM campaigns that hit daily budget', () => {
  const paidCand: SponsoredCampaignCandidate = {
    product: makeProduct({ id: 'p-paid', category: 'Tech' }),
    campaignId: 'c-paid',
    sellerId: 's-paid',
    adFormat: 'sponsored_product',
    badge: 'Sponsorisé',
    priorityRank: 0,
    isFreePrivileged: false,
    dailyBudget: 2000,
    spentToday: 400,
    billingModel: 'cpc',
    impressions: 100,
    clicks: 8,
    recentUserImpressions: 0,
  };
  const freeCand: SponsoredCampaignCandidate = {
    ...paidCand,
    product: makeProduct({ id: 'p-free', category: 'Tech' }),
    campaignId: 'c-free',
    sellerId: 's-free',
    priorityRank: 1,
    isFreePrivileged: true,
    dailyBudget: 50000,
  };
  const cappedCand: SponsoredCampaignCandidate = {
    ...paidCand,
    product: makeProduct({ id: 'p-cap', category: 'Tech' }),
    campaignId: 'c-cap',
    spentToday: 2000,
    dailyBudget: 2000,
    billingModel: 'cpc',
  };

  const rPaid = scoreSponsoredCandidate(paidCand, 'seed-ad-1');
  const rFree = scoreSponsoredCandidate(freeCand, 'seed-ad-1');
  const rCap = scoreSponsoredCandidate(cappedCand, 'seed-ad-1');

  assert.equal(rPaid.eligible, true);
  assert.equal(rFree.eligible, true);
  assert.ok(rPaid.score > rFree.score, `Paid (${rPaid.score}) must beat Free Privileged (${rFree.score})`);
  assert.equal(rCap.eligible, false, 'CPC campaign at 100% daily budget must be paused for pacing');
});

test('Phase 2 interleaveSponsoredProducts injects sponsored items at native slots (2, 7, 13) with zero duplicates and alternating sellers', () => {
  const organic = Array.from({ length: 16 }, (_, i) =>
    makeProduct({ id: `org-${i + 1}`, seller_id: `org-s-${i + 1}`, category: 'Tech' })
  );
  const candidates: SponsoredCampaignCandidate[] = [
    {
      product: organic[14], // Ranked way down at #15 organically — MUST rise to slot 2 (index 1)!
      campaignId: 'camp-A',
      sellerId: 'ad-seller-1',
      adFormat: 'sponsored_product',
      badge: 'Sponsorisé',
      priorityRank: 0,
      isFreePrivileged: false,
      dailyBudget: 5000,
      spentToday: 0,
      billingModel: 'pack_duration',
      impressions: 50,
      clicks: 5,
      recentUserImpressions: 0,
    },
    {
      product: organic[15],
      campaignId: 'camp-B',
      sellerId: 'ad-seller-2',
      adFormat: 'flash_deal',
      badge: 'OFFRE FLASH',
      priorityRank: 0,
      isFreePrivileged: false,
      dailyBudget: 4000,
      spentToday: 0,
      billingModel: 'pack_duration',
      impressions: 50,
      clicks: 4,
      recentUserImpressions: 0,
    },
  ];

  const mixed = interleaveSponsoredProducts(organic, candidates, { sessionSeed: 'seed-mix' });
  assert.equal(mixed.length, organic.length, 'Total length preserved with zero duplicates');
  assert.equal(new Set(mixed.map((p) => p.id)).size, organic.length, 'Every product ID appears exactly once');
  assert.equal(Boolean(mixed[1]._ad_is_sponsored), true, 'Slot #2 (index 1) must be sponsored');
  assert.equal(Boolean(mixed[6]._ad_is_sponsored), true, 'Slot #7 (index 6) must be sponsored');
  assert.notEqual(mixed[1].seller_id, mixed[6].seller_id, 'Consecutive ad slots alternate sellers when available');
});

test('Screen impressions without click gently rotate previously shown products down instead of boosting them', () => {
  const products = [
    makeProduct({ id: 'already-impressed', seller_id: 's1', category: 'Informatique', title: 'PC Portable A', price: 250000 }),
    makeProduct({ id: 'fresh-peer', seller_id: 's2', category: 'Informatique', title: 'PC Portable B', price: 250000 }),
  ];

  const ranked = rankMarketplaceProducts({
    products,
    userId: 'user-imp-1',
    sessionSeed: 'stable-seed-imp',
    interactions: [
      { product_id: 'already-impressed', interaction_type: 'impression', created_at: new Date().toISOString() },
    ],
  });

  const idxImpressed = ranked.findIndex((p) => p.id === 'already-impressed');
  const idxFresh = ranked.findIndex((p) => p.id === 'fresh-peer');
  assert.ok(idxFresh < idxImpressed, `Fresh item (${idxFresh}) should outrank impressed-without-click item (${idxImpressed})`);
});

import {
  normalizeSearchText,
  hasWordStartMatch,
  scoreCategorySuggestionMatch,
  scoreMarketplaceSearchProducts,
} from './marketplaceRecommendation';

test('Shop global star rating rewards top-rated shops and penalizes poorly rated shops', () => {
  const highShop = makeProduct({ id: 'p-high', shop_avg_rating: 4.8, shop_reviews_count: 14 });
  const neutralShop = makeProduct({ id: 'p-neutral', shop_avg_rating: 0, shop_reviews_count: 0 });
  const badShop = makeProduct({ id: 'p-bad', shop_avg_rating: 2.1, shop_reviews_count: 6 });

  const sHigh = computeShopCompletenessScore(highShop);
  const sNeutral = computeShopCompletenessScore(neutralShop);
  const sBad = computeShopCompletenessScore(badShop);

  assert.ok(sHigh >= sNeutral + 10, `High-rated shop (${sHigh}) should beat neutral shop (${sNeutral})`);
  assert.ok(sBad < sNeutral, `Poorly-rated shop (${sBad}) should be penalized below neutral (${sNeutral})`);
});

test('Short queries like NN do not match random mid-word letters in categories', () => {
  const qNorm = normalizeSearchText('NN');
  const tokens = [qNorm];

  assert.equal(scoreCategorySuggestionMatch('Classeurs & Chemises cartonnées', qNorm, tokens, true), 0);
  assert.equal(scoreCategorySuggestionMatch('Agendas & Planners', qNorm, tokens, true), 0);
  assert.equal(scoreCategorySuggestionMatch('Annales BAC & BEPC', qNorm, tokens, true), 0);
  assert.equal(scoreCategorySuggestionMatch('Dictionnaires & Encyclopédies', qNorm, tokens, true), 0);
  assert.equal(scoreCategorySuggestionMatch('Développement personnel & Leadership', qNorm, tokens, true), 0);
  assert.ok(scoreCategorySuggestionMatch('Nike Air & Sneakers', normalizeSearchText('ni'), ['ni'], false) > 100);
  assert.equal(hasWordStartMatch('calculatrice casio fx-92', 'fx'), true);
});

test('Search matches title AND description, ranks title above description, and rewards stars + shop rating + competitive price', () => {
  const catalog = [
    makeProduct({
      id: 'desc-only',
      title: 'Sac de cours',
      description: 'Convient parfaitement pour ranger une calculatrice scientifique',
      price: '8000',
    }),
    makeProduct({
      id: 'title-expensive-unrated',
      title: 'Calculatrice scientifique',
      description: 'Modèle standard',
      price: '45000',
      avg_rating: 0,
      reviews_count: 0,
      shop_avg_rating: 0,
      shop_reviews_count: 0,
    }),
    makeProduct({
      id: 'title-top-rated-good-price',
      title: 'Calculatrice scientifique',
      description: 'Modèle complet pour lycée et université',
      price: '12000',
      avg_rating: 4.9,
      reviews_count: 10,
      shop_avg_rating: 4.8,
      shop_reviews_count: 20,
    }),
  ];

  const byRel = scoreMarketplaceSearchProducts(catalog, 'calculatrice scientifique', 'relevance');
  assert.equal(byRel.length, 3, 'Should match both title and description');
  assert.equal(byRel[0].id, 'title-top-rated-good-price', 'Top rated + best value title match must rank #1');
  assert.equal(byRel[2].id, 'desc-only', 'Description-only match should remain below title matches');

  const byPriceAsc = scoreMarketplaceSearchProducts(catalog, 'calculatrice scientifique', 'price_asc');
  assert.deepEqual(
    byPriceAsc.map((p) => p.id),
    ['desc-only', 'title-top-rated-good-price', 'title-expensive-unrated'],
    'price_asc must sort strictly from lowest price to highest price'
  );

  const byRating = scoreMarketplaceSearchProducts(catalog, 'calculatrice scientifique', 'rating_desc');
  assert.equal(byRating[0].id, 'title-top-rated-good-price', 'rating_desc must place highest rated first');
});

import {
  isComplementaryProduct,
  rankInShopCrossSellProducts,
  rankRecommendedForProduct,
} from './marketplaceRecommendation';

test('Phase 4 Dans la boutique ranks same-category/bestseller/promo first and pushes the currently open product to the end', () => {
  const current = makeProduct({
    id: 'open-calc',
    seller_id: 'shop-1',
    title: 'Calculatrice scientifique Trio',
    category: 'Fournitures',
    price: '2000',
  });
  const shopCatalog = [
    current,
    makeProduct({
      id: 'unrelated-oos',
      seller_id: 'shop-1',
      title: 'Chaussures de sport',
      category: 'Mode',
      price: '25000',
      stock_qty: 0,
    }),
    makeProduct({
      id: 'same-cat-bestseller-promo',
      seller_id: 'shop-1',
      title: 'Kit géométrie complet',
      category: 'Fournitures',
      price: '3000',
      promo_price: '2000',
      sales: 18,
      avg_rating: 4.8,
      reviews_count: 9,
    }),
    makeProduct({
      id: 'plain-item',
      seller_id: 'shop-1',
      title: 'Lampe de bureau',
      category: 'Maison',
      price: '12000',
      sales: 0,
    }),
  ];

  const ranked = rankInShopCrossSellProducts(shopCatalog, current);
  assert.equal(ranked[0].id, 'same-cat-bestseller-promo', 'Best-selling promo item in same category must rank #1');
  assert.equal(ranked[ranked.length - 1].id, 'open-calc', 'Currently open product must be placed at the end');
});

test('Phase 4 Produits recommandés prioritizes other shops and blends direct alternatives with complementary products', () => {
  const current = makeProduct({
    id: 'open-calc',
    seller_id: 'shop-1',
    title: 'Calculatrice scientifique Casio',
    category: 'Fournitures',
    price: '15000',
  });

  const compBook = makeProduct({
    id: 'comp-annales',
    seller_id: 'shop-3',
    title: 'Annales BAC Mathématiques corrigées',
    category: 'Livres & PDF',
    price: '5000',
    avg_rating: 4.7,
    reviews_count: 6,
    shop_avg_rating: 4.8,
    shop_reviews_count: 15,
  });

  assert.equal(isComplementaryProduct(current, compBook), true, 'Annales should be recognized as complementary to calculator');

  const candidates = [
    current,
    makeProduct({
      id: 'same-shop-item',
      seller_id: 'shop-1',
      title: 'Calculatrice scientifique Bis',
      category: 'Fournitures',
      price: '14000',
    }),
    makeProduct({
      id: 'other-shop-direct-alt',
      seller_id: 'shop-2',
      title: 'Calculatrice scientifique programmable',
      category: 'Fournitures',
      price: '13500',
      avg_rating: 4.9,
      reviews_count: 12,
      shop_avg_rating: 4.7,
      shop_reviews_count: 20,
    }),
    compBook,
    makeProduct({
      id: 'other-shop-unrelated',
      seller_id: 'shop-4',
      title: 'Parfum floral 100ml',
      category: 'Beauté',
      price: '35000',
    }),
  ];

  const ranked = rankRecommendedForProduct(candidates, current, { sessionSeed: 'pdp-test-1' });
  assert.equal(ranked.some((p) => p.id === 'open-calc'), false, 'Current product must be excluded');
  assert.equal(ranked[0].id, 'other-shop-direct-alt', 'Direct alternative from another top-rated shop must rank #1');
  const idxComp = ranked.findIndex((p) => p.id === 'comp-annales');
  const idxUnrelated = ranked.findIndex((p) => p.id === 'other-shop-unrelated');
  const idxSameShop = ranked.findIndex((p) => p.id === 'same-shop-item');
  assert.ok(idxComp < idxUnrelated, 'Complementary product should outrank unrelated item');
  assert.ok(idxComp < idxSameShop, 'Other-shop complementary item should outrank same-shop duplicate');
});

import {
  computeCollectiveTrendScores,
  computeCollectiveSearchDemandScore,
  computeCollaborativeScoresForUser,
  computeCollaborativeScoresForItem,
  type CollectiveEngagementRow,
} from './marketplaceRecommendation';

test('Phase 5 collective trends boost products ordered, carted, reviewed, liked and clicked by OTHER users in the feed', () => {
  const catalog = [
    makeProduct({ id: 'quiet-item', seller_id: 's1', category: 'Fournitures', title: 'Cahier simple' }),
    makeProduct({ id: 'trending-item', seller_id: 's2', category: 'Tech', title: 'Écouteurs Bluetooth Pro' }),
    makeProduct({ id: 'other-quiet', seller_id: 's3', category: 'Mode', title: 'Casquette classique' }),
  ];

  const signals: CollectiveEngagementRow[] = [
    { user_id: 'u-other-1', product_id: 'trending-item', signal_type: 'order', created_at: '2026-12-05T08:00:00Z' },
    { user_id: 'u-other-2', product_id: 'trending-item', signal_type: 'cart_add', created_at: '2026-12-05T09:00:00Z' },
    { user_id: 'u-other-3', product_id: 'trending-item', signal_type: 'review', created_at: '2026-12-04T18:00:00Z' },
    { user_id: 'u-other-4', product_id: 'trending-item', signal_type: 'favorite', created_at: '2026-12-04T12:00:00Z' },
    { user_id: 'u-other-5', product_id: 'trending-item', signal_type: 'click', created_at: '2026-12-05T10:00:00Z' },
  ];

  const trends = computeCollectiveTrendScores(signals, NOW, 'new-visitor');
  assert.ok((trends.get('trending-item')?.score || 0) > 25, 'Multi-user orders/carts/reviews/favorites must yield strong trend score');

  const ranked = rankMarketplaceProducts({
    products: catalog,
    userId: 'new-visitor',
    sessionSeed: 'seed-trend-1',
    communitySignals: signals,
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'trending-item', `Trending community product should rise to #1 for a new visitor, got ${ranked[0].id}`);
});

test('Phase 5 collective search demand lifts products matching what other users actively search', () => {
  const catalog = [
    makeProduct({ id: 'normal-a', seller_id: 's1', category: 'Livres', title: 'Roman policier' }),
    makeProduct({ id: 'searched-b', seller_id: 's2', category: 'Tech', title: 'Clé USB 64Go haute vitesse' }),
    makeProduct({ id: 'normal-c', seller_id: 's3', category: 'Mode', title: 'T-shirt coton' }),
  ];

  const searches = [
    { query_norm: 'cle usb', search_count: 24, last_searched_at: '2026-12-05T10:00:00Z' },
  ];

  const demandScore = computeCollectiveSearchDemandScore(catalog[1], searches, NOW);
  assert.ok(demandScore >= 12, `Expected strong search demand score, got ${demandScore}`);
  assert.equal(computeCollectiveSearchDemandScore(catalog[0], searches, NOW), 0);

  const ranked = rankMarketplaceProducts({
    products: catalog,
    userId: 'visitor-no-history',
    sessionSeed: 'seed-search-demand',
    communitySearches: searches,
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'searched-b', `Product matching popular community searches must rank #1, got ${ranked[0].id}`);
});

test('Phase 5 collaborative filtering recommends products co-liked/co-ordered by similar users on Home and Product Detail', () => {
  const anchor = makeProduct({ id: 'anchor-bag', seller_id: 'shop-1', category: 'Mode', title: 'Sac à dos étudiant' });
  const collabWinner = makeProduct({
    id: 'collab-bottle',
    seller_id: 'shop-2',
    category: 'Maison',
    title: 'Gourde isotherme inox',
  });
  const nonCollabPeer = makeProduct({
    id: 'plain-lamp',
    seller_id: 'shop-3',
    category: 'Maison',
    title: 'Lampe standard',
  });

  const communitySignals: CollectiveEngagementRow[] = [
    // 3 other shoppers who ordered/liked/carted anchor-bag ALSO ordered/liked/carted collab-bottle
    { user_id: 'buyer-1', product_id: 'anchor-bag', signal_type: 'order', created_at: '2026-12-04T10:00:00Z' },
    { user_id: 'buyer-1', product_id: 'collab-bottle', signal_type: 'order', created_at: '2026-12-04T11:00:00Z' },
    { user_id: 'buyer-2', product_id: 'anchor-bag', signal_type: 'favorite', created_at: '2026-12-05T08:00:00Z' },
    { user_id: 'buyer-2', product_id: 'collab-bottle', signal_type: 'cart_add', created_at: '2026-12-05T08:10:00Z' },
    { user_id: 'buyer-3', product_id: 'anchor-bag', signal_type: 'click', created_at: '2026-12-05T09:00:00Z' },
    { user_id: 'buyer-3', product_id: 'collab-bottle', signal_type: 'favorite', created_at: '2026-12-05T09:05:00Z' },
  ];

  // 1) User-based collaborative filtering on Home
  const userCollab = computeCollaborativeScoresForUser(
    new Map([['anchor-bag', 6]]),
    communitySignals,
    NOW,
    'active-user'
  );
  assert.ok((userCollab.get('collab-bottle') || 0) > 15, 'User collaborative score should strongly recommend collab-bottle');

  const homeRanked = rankMarketplaceProducts({
    products: [anchor, nonCollabPeer, collabWinner],
    userId: 'active-user',
    sessionSeed: 'seed-collab-home',
    seenIds: ['anchor-bag'],
    interactions: [{ product_id: 'anchor-bag', interaction_type: 'favorite', created_at: '2026-12-05T10:00:00Z' }],
    communitySignals,
    nowMs: NOW,
  });
  assert.equal(homeRanked[0].id, 'collab-bottle', `Collaborative recommendation must rank #1 on Home, got ${homeRanked[0].id}`);

  // 2) Item-to-item collaborative filtering on Product Detail ("Produits recommandés")
  const itemCollab = computeCollaborativeScoresForItem('anchor-bag', communitySignals, NOW, 'active-user');
  assert.ok((itemCollab.get('collab-bottle')?.score || 0) > 20, 'Item collaborative score should strongly link anchor-bag -> collab-bottle');

  const pdpRanked = rankRecommendedForProduct([anchor, nonCollabPeer, collabWinner], anchor, {
    sessionSeed: 'seed-collab-pdp',
    communitySignals,
    currentUserId: 'active-user',
    nowMs: NOW,
  });
  assert.equal(pdpRanked[0].id, 'collab-bottle', `Co-bought/co-liked item must rank #1 in Produits recommandés, got ${pdpRanked[0].id}`);
});

import {
  rankMarketplaceShops,
  rankShopPreviewProducts,
} from './marketplaceRecommendation';

test('Phase 6 Boutiques recommandées prioritizes active shop ads, then top-rated/trending/complete shops over raw product count', () => {
  const bulkUnratedShop = {
    id: 'shop-bulk',
    shop_name: 'Gros Dépôt',
    shop_category: 'Fournitures scolaires',
    shop_specialties: ['Fournitures scolaires'],
    product_count: 50,
    subscriber_count: 1,
    avg_rating: 0,
    reviews_count: 0,
    is_verified: 0,
  };
  const starTrendingShop = {
    id: 'shop-star',
    shop_name: 'Librairie Excellence',
    shop_category: 'Fournitures scolaires',
    shop_specialties: ['Fournitures scolaires'],
    shop_banner_url: 'https://cdn.example.com/banner.jpg',
    shop_avatar_url: 'https://cdn.example.com/logo.png',
    hours_json: JSON.stringify({ lundi: { open: '08:00', close: '18:00', isOpen: true } }),
    shop_description: 'Boutique spécialisée avec livraison rapide et garantie.',
    city: 'Abidjan',
    country: "Côte d'Ivoire",
    terms_of_sale: 'Livraison 24h',
    return_policy: 'Retour 7 jours',
    is_verified: 1,
    product_count: 6,
    subscriber_count: 42,
    avg_rating: 4.9,
    reviews_count: 18,
  };
  const paidAdShop = {
    id: 'shop-paid-ad',
    shop_name: 'Promo Campus',
    shop_category: 'Informatique & PC',
    shop_specialties: ['Informatique & PC'],
    product_count: 3,
    subscriber_count: 2,
    avg_rating: 4.2,
    reviews_count: 2,
    is_verified: 0,
  };

  const productsBySeller = new Map<string, any[]>([
    ['shop-bulk', [makeProduct({ id: 'b1', seller_id: 'shop-bulk', sales: 0 })]],
    [
      'shop-star',
      [
        makeProduct({
          id: 'st1',
          seller_id: 'shop-star',
          category: 'Fournitures scolaires',
          price: '10000',
          promo_price: '7500',
          sales: 24,
        }),
      ],
    ],
    ['shop-paid-ad', [makeProduct({ id: 'ad1', seller_id: 'shop-paid-ad', category: 'Informatique & PC' })]],
  ]);

  const communitySignals: CollectiveEngagementRow[] = [
    { user_id: 'u1', product_id: 'st1', signal_type: 'order', created_at: '2026-12-05T08:00:00Z' },
    { user_id: 'u2', product_id: 'st1', signal_type: 'cart_add', created_at: '2026-12-05T09:00:00Z' },
    { user_id: 'u3', product_id: 'st1', signal_type: 'review', created_at: '2026-12-04T15:00:00Z' },
    { user_id: 'u4', product_id: 'st1', signal_type: 'favorite', created_at: '2026-12-05T10:00:00Z' },
  ];

  const ranked = rankMarketplaceShops({
    shops: [bulkUnratedShop, starTrendingShop, paidAdShop],
    productsBySeller,
    userId: 'visitor-1',
    sessionSeed: 'shop-seed-1',
    communitySignals,
    videoSellerIds: new Set(['shop-star']),
    featuredAdRankBySeller: new Map([['shop-paid-ad', 0]]),
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'shop-paid-ad', 'Paid featured shop ad must remain #1');
  assert.equal(ranked[1].id, 'shop-star', 'Top-rated trending complete shop must outrank unrated bulk shop');
  assert.equal(ranked[2].id, 'shop-bulk');
});

test('Phase 6 rankShopPreviewProducts picks best-selling/top-rated specialty-matched thumbnails over plain newest item', () => {
  const prods = [
    makeProduct({
      id: 'newest-plain',
      title: 'T-shirt basique',
      category: 'Mode',
      sales: 0,
      avg_rating: 0,
      reviews_count: 0,
      created_at: '2026-12-05T11:55:00Z',
    }),
    makeProduct({
      id: 'best-specialty-item',
      title: 'Calculatrice Casio fx-991',
      category: 'Fournitures scolaires',
      price: '18000',
      promo_price: '14000',
      sales: 16,
      avg_rating: 4.9,
      reviews_count: 11,
      created_at: '2026-11-20T10:00:00Z',
    }),
    makeProduct({
      id: 'oos-item',
      title: 'Règle graduée',
      category: 'Fournitures scolaires',
      stock_qty: 0,
      sales: 20,
      created_at: '2026-12-05T11:00:00Z',
    }),
  ];

  const previews = rankShopPreviewProducts(prods, {
    specialtyTerms: ['Fournitures scolaires'],
    nowMs: NOW,
    limit: 2,
  });

  assert.equal(previews[0].id, 'best-specialty-item', 'Best-rated specialty item must be thumbnail #1');
  assert.equal(previews.some((p) => p.id === 'oos-item'), false, 'Out-of-stock item must be pushed below in-stock items');
});

import {
  rankOffersProducts,
  computeWholesaleMetrics,
  isWholesaleProduct,
} from './marketplaceRecommendation';

test('Phase 7 Offres (all): active flash deals & real discounts lead while keeping full catalog available', () => {
  const flashProd = makeProduct({
    id: 'flash-1',
    seller_id: 's-flash',
    title: 'Casque Bluetooth Pro',
    price: '20000',
    promo_price: '12000',
    promo_end: '2026-12-05T16:00:00Z', // 4h left from NOW
    category: 'Audio',
  });
  const bigDiscount = makeProduct({
    id: 'disc-40',
    seller_id: 's-disc',
    title: 'Sac PC Imperméable',
    price: '25000',
    promo_price: '15000', // -40%
    category: 'Sacs',
  });
  const plainProd = makeProduct({
    id: 'plain-1',
    seller_id: 's-plain',
    title: 'Cahier 200 pages',
    price: '1500',
    category: 'Fournitures',
  });
  const oosDiscount = makeProduct({
    id: 'oos-disc',
    seller_id: 's-oos',
    title: 'Tablette promo épuisée',
    price: '80000',
    promo_price: '40000',
    stock_qty: 0,
    category: 'Informatique',
  });

  const ranked = rankOffersProducts({
    products: [plainProd, oosDiscount, bigDiscount, flashProd],
    offerMode: 'all',
    sessionSeed: 'off-all-seed',
    nowMs: NOW,
  });

  assert.equal(ranked.length, 4, 'Must keep entire catalog available without binary cutoff');
  assert.equal(ranked[0].id, 'flash-1', 'Active urgent flash deal must rank #1');
  assert.equal(ranked[1].id, 'disc-40', 'High real discount (-40%) must rank #2');
  assert.equal(ranked[ranked.length - 1].id, 'oos-disc', 'Out-of-stock item must be pushed to the bottom');
});

test('Phase 7 Offres (wholesale): strictly filters wholesale items and prioritizes strong savings + accessible MOQ', () => {
  const retailOnly = makeProduct({ id: 'ret-1', sale_mode: 'normal_only', price: '5000' });
  const strongWholesale = makeProduct({
    id: 'ws-strong',
    seller_id: 's-ws1',
    sale_mode: 'normal_with_wholesale',
    price: '10000',
    wholesale_price: '6500', // 35% savings
    min_order_qty: 5,
    wholesale_params_json: JSON.stringify([
      { minQty: 5, price: 7500 },
      { minQty: 15, price: 6500 },
    ]),
    shop_is_verified: 1,
    avg_rating: 4.8,
    reviews_count: 8,
    stock_qty: 100,
  });
  const weakWholesale = makeProduct({
    id: 'ws-weak',
    seller_id: 's-ws2',
    sale_mode: 'wholesale_only',
    price: '10000',
    wholesale_price: '9800', // 2% savings
    min_order_qty: 200,
    stock_qty: 50, // below MOQ!
  });

  assert.equal(isWholesaleProduct(retailOnly), false);
  assert.equal(computeWholesaleMetrics(strongWholesale).savingsPct, 35);

  const ranked = rankOffersProducts({
    products: [retailOnly, weakWholesale, strongWholesale],
    offerMode: 'wholesale',
    sessionSeed: 'off-ws-seed',
    nowMs: NOW,
  });

  assert.equal(ranked.length, 2, 'Retail-only products must be excluded from wholesale tab');
  assert.equal(ranked[0].id, 'ws-strong', 'Strong wholesale savings with accessible MOQ and stock must rank #1');
  assert.equal(ranked[1].id, 'ws-weak');
});

test('Phase 7 Offres (boosted): paid ads > free-privileged ads > top-rated best-selling stars with zero duplicates', () => {
  const paidAdProd = makeProduct({ id: 'ad-paid', seller_id: 's-paid', title: 'Clavier Mécanique' });
  const freeAdProd = makeProduct({ id: 'ad-free', seller_id: 's-free', title: 'Lampe LED Bureau' });
  const organicStar = makeProduct({
    id: 'org-star',
    seller_id: 's-star',
    title: 'Calculatrice Casio Star',
    avg_rating: 4.9,
    reviews_count: 15,
    sales: 32,
    video_url: 'https://cdn.example.com/star.mp4',
    shop_is_verified: 1,
  });
  const organicPlain = makeProduct({
    id: 'org-plain',
    seller_id: 's-plain',
    title: 'Gomme simple',
    avg_rating: 0,
    reviews_count: 0,
    sales: 0,
  });

  const ranked = rankOffersProducts({
    products: [organicPlain, freeAdProd, organicStar, paidAdProd],
    offerMode: 'boosted',
    sessionSeed: 'off-boost-seed',
    nowMs: NOW,
    sponsoredCandidates: [
      {
        product: freeAdProd,
        campaignId: 'camp-free',
        sellerId: 's-free',
        adFormat: 'sponsored_product',
        badge: 'Sponsorisé',
        priorityRank: 1,
        isFreePrivileged: true,
        dailyBudget: 5000,
        spentToday: 0,
        billingModel: 'pack_duration',
        impressions: 100,
        clicks: 8,
        recentUserImpressions: 0,
      },
      {
        product: paidAdProd,
        campaignId: 'camp-paid',
        sellerId: 's-paid',
        adFormat: 'sponsored_product',
        badge: 'Sponsorisé',
        priorityRank: 0,
        isFreePrivileged: false,
        dailyBudget: 2000,
        spentToday: 0,
        billingModel: 'pack_duration',
        impressions: 50,
        clicks: 4,
        recentUserImpressions: 0,
      },
    ],
  });

  assert.equal(ranked.length, 4, 'No duplicates between Tier 1 ads and Tier 2 organic stars');
  assert.equal(ranked[0].id, 'ad-paid', 'Paid campaign must strictly outrank free-privileged campaign');
  assert.equal(ranked[1].id, 'ad-free', 'Free-privileged active campaign must follow paid campaign');
  assert.equal(ranked[2].id, 'org-star', 'Top-rated best-selling organic product must lead Tier 2');
  assert.equal(ranked[3].id, 'org-plain');
});

test('Phase 7 Offres (budget): ranks genuine low prices ahead of expensive items and penalizes out-of-stock / bad quality', () => {
  const cheapGood = makeProduct({
    id: 'cheap-good',
    seller_id: 's1',
    price: '500',
    avg_rating: 4.7,
    reviews_count: 6,
    category: 'Fournitures',
  });
  const midPrice = makeProduct({
    id: 'mid-price',
    seller_id: 's2',
    price: '4500',
    category: 'Fournitures',
  });
  const expensive = makeProduct({
    id: 'expensive',
    seller_id: 's3',
    price: '65000',
    category: 'Fournitures',
  });
  const cheapOos = makeProduct({
    id: 'cheap-oos',
    seller_id: 's4',
    price: '200',
    stock_qty: 0,
    category: 'Fournitures',
  });

  const ranked = rankOffersProducts({
    products: [expensive, cheapOos, midPrice, cheapGood],
    offerMode: 'budget',
    sessionSeed: 'off-budget-seed',
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'cheap-good', 'Genuine affordable in-stock product must rank #1');
  assert.ok(
    ranked.findIndex((p) => p.id === 'mid-price') < ranked.findIndex((p) => p.id === 'expensive'),
    'Mid-priced product must outrank expensive product in budget tab'
  );
  assert.equal(ranked[ranked.length - 1].id, 'cheap-oos', 'Out-of-stock cheap product must sink to bottom');

  const strictAsc = rankOffersProducts({
    products: [expensive, midPrice, cheapGood],
    offerMode: 'budget',
    sort: 'price_asc',
    sessionSeed: 'off-budget-seed',
    nowMs: NOW,
  });
  assert.deepEqual(
    strictAsc.map((p) => p.id),
    ['cheap-good', 'mid-price', 'expensive'],
    'Explicit sort=price_asc must sort strictly by ascending price'
  );
});

test('Phase 7 Offres (recent): prioritizes truly new arrivals chronologically with seller diversity', () => {
  const brandNewA = makeProduct({
    id: 'new-2h-a',
    seller_id: 'seller-A',
    created_at: '2026-12-05T10:00:00Z', // 2h ago
  });
  const brandNewA2 = makeProduct({
    id: 'new-2h-a2',
    seller_id: 'seller-A',
    created_at: '2026-12-05T09:50:00Z', // 2h10 ago
  });
  const brandNewA3 = makeProduct({
    id: 'new-2h-a3',
    seller_id: 'seller-A',
    created_at: '2026-12-05T09:40:00Z', // 2h20 ago
  });
  const brandNewB = makeProduct({
    id: 'new-3h-b',
    seller_id: 'seller-B',
    created_at: '2026-12-05T09:00:00Z', // 3h ago
  });
  const oldItem = makeProduct({
    id: 'old-45d',
    seller_id: 'seller-C',
    created_at: '2026-10-20T12:00:00Z', // 46 days ago
    sales: 40,
    avg_rating: 5.0,
    reviews_count: 10,
  });

  const ranked = rankOffersProducts({
    products: [oldItem, brandNewA3, brandNewB, brandNewA2, brandNewA],
    offerMode: 'recent',
    sessionSeed: 'off-recent-seed',
    nowMs: NOW,
  });

  assert.equal(ranked[0].id, 'new-2h-a', 'Newest product (2h ago) must rank #1');
  assert.equal(ranked[1].id, 'new-3h-b', 'Diversity must bring another fresh seller into #2 before repeating seller-A');
  assert.equal(ranked[ranked.length - 1].id, 'old-45d', '46-day-old product must stay below fresh arrivals in Nouveautés');

  // Pagination determinism check
  const rankedAgain = rankOffersProducts({
    products: [oldItem, brandNewA3, brandNewB, brandNewA2, brandNewA],
    offerMode: 'recent',
    sessionSeed: 'off-recent-seed',
    nowMs: NOW,
  });
  assert.deepEqual(
    ranked.map((p) => p.id),
    rankedAgain.map((p) => p.id),
    'Same sessionSeed must produce deterministic pagination order'
  );
});

import {
  matchesOfficialCategory,
  rankCategoriesAndSubcategories,
  rankCategoryProducts,
  buildCategoryFallbackSuggestions,
} from './marketplaceRecommendation';

test('Phase 8 matchesOfficialCategory matches by id/slug/name/short_label and subcategories beyond #60 accent-insensitively', () => {
  const manySubs = Array.from({ length: 80 }, (_, idx) => `Sous-rayon ${idx + 1}`);
  manySubs[74] = 'Règles & Équerres';
  const official = [
    {
      id: 'mcat_fournitures',
      slug: 'fournitures-scolaire',
      name: 'Fournitures & Scolaire',
      short_label: 'Fournitures',
      subcategories: manySubs,
    },
  ];
  const prod = makeProduct({
    id: 'p-sub75',
    category: 'Autre',
    subcategory: 'Regles & Equerres', // sans accents, au-delà du 60e index !
  });

  assert.equal(matchesOfficialCategory(prod, 'mcat_fournitures', official), true);
  assert.equal(matchesOfficialCategory(prod, 'fournitures-scolaire', official), true);
  assert.equal(matchesOfficialCategory(prod, 'Fournitures & Scolaire', official), true);
  assert.equal(matchesOfficialCategory(prod, 'Fournitures', official), true);
  assert.equal(matchesOfficialCategory(prod, 'Règles & Équerres', official), true);
  assert.equal(matchesOfficialCategory(prod, 'Mode Homme', official), false);
});

test('Phase 8 rankCategoriesAndSubcategories surfaces populated subcategories first and computes recommendedCategoryIds', () => {
  const categories = [
    {
      id: 'mcat_mode',
      slug: 'mode',
      name: 'Mode',
      short_label: 'Mode',
      display_order: 1,
      subcategories: ['Costumes', 'Chapeaux', 'Baskets'],
    },
    {
      id: 'mcat_fournitures',
      slug: 'fournitures',
      name: 'Fournitures & Scolaire',
      short_label: 'Fournitures',
      display_order: 2,
      subcategories: ['Gommes', 'Cahiers', 'Calculatrices', 'Compas'],
    },
  ];
  const products = [
    makeProduct({ id: 'p1', category: 'Fournitures & Scolaire', subcategory: 'Calculatrices', sales: 12 }),
    makeProduct({ id: 'p2', category: 'Fournitures & Scolaire', subcategory: 'Calculatrices', sales: 8 }),
    makeProduct({ id: 'p3', category: 'Fournitures & Scolaire', subcategory: 'Compas', sales: 1 }),
  ];

  const { categories: enriched, recommendedCategoryIds } = rankCategoriesAndSubcategories({
    categories,
    products,
    userId: 'u-student',
    interactions: [{ product_id: 'p1', interaction_type: 'favorite', created_at: '2026-12-05T10:00:00Z' }],
    nowMs: NOW,
  });

  // L'ordre officiel Admin est préservé sur `categories`
  assert.equal(enriched[0].id, 'mcat_mode');
  assert.equal(enriched[1].id, 'mcat_fournitures');

  // Mais les sous-catégories peuplées passent en tête dans Fournitures !
  const fourn = enriched[1];
  assert.equal(fourn.product_count, 3);
  assert.equal(fourn.subcategory_counts['Calculatrices'], 2);
  assert.equal(fourn.subcategory_counts['Compas'], 1);
  assert.equal(fourn.subcategories?.[0], 'Calculatrices', 'Top populated subcategory must come #1');
  assert.equal(fourn.subcategories?.[1], 'Compas', 'Other populated subcategory must precede empty ones');

  // Recommandées pour cet utilisateur : Fournitures (peuplée + aimée) remonte en #1
  assert.equal(recommendedCategoryIds[0], 'mcat_fournitures');
});

test('Phase 8 rankCategoryProducts runs Phase 3 search inside category, enforces server-side sort/saleMode, and keeps in-stock first', () => {
  const titleMatchRated = makeProduct({
    id: 'calc-star',
    seller_id: 's1',
    title: 'Calculatrice scientifique Casio',
    description: 'Mode examen lycée',
    price: '12000',
    avg_rating: 4.9,
    reviews_count: 10,
    sale_mode: 'normal_with_wholesale',
    wholesale_price: '9000',
  });
  const descOnlyMatch = makeProduct({
    id: 'pack-desc',
    seller_id: 's2',
    title: 'Pack étudiant complet',
    description: 'Contient une calculatrice basique',
    price: '18000',
    avg_rating: 4.0,
    reviews_count: 2,
    sale_mode: 'normal_only',
  });
  const oosTitleMatch = makeProduct({
    id: 'calc-oos',
    seller_id: 's3',
    title: 'Calculatrice scientifique Pro',
    price: '10000',
    stock_qty: 0,
    sale_mode: 'normal_with_wholesale',
    wholesale_price: '8000',
  });

  // 1. Recherche intra-rayon avec Phase 3 (insensible aux accents, titre > description, en stock devant rupture)
  const searched = rankCategoryProducts({
    products: [oosTitleMatch, descOnlyMatch, titleMatchRated],
    category: 'Fournitures',
    search: 'calculatrice',
    sessionSeed: 'cat-s1',
    nowMs: NOW,
  });
  assert.equal(searched[0].id, 'calc-star', 'In-stock high-rated title match must rank #1');
  assert.equal(searched[1].id, 'pack-desc', 'In-stock description match must precede out-of-stock item');
  assert.equal(searched[2].id, 'calc-oos', 'Out-of-stock item must sink to bottom');

  // 2. Filtre saleMode=wholesale côté serveur + tri rating_desc
  const wsOnly = rankCategoryProducts({
    products: [oosTitleMatch, descOnlyMatch, titleMatchRated],
    category: 'Fournitures',
    saleMode: 'wholesale',
    sort: 'rating_desc',
    sessionSeed: 'cat-s2',
    nowMs: NOW,
  });
  assert.equal(wsOnly.length, 2, 'Wholesale filter must exclude normal_only item');
  assert.equal(wsOnly[0].id, 'calc-star', 'In-stock highest-rated wholesale item must rank #1');
  assert.equal(wsOnly[1].id, 'calc-oos');
});

test('Phase 8 buildCategoryFallbackSuggestions returns in-stock complementary suggestions excluding displayed items', () => {
  const shown = makeProduct({ id: 'shown-1', title: 'Déjà affiché' });
  const goodAlt = makeProduct({ id: 'alt-1', title: 'Cahier premium', sales: 15, avg_rating: 4.8, reviews_count: 5 });
  const oosAlt = makeProduct({ id: 'alt-oos', title: 'Rupture', stock_qty: 0, sales: 50 });

  const suggestions = buildCategoryFallbackSuggestions(
    [shown, oosAlt, goodAlt],
    new Set(['shown-1']),
    { sessionSeed: 'fb-seed', nowMs: NOW },
    8
  );

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].id, 'alt-1', 'Must exclude shown items and out-of-stock items');
});






