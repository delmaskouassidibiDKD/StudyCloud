/**
 * ============================================================================
 * DKD STUDIO — CATALOGUE PUBLIC APIS SANS CLÉ (CORS-READY POUR DONNÉES RÉELLES)
 * ============================================================================
 * Inspiré de `public-apis/public-apis` : API HTTPS gratuites, sans clé API,
 * compatibles fetch() navigateur, avec règle stricte de fallback sur mockData.
 * ============================================================================
 */

export interface PublicApiEntry {
  id: string;
  category: string;
  name: string;
  endpoint: string;
  description: string;
  exampleFields: string;
  keywords: RegExp;
}

export const PUBLIC_APIS_CATALOG: PublicApiEntry[] = [
  {
    id: "exchange-rates",
    category: "Finance & Devises",
    name: "Open Exchange Rates (FX)",
    endpoint: "https://open.er-api.com/v6/latest/EUR",
    description: "Taux de change réels en direct pour EUR, USD, XOF, GBP, MAD, CAD…",
    exampleFields: "{ result: 'success', base_code: 'EUR', rates: { USD: 1.08, XOF: 655.95, ... } }",
    keywords: /\b(devise|change|convertisseur|monnaie|forex|euro|dollar|fcfa|xof|finance|banque|revolut)\b/i,
  },
  {
    id: "coingecko",
    category: "Crypto",
    name: "CoinGecko Simple Price",
    endpoint: "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,binancecoin&vs_currencies=eur,usd&include_24hr_change=true",
    description: "Cours crypto temps réel et variation 24h.",
    exampleFields: "{ bitcoin: { eur: 85000, eur_24h_change: 2.4 }, ... }",
    keywords: /\b(crypto|bitcoin|btc|ethereum|eth|solana|trading|bourse|blockchain|web3)\b/i,
  },
  {
    id: "open-meteo",
    category: "Météo",
    name: "Open-Meteo + Géocodage",
    endpoint: "https://api.open-meteo.com/v1/forecast?latitude=48.8566&longitude=2.3522&current=temperature_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto",
    description: "Météo en direct + prévisions 7 jours (+ géocodage https://geocoding-api.open-meteo.com/v1/search?name=Abidjan&count=5).",
    exampleFields: "{ current: { temperature_2m, wind_speed_10m }, daily: { time[], temperature_2m_max[] } }",
    keywords: /\b(m[eé]t[eé]o|weather|climat|temp[eé]rature|pr[eé]vision|pluie)\b/i,
  },
  {
    id: "rest-countries",
    category: "Géographie & Voyage",
    name: "REST Countries",
    endpoint: "https://restcountries.com/v3.1/all?fields=name,flags,capital,population,region,currencies",
    description: "Tous les pays, drapeaux SVG/PNG, capitales, populations et devises.",
    exampleFields: "[{ name: { common }, flags: { png }, capital: [], population, region }]",
    keywords: /\b(pays|drapeau|g[eé]ographie|voyage|monde|tourisme|capitale|atlas)\b/i,
  },
  {
    id: "dummyjson-products",
    category: "E-Commerce",
    name: "DummyJSON Products Catalog",
    endpoint: "https://dummyjson.com/products?limit=24",
    description: "Vrais produits structurés avec titres, prix, remises, notes, marques et photos.",
    exampleFields: "{ products: [{ id, title, description, price, discountPercentage, rating, stock, brand, category, thumbnail }] }",
    keywords: /\b(catalogue api|produits en direct|dummyjson)\b/i,
  },
  {
    id: "themealdb",
    category: "Cuisine & Recettes",
    name: "TheMealDB Recipes",
    endpoint: "https://www.themealdb.com/api/json/v1/1/search.php?s=chicken",
    description: "Recettes complètes avec photos, ingrédients et instructions.",
    exampleFields: "{ meals: [{ idMeal, strMeal, strCategory, strArea, strMealThumb, strInstructions }] }",
    keywords: /\b(recette|cuisine|ingr[eé]dient|repas|nutrition)\b/i,
  },
  {
    id: "open-library",
    category: "Livres & Bibliothèque",
    name: "Open Library Search",
    endpoint: "https://openlibrary.org/search.json?q=javascript&limit=12",
    description: "Recherche de livres mondiaux, auteurs, années et couvertures.",
    exampleFields: "{ docs: [{ key, title, author_name[], first_publish_year, cover_i }] }",
    keywords: /\b(livre|biblioth[eè]que|lecture|roman|auteur|book)\b/i,
  },
  {
    id: "opentdb",
    category: "Quiz & Culture",
    name: "Open Trivia DB",
    endpoint: "https://opentdb.com/api.php?amount=10&type=multiple",
    description: "Questions à choix multiples par catégorie et difficulté.",
    exampleFields: "{ results: [{ category, difficulty, question, correct_answer, incorrect_answers[] }] }",
    keywords: /\b(trivia|culture g[eé]n[eé]rale)\b/i,
  },
  {
    id: "universities",
    category: "Éducation",
    name: "World Universities Directory",
    endpoint: "https://universities.hipolabs.com/search?country=France",
    description: "Annuaire mondial des universités par pays.",
    exampleFields: "[{ name, country, web_pages[], domains[] }]",
    keywords: /\b(annuaire universit[eé]|universit[eé]s du monde)\b/i,
  },
];

export function matchPublicApisForPrompt(prompt: string): PublicApiEntry[] {
  const p = String(prompt || "");
  return PUBLIC_APIS_CATALOG.filter((api) => api.keywords.test(p)).slice(0, 2);
}

export function formatPublicApisSummary(apis: PublicApiEntry[] = PUBLIC_APIS_CATALOG): string {
  return apis
    .map(
      (a) =>
        `- **${a.name}** (${a.category}) : \`${a.endpoint}\`\n  ${a.description} · Format : \`${a.exampleFields}\``
    )
    .join("\n");
}
