/**
 * ============================================================================
 * STUDYCLOUD — RECHERCHE INTERNET EN DIRECT & HORLOGE TEMPS RÉEL (SANS CLÉ API)
 * ============================================================================
 * Fournit à l'IA (chat écrit `CreationAgent` + discussion vocale `/api/voice/chat`) :
 *  1. L'heure et la date exactes en temps réel dans le fuseau horaire réel de
 *     l'utilisateur (ex: Europe/Paris, Africa/Abidjan, America/Montreal...).
 *  2. Une recherche internet multi-sources en direct, rapide et sécurisée
 *     (liste blanche stricte d'hôtes HTTPS — zéro SSRF) :
 *      - DuckDuckGo Web Search (résultats web généraux) + Instant Answer
 *      - Google News RSS localisé (actualités du jour, sport, économie, tech)
 *      - Open-Meteo (météo en direct si l'utilisateur demande la météo d'une ville)
 *      - Wikipédia localisé (repères encyclopédiques & définitions)
 *      - Tavily / Brave Search en bonus automatique si une clé est configurée.
 * ============================================================================
 */

export interface LiveDateTimeContext {
  timeZone: string;
  isoUtc: string;
  localDateLabel: string;
  localTimeLabel: string;
  promptBlock: string;
}

export interface WebSearchResultItem {
  title: string;
  snippet: string;
  url: string;
  source: string;
  publishedAt?: string;
}

export interface LiveWebSearchResponse {
  query: string;
  searchedAt: string;
  weatherNote?: string;
  results: WebSearchResultItem[];
  formattedContext: string;
}

const ALLOWED_WIKI_LANGS = new Set([
  "fr",
  "en",
  "es",
  "de",
  "pt",
  "it",
  "ar",
  "ru",
  "zh",
  "ja",
  "nl",
  "tr",
  "pl",
  "ko",
  "hi",
]);

const LOCALE_BY_LANG: Record<string, string> = {
  fr: "fr-FR",
  en: "en-US",
  es: "es-ES",
  de: "de-DE",
  pt: "pt-PT",
  it: "it-IT",
  ar: "ar-SA",
  ru: "ru-RU",
  zh: "zh-CN",
  ja: "ja-JP",
  nl: "nl-NL",
  tr: "tr-TR",
  pl: "pl-PL",
  ko: "ko-KR",
  hi: "hi-IN",
};

const NEWS_REGION_BY_LANG: Record<string, { hl: string; gl: string; ceid: string }> = {
  fr: { hl: "fr", gl: "FR", ceid: "FR:fr" },
  en: { hl: "en-US", gl: "US", ceid: "US:en" },
  es: { hl: "es", gl: "ES", ceid: "ES:es" },
  de: { hl: "de", gl: "DE", ceid: "DE:de" },
  pt: { hl: "pt-PT", gl: "PT", ceid: "PT:pt-150" },
  it: { hl: "it", gl: "IT", ceid: "IT:it" },
  ar: { hl: "ar", gl: "SA", ceid: "SA:ar" },
};

const WEATHER_CODES_FR: Record<number, string> = {
  0: "ciel dégagé",
  1: "plutôt dégagé",
  2: "partiellement nuageux",
  3: "couvert",
  45: "brouillard",
  48: "brouillard givrant",
  51: "bruine légère",
  53: "bruine modérée",
  55: "bruine dense",
  61: "pluie faible",
  63: "pluie modérée",
  65: "forte pluie",
  71: "neige légère",
  73: "neige modérée",
  75: "forte neige",
  80: "averses légères",
  81: "averses modérées",
  82: "fortes averses",
  95: "orage",
  96: "orage avec grêle légère",
  99: "orage avec forte grêle",
};

export function sanitizeTimeZone(rawTimeZone?: string | null): string {
  const candidate = String(rawTimeZone || "").trim();
  if (!candidate || candidate.length > 64 || !/^[A-Za-z0-9_/+\\-]+$/.test(candidate)) {
    return "UTC";
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return "UTC";
  }
}

export function formatLiveDateTimeContext(
  rawTimeZone?: string | null,
  language = "fr",
  now: Date = new Date()
): LiveDateTimeContext {
  const timeZone = sanitizeTimeZone(rawTimeZone);
  const langCode = String(language || "fr").trim().toLowerCase().slice(0, 2);
  const locale = LOCALE_BY_LANG[langCode] || "fr-FR";

  let localDateLabel = now.toISOString().slice(0, 10);
  let localTimeLabel = now.toISOString().slice(11, 16) + " UTC";
  try {
    localDateLabel = new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(now);
    localTimeLabel = new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
  } catch {
    // Fallback ISO UTC déjà initialisé
  }

  const promptBlock =
    `REPÈRE SILENCIEUX — DATE ET HEURE ACTUELLES EN TEMPS RÉEL (usage interne uniquement) : ${localDateLabel}, ${localTimeLabel} (${timeZone}). ` +
    `RÈGLE ABSOLUE : NE MENTIONNE JAMAIS l'heure, la date, le jour ni le moment de la journée dans tes salutations ou réponses normales (ne dis jamais « il est 06h24 », « il est encore tôt », « nous sommes le… »). ` +
    `Utilise cette information UNIQUEMENT si l'utilisateur te demande explicitement l'heure, la date ou le jour actuel, ou si sa question dépend directement de la date d'aujourd'hui.`;

  return {
    timeZone,
    isoUtc: now.toISOString(),
    localDateLabel,
    localTimeLabel,
    promptBlock,
  };
}

/**
 * Détecte si un message nécessite une recherche internet en direct (actualités, météo,
 * prix, scores, événements récents, demande explicite de recherche web, etc.).
 */
export function promptNeedsWebSearch(prompt: string): boolean {
  const text = String(prompt || "").trim();
  if (!text || text.length < 4) return false;
  return /\b(recherche|rechercher|cherche|chercher|regarde\s+sur\s+(?:le\s+net|internet|google|le\s+web)|fais\s+une\s+recherche|google|internet|sur\s+le\s+web|actualit[ée]s?|infos?\s+du\s+jour|dernier|derni[èe]re|derniers|derni[èe]res|nouveau|nouvelle|nouveaux|r[ée]cent|r[ée]cente|actuel|actuelle|actuellement|en\s+ce\s+moment|aujourd['’]hui|cette\s+semaine|ce\s+mois|prix\s+d[eu]|combien\s+co[ûu]te|cours\s+d[eu]|taux\s+de\s+change|bitcoin|euro|dollar|cfa|m[ée]t[ée]o|quel\s+temps\s+fait|temp[ée]rature\s+[àa]|bourse|score|match|r[ée]sultat\s+d[eu]|qui\s+a\s+gagn[ée]|champion|pr[ée]sident\s+actuel|premier\s+ministre|news|weather|search\s+(?:online|the\s+web|internet)|latest|current\s+price|2025|2026|2027)\b/i.test(
    text
  );
}

function decodeHtmlEntities(input: string): string {
  return String(input || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 31 && n < 65535 ? String.fromCharCode(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeSearchQuery(rawQuery: string): string {
  return String(rawQuery || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function extractWeatherCity(query: string): string | null {
  const m = query.match(
    /(?:m[ée]t[ée]o|temps(?:\s+qu['’]il\s+fait)?|temp[ée]rature|weather|forecast)\s+(?:[àa]|en|au|aux|de|d['’]|in|at|for)\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'-]{1,38})/i
  );
  if (!m?.[1]) return null;
  const city = m[1]
    .replace(/\b(aujourd['’]hui|demain|maintenant|ce\s+soir|cette\s+semaine|please|svp|stp)\b.*$/i, "")
    .replace(/[?.!,;:]+$/g, "")
    .trim();
  return city.length >= 2 ? city : null;
}

async function fetchLiveWeatherNote(query: string): Promise<string | undefined> {
  const city = extractWeatherCity(query);
  if (!city) return undefined;
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr&format=json`,
      { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(3200) }
    );
    if (!geoRes.ok) return undefined;
    const geoData: any = await geoRes.json();
    const place = Array.isArray(geoData?.results) ? geoData.results[0] : null;
    if (!place || typeof place.latitude !== "number" || typeof place.longitude !== "number") return undefined;

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(place.latitude))}&longitude=${encodeURIComponent(String(place.longitude))}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto`,
      { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(3200) }
    );
    if (!wxRes.ok) return undefined;
    const wx: any = await wxRes.json();
    const cur = wx?.current;
    if (!cur || typeof cur.temperature_2m !== "number") return undefined;
    const cond = WEATHER_CODES_FR[Number(cur.weather_code)] || "conditions variables";
    const placeName = [place.name, place.country].filter(Boolean).join(", ");
    const minT = Array.isArray(wx?.daily?.temperature_2m_min) ? wx.daily.temperature_2m_min[0] : null;
    const maxT = Array.isArray(wx?.daily?.temperature_2m_max) ? wx.daily.temperature_2m_max[0] : null;
    const rangeTxt = typeof minT === "number" && typeof maxT === "number" ? ` (min ${Math.round(minT)} °C / max ${Math.round(maxT)} °C)` : "";
    return `Météo en direct à ${placeName} (Open-Meteo) : ${Math.round(cur.temperature_2m)} °C, ${cond}, vent ${Math.round(Number(cur.wind_speed_10m || 0))} km/h, humidité ${Math.round(Number(cur.relative_humidity_2m || 0))} %${rangeTxt}.`;
  } catch {
    return undefined;
  }
}

async function fetchDuckDuckGoResults(query: string): Promise<WebSearchResultItem[]> {
  const out: WebSearchResultItem[] = [];
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; StudyCloudBot/1.0; +https://studycloud.app)",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(3800),
    });
    if (res.ok) {
      const html = (await res.text()).slice(0, 180_000);
      const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex = /<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi;

      const links: Array<{ url: string; title: string }> = [];
      let lm: RegExpExecArray | null;
      while ((lm = linkRegex.exec(html)) !== null && links.length < 6) {
        let rawHref = decodeHtmlEntities(lm[1]);
        const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/);
        if (uddgMatch?.[1]) {
          try {
            rawHref = decodeURIComponent(uddgMatch[1]);
          } catch {}
        }
        const title = decodeHtmlEntities(lm[2]);
        if (title && /^https?:\/\//i.test(rawHref)) {
          links.push({ url: rawHref, title });
        }
      }

      const snippets: string[] = [];
      let sm: RegExpExecArray | null;
      while ((sm = snippetRegex.exec(html)) !== null && snippets.length < 6) {
        snippets.push(decodeHtmlEntities(sm[1]));
      }

      for (let i = 0; i < links.length; i++) {
        let host = "Web";
        try {
          host = new URL(links[i].url).hostname.replace(/^www\./, "");
        } catch {}
        const snip = snippets[i] || "";
        if (links[i].title && (snip || links[i].url)) {
          out.push({
            title: links[i].title.slice(0, 140),
            snippet: snip.slice(0, 360),
            url: links[i].url,
            source: host,
          });
        }
      }
    }
  } catch {
    // Non-bloquant
  }

  // Complément DuckDuckGo Instant Answer API (rapide pour définitions / fiches rapides)
  if (out.length < 2) {
    try {
      const iaRes = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
        { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(2800) }
      );
      if (iaRes.ok) {
        const ia: any = await iaRes.json();
        const abs = String(ia?.AbstractText || "").trim();
        if (abs) {
          out.push({
            title: String(ia?.Heading || query).slice(0, 140),
            snippet: abs.slice(0, 420),
            url: String(ia?.AbstractURL || "https://duckduckgo.com"),
            source: String(ia?.AbstractSource || "DuckDuckGo"),
          });
        }
        const related = Array.isArray(ia?.RelatedTopics) ? ia.RelatedTopics : [];
        for (const topic of related.slice(0, 3)) {
          const tText = String(topic?.Text || "").trim();
          const tUrl = String(topic?.FirstURL || "").trim();
          if (tText && tUrl && /^https?:\/\//i.test(tUrl)) {
            out.push({
              title: tText.slice(0, 90),
              snippet: tText.slice(0, 300),
              url: tUrl,
              source: "DuckDuckGo",
            });
          }
        }
      }
    } catch {
      // Non-bloquant
    }
  }

  return out;
}

async function fetchGoogleNewsRss(query: string, langCode: string): Promise<WebSearchResultItem[]> {
  const region = NEWS_REGION_BY_LANG[langCode] || NEWS_REGION_BY_LANG.fr;
  try {
    const res = await fetch(
      `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${region.hl}&gl=${region.gl}&ceid=${encodeURIComponent(region.ceid)}`,
      { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) return [];
    const xml = (await res.text()).slice(0, 120_000);
    const items: WebSearchResultItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && items.length < 4) {
      const block = m[1];
      const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);
      const dateM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const sourceM = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
      const title = decodeHtmlEntities(titleM?.[1] || "");
      const url = decodeHtmlEntities(linkM?.[1] || "");
      const source = decodeHtmlEntities(sourceM?.[1] || "Google Actualités");
      const pubDate = decodeHtmlEntities(dateM?.[1] || "");
      if (title && /^https?:\/\//i.test(url)) {
        items.push({
          title: title.slice(0, 160),
          snippet: pubDate ? `${title} (${source}, ${pubDate})` : `${title} (${source})`,
          url,
          source,
          publishedAt: pubDate || undefined,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchWikipediaResults(query: string, langCode: string): Promise<WebSearchResultItem[]> {
  const safeLang = ALLOWED_WIKI_LANGS.has(langCode) ? langCode : "fr";
  try {
    const searchRes = await fetch(
      `https://${safeLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json`,
      { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(3200) }
    );
    if (!searchRes.ok) return [];
    const sdata: any = await searchRes.json();
    const hits: any[] = Array.isArray(sdata?.query?.search) ? sdata.query.search : [];
    const out: WebSearchResultItem[] = [];
    for (const hit of hits.slice(0, 2)) {
      const title = String(hit?.title || "").trim();
      if (!title) continue;
      let extract = decodeHtmlEntities(String(hit?.snippet || ""));
      try {
        const sumRes = await fetch(
          `https://${safeLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
          { headers: { "User-Agent": "StudyCloudWebSearch/1.0" }, signal: AbortSignal.timeout(2800) }
        );
        if (sumRes.ok) {
          const sum: any = await sumRes.json();
          const ex = String(sum?.extract || "").trim();
          if (ex.length > extract.length) extract = ex.slice(0, 420);
        }
      } catch {}
      if (extract) {
        out.push({
          title,
          snippet: extract.slice(0, 420),
          url: `https://${safeLang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, "_"))}`,
          source: `Wikipédia (${safeLang})`,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchTavilyIfConfigured(query: string, apiKey?: string): Promise<WebSearchResultItem[]> {
  const key = String(apiKey || "").trim();
  if (!key) return [];
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        query,
        search_depth: "basic",
        max_results: 5,
        include_answer: false,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const list: any[] = Array.isArray(data?.results) ? data.results : [];
    return list
      .map((item) => {
        const url = String(item?.url || "").trim();
        if (!/^https?:\/\//i.test(url)) return null;
        let host = "Web";
        try {
          host = new URL(url).hostname.replace(/^www\./, "");
        } catch {}
        return {
          title: String(item?.title || host).slice(0, 150),
          snippet: String(item?.content || "").trim().slice(0, 380),
          url,
          source: host,
        };
      })
      .filter((x): x is WebSearchResultItem => Boolean(x && x.snippet));
  } catch {
    return [];
  }
}

async function fetchBraveIfConfigured(query: string, apiKey?: string): Promise<WebSearchResultItem[]> {
  const key = String(apiKey || "").trim();
  if (!key) return [];
  try {
    const res = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`,
      {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": key,
        },
        signal: AbortSignal.timeout(3800),
      }
    );
    if (!res.ok) return [];
    const data: any = await res.json();
    const list: any[] = Array.isArray(data?.web?.results) ? data.web.results : [];
    return list
      .map((item) => {
        const url = String(item?.url || "").trim();
        if (!/^https?:\/\//i.test(url)) return null;
        let host = "Web";
        try {
          host = new URL(url).hostname.replace(/^www\./, "");
        } catch {}
        return {
          title: String(item?.title || host).slice(0, 150),
          snippet: decodeHtmlEntities(String(item?.description || "")).slice(0, 380),
          url,
          source: host,
        };
      })
      .filter((x): x is WebSearchResultItem => Boolean(x && x.snippet));
  } catch {
    return [];
  }
}

export async function performLiveWebSearch(
  rawQuery: string,
  options?: {
    language?: string;
    maxResults?: number;
    tavilyApiKey?: string;
    braveApiKey?: string;
  }
): Promise<LiveWebSearchResponse> {
  const query = sanitizeSearchQuery(rawQuery);
  const searchedAt = new Date().toISOString();
  const langCode = String(options?.language || "fr").trim().toLowerCase().slice(0, 2);
  const maxResults = Math.max(2, Math.min(8, options?.maxResults || 5));

  if (!query) {
    return { query: "", searchedAt, results: [], formattedContext: "" };
  }

  const [weatherNote, tavilyRes, braveRes, ddgRes, newsRes, wikiRes] = await Promise.all([
    fetchLiveWeatherNote(query),
    fetchTavilyIfConfigured(query, options?.tavilyApiKey),
    fetchBraveIfConfigured(query, options?.braveApiKey),
    fetchDuckDuckGoResults(query),
    fetchGoogleNewsRss(query, langCode),
    fetchWikipediaResults(query, langCode),
  ]);

  const combined = [...tavilyRes, ...braveRes, ...ddgRes, ...newsRes, ...wikiRes];
  const deduped: WebSearchResultItem[] = [];
  const seenKeys = new Set<string>();
  for (const item of combined) {
    const key = `${item.title.toLowerCase().slice(0, 50)}|${item.source.toLowerCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(item);
    if (deduped.length >= maxResults) break;
  }

  const lines: string[] = [];
  if (weatherNote) {
    lines.push(`- [MÉTÉO EN DIRECT] ${weatherNote}`);
  }
  for (const item of deduped) {
    const dateSuffix = item.publishedAt ? ` (${item.publishedAt})` : "";
    lines.push(`- [${item.source}] ${item.title}${dateSuffix} : ${item.snippet}`);
  }

  const formattedContext =
    lines.length > 0
      ? `RÉSULTATS DE RECHERCHE INTERNET EN DIRECT (effectuée à l'instant pour « ${query} ») :\n${lines.join("\n")}\nConsigne : appuie-toi sur ces résultats réels et récents, cite naturellement la source (ex: « D'après … »), et ne dis JAMAIS que tu n'as pas accès à internet.`
      : "";

  return {
    query,
    searchedAt,
    weatherNote,
    results: deduped,
    formattedContext,
  };
}
