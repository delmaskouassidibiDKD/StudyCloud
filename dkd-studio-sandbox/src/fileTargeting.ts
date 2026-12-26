export interface TargetableFileEntry {
  fileId: string;
  fileName: string;
  isPriority: boolean;
  keywords: string[];
}

export function normalizeForMatch(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ORDINAL_INDEX_PATTERNS: Array<{ index: number; regex: RegExp }> = [
  { index: 0, regex: /\b(premier|1er|1ere|premiere|tout premier|first file|first document)\b/ },
  { index: 1, regex: /\b(deuxieme|2e|2eme|second|seconde|second file|second document)\b/ },
  { index: 2, regex: /\b(troisieme|3e|3eme|third file|third document)\b/ },
  { index: 3, regex: /\b(quatrieme|4e|4eme|fourth file|fourth document)\b/ },
  { index: 4, regex: /\b(cinquieme|5e|5eme|fifth file|fifth document)\b/ },
  { index: 5, regex: /\b(sixieme|6e|6eme)\b/ },
  { index: 6, regex: /\b(septieme|7e|7eme)\b/ },
  { index: 7, regex: /\b(huitieme|8e|8eme)\b/ },
  { index: 8, regex: /\b(neuvieme|9e|9eme)\b/ },
  { index: 9, regex: /\b(dixieme|10e|10eme)\b/ },
];

export function extractRequestedFileNumbers(prompt: string): number[] {
  const raw = String(prompt || "");
  const norm = normalizeForMatch(raw);
  const found: number[] = [];
  const pushNum = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= 30 && !found.includes(n)) {
      found.push(n);
    }
  };

  // Motifs explicites : "#1", "fichier #2", "fichier numero 1", "fichier n 2", "document 3", "doc numero 2", "numero 1"
  const hashMatches = raw.matchAll(/(?:^|[\s(])#(\d{1,2})\b/g);
  for (const m of hashMatches) pushNum(Number(m[1]));

  const explicitPatterns = [
    /\b(?:fichier|document|doc|cours|pdf|file)\s*(?:numero|num|no|n)?\s*(\d{1,2})\b/g,
    /\b(?:numero|num|no)\s*(\d{1,2})\b/g,
  ];
  for (const re of explicitPatterns) {
    for (const m of norm.matchAll(re)) pushNum(Number(m[1]));
  }

  for (const ord of ORDINAL_INDEX_PATTERNS) {
    if (ord.regex.test(norm)) {
      pushNum(ord.index + 1);
    }
  }
  return found;
}

export function detectExplicitTargetFile<T extends TargetableFileEntry>(
  prompt: string,
  files: T[]
): { file: T; order: number } | null {
  if (!prompt || !Array.isArray(files) || files.length === 0) return null;
  const normPrompt = normalizeForMatch(prompt);
  if (!normPrompt) return null;

  // 1. Numéro explicite (#1, "fichier numéro 1", "fichier 2", "premier fichier", "2ème fichier", ...)
  const nums = extractRequestedFileNumbers(prompt);
  for (const n of nums) {
    const target = files[n - 1];
    if (target) {
      return { file: target, order: n };
    }
  }

  // 2. "dernier fichier" -> le fichier le plus récemment envoyé (dernier de la liste chronologique)
  if (/\b(dernier fichier|dernier document|fichier le plus recent|document le plus recent|last file|latest file)\b/.test(normPrompt)) {
    return { file: files[files.length - 1], order: files.length };
  }

  // 2b. "fichier précédent" / "ancien fichier" -> le fichier non-prioritaire le plus récent
  if (/\b(fichier precedent|document precedent|ancien fichier|fichier d avant|precedent fichier)\b/.test(normPrompt)) {
    const nonPrio = files
      .map((file, idx) => ({ file, order: idx + 1 }))
      .filter((x) => !x.file.isPriority);
    if (nonPrio.length > 0) {
      return nonPrio[nonPrio.length - 1];
    }
  }

  // 2c. Ciblage par TYPE de fichier explicite (PDF, Word/DOCX, PowerPoint/PPTX, Excel, Image/Photo, Audio, Vidéo)
  // Uniquement si un ou plusieurs fichiers correspondent à ce type (prend le plus récent correspondant)
  const typeMatchers: Array<{ promptRx: RegExp; fileRx: RegExp }> = [
    { promptRx: /\b(?:le|ce|du|mon|au|sur le)?\s*(?:fichier\s+)?pdf\b/, fileRx: /\.pdf$/i },
    { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|document\s+)?(?:word|docx|doc)\b/, fileRx: /\.(?:docx?|odt|rtf)$/i },
    { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|presentation\s+)?(?:powerpoint|pptx?|diapo|slides?)\b/, fileRx: /\.(?:pptx?|odp)$/i },
    { promptRx: /\b(?:le|ce|du|mon)?\s*(?:fichier\s+|tableau\s+)?(?:excel|xlsx?|csv)\b/, fileRx: /\.(?:xlsx?|csv|ods)$/i },
    { promptRx: /\b(?:l|la|cette|mon|ma|sur l|de l)?\s*(?:image|photo|capture|screenshot)\b/, fileRx: /\.(?:png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i },
    { promptRx: /\b(?:l|le|ce|mon)?\s*(?:fichier\s+)?(?:audio|mp3|vocal|enregistrement|son)\b/, fileRx: /\.(?:mp3|wav|ogg|m4a|flac|aac|webm)$/i },
    { promptRx: /\b(?:la|cette|ma|le\s+fichier)?\s*(?:video|mp4)\b/, fileRx: /\.(?:mp4|mov|mkv|avi|webm)$/i },
  ];
  for (const tm of typeMatchers) {
    if (tm.promptRx.test(normPrompt)) {
      const matching = files
        .map((file, idx) => ({ file, order: idx + 1 }))
        .filter((x) => tm.fileRx.test(x.file.fileName || ""));
      // Si tous les fichiers de la conversation sont de ce même type (ex: 3 PDF), ne pas écraser la priorité !
      if (matching.length > 0 && matching.length < files.length) {
        return matching[matching.length - 1];
      }
    }
  }

  // 3. Correspondance par nom de fichier (exacte ou mots significatifs)
  let bestMatch: { file: T; order: number; score: number } | null = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const baseName = normalizeForMatch(f.fileName.replace(/\.[a-z0-9]{1,6}$/i, ""));
    if (!baseName) continue;
    const nameWords = baseName.split(" ").filter((w) => w.length >= 3);
    let score = 0;
    if (baseName.length >= 4 && normPrompt.includes(baseName)) {
      score = 100 + baseName.length;
    } else if (nameWords.length >= 2) {
      const hits = nameWords.filter((w) => normPrompt.includes(w));
      if (hits.length >= 2) score = 50 + hits.length * 10;
    } else if (nameWords.length === 1 && nameWords[0].length >= 4 && normPrompt.includes(nameWords[0])) {
      score = 40 + nameWords[0].length;
    }
    if (score > 0 && (!bestMatch || score > bestMatch.score)) {
      bestMatch = { file: f, order: i + 1, score };
    }
  }
  if (bestMatch) return { file: bestMatch.file, order: bestMatch.order };

  // 4. Correspondance distinctive par mot-clé d'un fichier (uniquement si un seul fichier ressort clairement)
  let bestKwMatch: { file: T; order: number; hits: number } | null = null;
  let kwTie = false;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const kws = Array.isArray(f.keywords) ? f.keywords : [];
    const hits = kws.filter((kw) => {
      const nkw = normalizeForMatch(kw);
      return nkw.length >= 5 && new RegExp(`\\b${nkw}\\b`).test(normPrompt);
    }).length;
    if (hits > 0) {
      if (!bestKwMatch || hits > bestKwMatch.hits) {
        bestKwMatch = { file: f, order: i + 1, hits };
        kwTie = false;
      } else if (hits === bestKwMatch.hits) {
        kwTie = true;
      }
    }
  }
  if (bestKwMatch && !kwTie) {
    return { file: bestKwMatch.file, order: bestKwMatch.order };
  }

  return null;
}

export function detectInvokedOlderFiles<T extends TargetableFileEntry>(
  prompt: string,
  files: T[]
): string[] {
  if (!prompt || files.length <= 1) return [];
  const normPrompt = normalizeForMatch(prompt);
  const matched: string[] = [];

  const wantsAll = /\b(tous les fichiers|tous mes fichiers|tous les documents|tous mes documents|compare|comparer|comparaison|synthese globale|ensemble des fichiers)\b/.test(
    normPrompt
  );
  if (wantsAll) {
    return files.filter((f) => !f.isPriority).slice(0, 3).map((f) => f.fileId);
  }

  const explicit = detectExplicitTargetFile(prompt, files);
  if (explicit && !explicit.file.isPriority) {
    matched.push(explicit.file.fileId);
  }

  const requestedNums = extractRequestedFileNumbers(prompt);
  for (const n of requestedNums) {
    const f = files[n - 1];
    if (f && !f.isPriority && !matched.includes(f.fileId)) {
      matched.push(f.fileId);
    }
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.isPriority || matched.includes(f.fileId)) continue;
    const baseName = normalizeForMatch(f.fileName.replace(/\.[a-z0-9]{1,6}$/i, ""));
    const nameWords = baseName.split(" ").filter((w) => w.length >= 3);
    const directNameHit =
      (baseName.length >= 4 && normPrompt.includes(baseName)) ||
      (nameWords.length >= 2 && nameWords.filter((w) => normPrompt.includes(w)).length >= 2);
    const kwHits = (f.keywords || []).filter((kw) => kw.length >= 5 && normPrompt.includes(normalizeForMatch(kw)));
    if (directNameHit || kwHits.length >= 2) {
      matched.push(f.fileId);
    }
  }
  return matched;
}
