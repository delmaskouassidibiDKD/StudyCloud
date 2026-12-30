/**
 * ============================================================================
 * PLUME STUDIO — "BRAS IA" NATIFS VERCEL AI SDK + FALLBACK BALISES
 * ============================================================================
 * Donne à l'assistant Plume Studio de véritables outils natifs exécutables sur :
 *  - Les vrais PDF importés (sans jamais les décomposer, zéro carré ni boîte !)
 *  - Les vrais fichiers Word (.docx) importés (sans casser leur mise en page !)
 *  - Les documents créatifs (rapports, mémoires, CV, e-books, certificats, devis)
 * Compatible 100 % avec TOUS les modèles du Tableau de bord Admin (Cloudflare Workers AI,
 * OpenRouter, Gemini, Claude, OpenAI, DeepSeek, Mistral, Llama, Gemma 4).
 */
import { jsonSchema, tool } from 'ai';

export const ALLOWED_PLUME_ACTION_TYPES = new Set([
  'REPLACE_TEXT',
  'ADD_TEXT_BOX',
  'DRAW_SHAPE',
  'GENERATE_AND_PLACE_IMAGE',
  'INSERT_ATTACHED_IMAGE',
  'ADD_TABLE_CARD',
  'INSERT_PAGE',
  'CREATE_NEW_VERSION',
  'EDIT_CREATIVE_DOCUMENT',
  'ADD_REVIEW_NOTE',
  // 5 outils chirurgicaux serveur (Secrets de fabrication n°1 à n°5)
  'UPDATE_BLOCK',
  'MOVE_OR_RESIZE_IMAGE',
  'UPDATE_THEME',
  'INSERT_CARD_OR_TABLE',
  'RENDER_DOCUMENT',
]);

export interface SanitizedPlumeAction {
  id: string;
  type: string;
  label: string;
  summary: string;
  page?: number;
  payload: Record<string, any>;
}

const ACTIONS_OPEN_TAG = '<PLUME_ACTIONS>';

export function buildPlumeArmsSystemPrompt(params: {
  documentMode: 'pdf-faithful' | 'docx-faithful' | 'creative';
  documentTitle: string;
  currentPage: number;
  totalPages: number;
  isViewingOriginal: boolean;
  hasAttachedImage: boolean;
  documentOutline: string;
  pageText: string;
}): string {
  const modeDesc =
    params.documentMode === 'pdf-faithful'
      ? 'VRAI PDF IMPORTÉ (mode fidèle style Word : tu PEUX modifier, corriger, remplacer le texte exact en place, écrire de nouveaux paragraphes, ajouter des tableaux, insérer des images ou ajouter des pages/couvertures sur la Version modifiée tout en préservant l’Original intact à droite).'
      : params.documentMode === 'docx-faithful'
        ? 'VRAI DOCUMENT WORD (.docx) IMPORTÉ (mode fidèle : tu PEUX remplacer du texte, ajouter des paragraphes, tableaux et images dans la Version modifiée en gardant 100 % des styles et l’Original intact à droite).'
        : 'DOCUMENT CRÉATIF PLUME STUDIO (rapport, mémoire, e-book, CV, certificat, roman ou devis éditable par sections et exportable PDF/Word).';

  return [
    'Tu es l’assistant éditorial intelligent de Plume Studio (StudyCloud), doté de véritables OUTILS / BRAS pour manipuler directement les PDF, documents Word et rapports de l’utilisateur.',
    'Réponds toujours en français clair, naturel, structuré et direct. Ne mentionne jamais de noms de modèles internes ni de plateforme externe.',
    'IMPORTANT : Tu AS parfaitement la capacité de manipuler et modifier les PDF et fichiers Word grâce à tes outils ! Ne dis JAMAIS « je ne peux pas modifier les PDF » ou « je ne peux pas éditer ce fichier ».',
    'Quand tu cites une page précise, écris explicitement « Page X » (ex. « Page 2 »).',
    '',
    '=== LES 5 RÈGLES D’OR DE PRÉCISION ÉDITORIALE ===',
    '1. PATCH CHIRURGICAL UNIQUEMENT : Ne réécris JAMAIS tout un long document (40-80 pages) pour une retouche ! Utilise `update_block`, `move_or_resize_image`, `update_theme`, `insert_card_or_table` ou `plume_replace_text` pour ne toucher QU’AU bloc, à la section ou à la page demandée, en laissant 100 % du reste intact.',
    '2. INTÉGRITÉ DES CHIFFRES ET NOMS PROPRES : Ne modifie JAMAIS les montants, pourcentages, tableaux chiffrés, dates ou noms propres existants sauf demande explicite de l’utilisateur.',
    '3. IMAGES VERROUILLÉES EN LIGNE : Pour déplacer ou redimensionner une photo/schéma extrait du document, utilise `move_or_resize_image(imageId, targetSectionId, widthCm, align, caption)`. Toutes les images sont automatiquement verrouillées en ligne avec leur légende attachée (jamais flottantes).',
    '4. THÈME, CADRES & SURBRILLANCE : Pour changer la couleur d’accent, activer un cadre double filet, ajuster les marges ou la police, utilise `update_theme`. Pour ajouter un encadré ou un tableau avec ligne totale surlignée en jaune, utilise `insert_card_or_table` avec `highlightRows`.',
    '5. COMPILATION & CONTRÔLE QUALITÉ SERVEUR : Si l’utilisateur demande de compiler, générer ou vérifier le PDF/Word final (sans page blanche ni tableau coupé), appelle `render_document`.',
    '',
    '=== COMMENT UTILISER TES BRAS SUR LE DOCUMENT ===',
    '- Si l’utilisateur pose une simple QUESTION, demande un résumé, une explication ou un avis sans demander de modification : réponds simplement en français, sans appeler d’outil de modification.',
    '- Si l’utilisateur demande une modification : appelle directement les outils natifs (`update_block`, `move_or_resize_image`, `update_theme`, `insert_card_or_table`, `render_document`, `plume_replace_text`, `plume_add_text`, `plume_add_table`, `plume_insert_page`, `plume_generate_image`, `plume_insert_attached_image`, `plume_create_version`, `plume_edit_creative_doc`, `plume_add_note`), PUIS confirme clairement en français ce que tu as fait.',
    '- Si les outils natifs ne sont pas disponibles sur ton moteur, ajoute en toute fin de réponse un bloc strict (sans ```json autour) parmi les types UPDATE_BLOCK, MOVE_OR_RESIZE_IMAGE, UPDATE_THEME, INSERT_CARD_OR_TABLE, RENDER_DOCUMENT, REPLACE_TEXT, ADD_TEXT_BOX, ADD_TABLE_CARD, INSERT_PAGE, GENERATE_AND_PLACE_IMAGE, INSERT_ATTACHED_IMAGE, CREATE_NEW_VERSION, EDIT_CREATIVE_DOCUMENT, ADD_REVIEW_NOTE :',
    '<PLUME_ACTIONS>',
    '[{"type":"UPDATE_BLOCK","label":"Corriger le bloc","summary":"Met à jour le paragraphe ciblé","page":1,"payload":{"sectionId":"sec-1","blockId":"blk-1","text":"Nouveau texte","style":{"bold":true,"color":"#1E3A8A"}}}]',
    '</PLUME_ACTIONS>',
    '- Pour REPLACE_TEXT sur un PDF : copie exactement une ligne ou une phrase du « Contenu de la Page » ci-dessous dans `findText` pour un remplacement propre et invisible en place.',
    '- Pour ADD_TEXT_BOX : écris naturellement comme dans Word (sans cadre ni carré).',
    params.isViewingOriginal
      ? '- Note : l’utilisateur regarde actuellement l’onglet Original (verrouillé). Tes modifications basculeront automatiquement sur « Version modifiée » (à gauche) afin de laisser l’Original intact.'
      : '',
    params.hasAttachedImage
      ? '- L’utilisateur a JOINT UNE IMAGE dans ce message ! S’il demande de la coller/insérer dans le document ou en couverture, utilise `plume_insert_attached_image` (ou INSERT_ATTACHED_IMAGE).'
      : '',
    '',
    '--- CONTEXTE DU DOCUMENT ACTUELLEMENT OUVERT ---',
    `Mode du document : ${modeDesc}`,
    `Titre du document : ${params.documentTitle}`,
    `Page / Section actuellement affichée : Page ${params.currentPage} sur ${params.totalPages}`,
    params.documentOutline ? `\nPlan / Aperçu des pages du document :\n${params.documentOutline}` : '',
    params.pageText
      ? `\nContenu exact de la Page ${params.currentPage} (ligne par ligne) :\n${params.pageText}`
      : `\n(Page ${params.currentPage} sans texte brut extractible — analyse visuelle active si image jointe.)`,
  ]
    .filter(Boolean)
    .join('\n');
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Number(Math.max(min, Math.min(max, n)).toFixed(2));
}

function safeHex(v: unknown, fallback?: string): string | undefined {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (s === 'transparent') return 'transparent';
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
}

export function sanitizePlumeActionItem(
  raw: any,
  idx: number,
  defaultPage: number
): SanitizedPlumeAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim().toUpperCase();
  if (!ALLOWED_PLUME_ACTION_TYPES.has(type)) return null;

  const rawPayload =
    raw.payload && typeof raw.payload === 'object' ? { ...raw, ...raw.payload } : raw;
  const page = Math.max(
    1,
    Math.min(2000, Math.round(Number(raw.page ?? rawPayload.page ?? defaultPage) || defaultPage))
  );
  const label = String(raw.label || type.replace(/_/g, ' ')).trim().slice(0, 90);
  const summary = String(raw.summary || label).trim().slice(0, 260);
  const payload: Record<string, any> = {};

  if (type === 'REPLACE_TEXT') {
    const findText = String(rawPayload.findText || rawPayload.oldText || '').trim().slice(0, 600);
    const replaceText = String(rawPayload.replaceText ?? rawPayload.newText ?? '').trim().slice(0, 1200);
    if (!findText) return null;
    payload.page = page;
    payload.findText = findText;
    payload.replaceText = replaceText;
    if (rawPayload.fontFamily) payload.fontFamily = String(rawPayload.fontFamily).slice(0, 40);
    if (rawPayload.color) payload.color = safeHex(rawPayload.color, '#0F172A');
    if (rawPayload.bgColor) payload.bgColor = safeHex(rawPayload.bgColor, '#FFFFFF');
    if (rawPayload.bold !== undefined) payload.bold = Boolean(rawPayload.bold);
    if (rawPayload.italic !== undefined) payload.italic = Boolean(rawPayload.italic);
    if (rawPayload.underline !== undefined) payload.underline = Boolean(rawPayload.underline);
    if (rawPayload.fontSize !== undefined) payload.fontSize = clampNum(rawPayload.fontSize, 7, 36, 10.5);
  } else if (type === 'ADD_TEXT_BOX') {
    const text = String(rawPayload.text || '').trim().slice(0, 4000);
    if (!text) return null;
    payload.page = page;
    payload.xPct = clampNum(rawPayload.xPct, 2, 88, 10);
    payload.yPct = clampNum(rawPayload.yPct, 2, 92, 75);
    payload.wPct = clampNum(rawPayload.wPct, 10, 92, 80);
    payload.hPct = clampNum(rawPayload.hPct, 3, 60, 8);
    payload.text = text;
    if (rawPayload.fontFamily) payload.fontFamily = String(rawPayload.fontFamily).slice(0, 40);
    payload.fontSize = clampNum(rawPayload.fontSize, 7, 36, 11);
    payload.bold = Boolean(rawPayload.bold);
    payload.italic = Boolean(rawPayload.italic);
    payload.underline = Boolean(rawPayload.underline);
    payload.color = safeHex(rawPayload.color, '#0F172A');
    payload.bgColor = safeHex(rawPayload.bgColor, 'transparent');
    payload.align = ['left', 'center', 'right', 'justify'].includes(String(rawPayload.align))
      ? rawPayload.align
      : 'left';
  } else if (type === 'DRAW_SHAPE') {
    const shape = ['rect', 'highlight', 'line', 'arrow'].includes(String(rawPayload.shape))
      ? String(rawPayload.shape)
      : 'highlight';
    payload.page = page;
    payload.shape = shape;
    payload.xPct = clampNum(rawPayload.xPct, 0, 95, 8);
    payload.yPct = clampNum(rawPayload.yPct, 0, 95, 20);
    payload.wPct = clampNum(rawPayload.wPct, -95, 96, 84);
    payload.hPct = clampNum(rawPayload.hPct, -95, 90, 8);
    payload.color = safeHex(rawPayload.color, '#1E3A8A');
    payload.bgColor = safeHex(rawPayload.bgColor, shape === 'highlight' ? '#FEF08A' : 'transparent');
    payload.borderColor = safeHex(rawPayload.borderColor, '#1E3A8A');
    if (rawPayload.text) payload.text = String(rawPayload.text).trim().slice(0, 1000);
    payload.opacity = clampNum(rawPayload.opacity, 0.1, 1, shape === 'highlight' ? 0.42 : 0.94);
  } else if (type === 'GENERATE_AND_PLACE_IMAGE') {
    const prompt = String(rawPayload.prompt || '').trim().slice(0, 800);
    if (!prompt) return null;
    payload.page = page;
    payload.prompt = prompt;
    payload.aspectRatio = ['3:4', '16:9', '1:1'].includes(String(rawPayload.aspectRatio))
      ? String(rawPayload.aspectRatio)
      : '16:9';
    payload.target = rawPayload.target === 'cover' ? 'cover' : 'page';
    payload.xPct = clampNum(rawPayload.xPct, 2, 80, 15);
    payload.yPct = clampNum(rawPayload.yPct, 2, 80, 42);
    payload.wPct = clampNum(rawPayload.wPct, 12, 92, 70);
    payload.hPct = clampNum(rawPayload.hPct, 10, 80, 32);
    payload.caption = String(rawPayload.caption || prompt.slice(0, 60)).trim().slice(0, 120);
  } else if (type === 'INSERT_ATTACHED_IMAGE') {
    payload.page = page;
    payload.target = rawPayload.target === 'cover' ? 'cover' : 'page';
    payload.xPct = clampNum(rawPayload.xPct, 2, 80, 18);
    payload.yPct = clampNum(rawPayload.yPct, 2, 80, 35);
    payload.wPct = clampNum(rawPayload.wPct, 12, 92, 64);
    payload.hPct = clampNum(rawPayload.hPct, 10, 80, 35);
    payload.caption = String(rawPayload.caption || 'Image insérée').trim().slice(0, 120);
  } else if (type === 'ADD_TABLE_CARD') {
    const headers = Array.isArray(rawPayload.headers)
      ? rawPayload.headers
          .map((h: any) => String(h || '').trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    const rows = Array.isArray(rawPayload.rows)
      ? rawPayload.rows
          .filter((r: any) => Array.isArray(r))
          .slice(0, 20)
          .map((r: any[]) =>
            r.slice(0, Math.max(1, headers.length)).map((c: any) => String(c ?? '').trim().slice(0, 120))
          )
      : [];
    if (headers.length === 0) return null;
    payload.page = page;
    payload.xPct = clampNum(rawPayload.xPct, 2, 80, 8);
    payload.yPct = clampNum(rawPayload.yPct, 2, 85, 45);
    payload.wPct = clampNum(rawPayload.wPct, 20, 96, 84);
    payload.headers = headers;
    payload.rows = rows.length > 0 ? rows : [headers.map(() => '—')];
    payload.accentColor = safeHex(rawPayload.accentColor, '#1E3A8A');
    if (rawPayload.title) payload.title = String(rawPayload.title).trim().slice(0, 120);
  } else if (type === 'INSERT_PAGE') {
    payload.insertAfterPage = Math.max(
      0,
      Math.min(2000, Math.round(Number(rawPayload.insertAfterPage ?? page) || 0))
    );
    payload.isCover = Boolean(rawPayload.isCover);
    payload.title = String(rawPayload.title || 'Nouvelle page').trim().slice(0, 160);
    if (rawPayload.subtitle) payload.subtitle = String(rawPayload.subtitle).trim().slice(0, 260);
    if (rawPayload.organization) payload.organization = String(rawPayload.organization).trim().slice(0, 120);
    if (rawPayload.author) payload.author = String(rawPayload.author).trim().slice(0, 120);
    if (rawPayload.dateLabel) payload.dateLabel = String(rawPayload.dateLabel).trim().slice(0, 60);
    if (rawPayload.body) payload.body = String(rawPayload.body).trim().slice(0, 4500);
    if (Array.isArray(rawPayload.bullets)) {
      payload.bullets = rawPayload.bullets
        .map((b: any) => String(b || '').trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 16);
    }
    if (rawPayload.table && Array.isArray(rawPayload.table.headers)) {
      payload.table = {
        headers: rawPayload.table.headers.map((h: any) => String(h || '').slice(0, 60)).slice(0, 8),
        rows: Array.isArray(rawPayload.table.rows)
          ? rawPayload.table.rows
              .slice(0, 15)
              .map((r: any) => (Array.isArray(r) ? r.map((c: any) => String(c ?? '').slice(0, 100)) : []))
          : [],
      };
    }
    payload.accentColor = safeHex(rawPayload.accentColor, '#1E3A8A');
  } else if (type === 'CREATE_NEW_VERSION') {
    const instruction = String(rawPayload.instruction || summary).trim().slice(0, 2000);
    if (!instruction) return null;
    payload.versionLabel = String(rawPayload.versionLabel || 'Version modifiée').trim().slice(0, 32);
    payload.instruction = instruction;
  } else if (type === 'EDIT_CREATIVE_DOCUMENT') {
    const instruction = String(rawPayload.instruction || summary).trim().slice(0, 2500);
    if (!instruction) return null;
    payload.instruction = instruction;
  } else if (type === 'ADD_REVIEW_NOTE') {
    const text = String(rawPayload.text || summary).trim().slice(0, 1000);
    if (!text) return null;
    payload.page = page;
    payload.text = text;
  } else if (type === 'UPDATE_BLOCK') {
    if (rawPayload.sectionId || rawPayload.section_id) {
      payload.sectionId = String(rawPayload.sectionId || rawPayload.section_id).trim().slice(0, 80);
    }
    if (rawPayload.blockId || rawPayload.block_id) {
      payload.blockId = String(rawPayload.blockId || rawPayload.block_id).trim().slice(0, 80);
    }
    if (rawPayload.findText) payload.findText = String(rawPayload.findText).trim().slice(0, 400);
    if (typeof rawPayload.text === 'string' && rawPayload.text.trim()) {
      payload.text = rawPayload.text.trim().slice(0, 6000);
    }
    const rawStyle = rawPayload.style && typeof rawPayload.style === 'object' ? rawPayload.style : rawPayload;
    const style: Record<string, any> = {};
    if (rawStyle.bold !== undefined) style.bold = Boolean(rawStyle.bold);
    if (rawStyle.italic !== undefined) style.italic = Boolean(rawStyle.italic);
    if (rawStyle.underline !== undefined) style.underline = Boolean(rawStyle.underline);
    if (rawStyle.color) style.color = safeHex(rawStyle.color, '#0F172A');
    if (rawStyle.highlight) style.highlight = safeHex(rawStyle.highlight, '#FEF08A');
    if (['left', 'center', 'right', 'justify'].includes(String(rawStyle.align))) {
      style.align = String(rawStyle.align);
    }
    if (Object.keys(style).length > 0) payload.style = style;
    if (!payload.text && !payload.style) return null;
    payload.page = page;
  } else if (type === 'MOVE_OR_RESIZE_IMAGE') {
    const imageId = String(rawPayload.imageId || rawPayload.image_id || '').trim().slice(0, 120);
    if (!imageId && !rawPayload.caption) return null;
    if (imageId) payload.imageId = imageId;
    if (rawPayload.targetSectionId || rawPayload.target_section || rawPayload.sectionId) {
      payload.targetSectionId = String(
        rawPayload.targetSectionId || rawPayload.target_section || rawPayload.sectionId
      )
        .trim()
        .slice(0, 80);
    }
    if (rawPayload.widthCm !== undefined || rawPayload.width_cm !== undefined) {
      payload.widthCm = clampNum(rawPayload.widthCm ?? rawPayload.width_cm, 3.5, 16.5, 13.5);
    }
    if (rawPayload.maxHeightCm !== undefined || rawPayload.max_height_cm !== undefined) {
      payload.maxHeightCm = clampNum(rawPayload.maxHeightCm ?? rawPayload.max_height_cm, 3.0, 14.0, 10.5);
    }
    payload.align = ['left', 'center', 'right'].includes(String(rawPayload.align))
      ? String(rawPayload.align)
      : 'center';
    if (rawPayload.caption) payload.caption = String(rawPayload.caption).trim().slice(0, 160);
    payload.page = page;
  } else if (type === 'UPDATE_THEME') {
    if (rawPayload.accentColor || rawPayload.accent_color) {
      payload.accentColor = safeHex(rawPayload.accentColor || rawPayload.accent_color, '#1E3A8A');
    }
    if (rawPayload.secondaryColor || rawPayload.secondary_color) {
      payload.secondaryColor = safeHex(rawPayload.secondaryColor || rawPayload.secondary_color, '#334155');
    }
    const bs = String(rawPayload.borderStyle || rawPayload.border_style || '').trim().toLowerCase();
    if (['double', 'single', 'none'].includes(bs)) {
      payload.borderStyle = bs;
      payload.showBorder = bs !== 'none';
    } else if (rawPayload.showBorder !== undefined) {
      payload.showBorder = Boolean(rawPayload.showBorder);
    }
    const rawMargins = rawPayload.marginsCm ?? rawPayload.margins;
    if (typeof rawMargins === 'number' && Number.isFinite(rawMargins)) {
      payload.marginsCm = clampNum(rawMargins, 1.0, 4.0, 2.0);
    } else if (rawMargins && typeof rawMargins === 'object') {
      payload.marginsCm = {
        top: clampNum(rawMargins.top, 1.0, 4.0, 2.0),
        right: clampNum(rawMargins.right, 1.0, 4.0, 2.0),
        bottom: clampNum(rawMargins.bottom, 1.0, 4.0, 2.0),
        left: clampNum(rawMargins.left, 1.0, 4.0, 2.0),
      };
    }
    if (rawPayload.fontFamily || rawPayload.font_family) {
      payload.fontFamily = String(rawPayload.fontFamily || rawPayload.font_family).trim().slice(0, 40);
    }
    if (['editorial', 'moderne', 'certificat', 'livre'].includes(String(rawPayload.theme))) {
      payload.theme = String(rawPayload.theme);
    }
  } else if (type === 'INSERT_CARD_OR_TABLE') {
    if (rawPayload.sectionId || rawPayload.section_id) {
      payload.sectionId = String(rawPayload.sectionId || rawPayload.section_id).trim().slice(0, 80);
    }
    if (rawPayload.afterBlockId || rawPayload.after_block_id) {
      payload.afterBlockId = String(rawPayload.afterBlockId || rawPayload.after_block_id).trim().slice(0, 80);
    }
    const isTable =
      rawPayload.kind === 'table' || (Array.isArray(rawPayload.headers) && rawPayload.headers.length > 0);
    payload.kind = isTable ? 'table' : 'card';
    if (rawPayload.title) payload.title = String(rawPayload.title).trim().slice(0, 140);
    if (isTable) {
      const headers = Array.isArray(rawPayload.headers)
        ? rawPayload.headers.map((h: any) => String(h || '').trim().slice(0, 60)).filter(Boolean).slice(0, 10)
        : [];
      if (headers.length === 0) return null;
      payload.headers = headers;
      payload.rows = Array.isArray(rawPayload.rows)
        ? rawPayload.rows
            .filter((r: any) => Array.isArray(r))
            .slice(0, 40)
            .map((r: any[]) => r.slice(0, headers.length).map((c: any) => String(c ?? '').trim().slice(0, 140)))
        : [headers.map(() => '—')];
      if (Array.isArray(rawPayload.highlightRows || rawPayload.highlight_rows)) {
        payload.highlightRows = (rawPayload.highlightRows || rawPayload.highlight_rows)
          .map((n: any) => Number(n))
          .filter((n: number) => Number.isInteger(n) && n >= 0 && n < 40);
      }
      if (rawPayload.highlightColor || rawPayload.highlight_color) {
        payload.highlightColor = safeHex(rawPayload.highlightColor || rawPayload.highlight_color, '#FEF08A');
      }
    } else {
      const text = String(rawPayload.text || '').trim().slice(0, 4000);
      if (!text) return null;
      payload.text = text;
    }
    if (rawPayload.accentColor || rawPayload.accent_color) {
      payload.accentColor = safeHex(rawPayload.accentColor || rawPayload.accent_color, '#1E3A8A');
    }
    payload.page = page;
  } else if (type === 'RENDER_DOCUMENT') {
    const fmt = String(rawPayload.format || 'both').trim().toLowerCase();
    payload.format = ['pdf', 'docx', 'both'].includes(fmt) ? fmt : 'both';
    payload.runVisionQa = Boolean(rawPayload.runVisionQa ?? rawPayload.run_vision_qa ?? false);
  }

  return {
    id: `pact_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    type,
    label,
    summary,
    page,
    payload,
  };
}

/**
 * Construit la suite d'outils natifs Vercel AI SDK (compatible 100 % Workers AI,
 * Gemma 4, Llama 3.3, GPT-OSS, OpenRouter, Claude, Gemini, OpenAI) qui enregistre
 * chaque manipulation demandée sur le PDF, le Word ou le document créatif.
 */
export function buildPlumeNativeTools(opts: {
  defaultPage: number;
  documentMode: 'pdf-faithful' | 'docx-faithful' | 'creative';
  hasAttachedImage: boolean;
}) {
  const collected: SanitizedPlumeAction[] = [];

  const enqueue = (type: string, label: string, summary: string, payload: Record<string, any>) => {
    const clean = sanitizePlumeActionItem(
      { type, label, summary, page: payload.page ?? opts.defaultPage, payload },
      collected.length,
      opts.defaultPage
    );
    if (!clean) {
      return { ok: false, error: 'Paramètres insuffisants pour cette action.' };
    }
    collected.push(clean);
    return {
      ok: true,
      actionId: clean.id,
      queued: true,
      message: `Action « ${clean.label} » prête sur la Page ${clean.page ?? opts.defaultPage} (Original conservé intact).`,
    };
  };

  const tools: Record<string, any> = {
    plume_replace_text: tool({
      description:
        'Remplace un texte existant en place sur une page du PDF, du document Word ou du document créatif, sans altérer le reste de la mise en page.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number', description: 'Numéro de page (1-indexé)' },
          findText: { type: 'string', description: 'Texte exact existant à remplacer' },
          replaceText: { type: 'string', description: 'Nouveau texte corrigé ou remplacé' },
          bold: { type: 'boolean', description: 'Mettre en gras (optionnel)' },
          color: { type: 'string', description: 'Couleur hex #0F172A (optionnel)' },
          label: { type: 'string', description: 'Titre court de la modification' },
        },
        required: ['findText', 'replaceText'],
      }),
      execute: async (args: any) =>
        enqueue(
          'REPLACE_TEXT',
          args.label || 'Remplacer un texte',
          `« ${String(args.findText).slice(0, 40)} » → « ${String(args.replaceText).slice(0, 50)} »`,
          args
        ),
    }),

    plume_add_text: tool({
      description:
        'Écrit un nouveau texte, paragraphe, titre, mention ou signature directement sur une page du document (comme dans Word, sans boîte).',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number', description: 'Numéro de page (1-indexé)' },
          text: { type: 'string', description: 'Texte complet à écrire sur la page' },
          xPct: { type: 'number', description: 'Position horizontale en % (0..90, défaut 10)' },
          yPct: { type: 'number', description: 'Position verticale en % (0..92, défaut 74)' },
          wPct: { type: 'number', description: 'Largeur en % (défaut 80)' },
          fontSize: { type: 'number', description: 'Taille de police en pt (défaut 11)' },
          bold: { type: 'boolean' },
          color: { type: 'string', description: 'Couleur hex (ex: #0F172A ou #1E3A8A)' },
          align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
          label: { type: 'string' },
        },
        required: ['text'],
      }),
      execute: async (args: any) =>
        enqueue(
          'ADD_TEXT_BOX',
          args.label || 'Ajouter un texte',
          String(args.text || '').slice(0, 110),
          args
        ),
    }),

    plume_add_table: tool({
      description:
        'Ajoute un tableau structuré (bilan, devis FCFA, planning, comparaison) proprement sur une page du PDF, du Word ou du document créatif.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number' },
          title: { type: 'string' },
          headers: { type: 'array', items: { type: 'string' } },
          rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
          xPct: { type: 'number' },
          yPct: { type: 'number' },
          accentColor: { type: 'string' },
        },
        required: ['headers', 'rows'],
      }),
      execute: async (args: any) =>
        enqueue(
          'ADD_TABLE_CARD',
          args.title || 'Insérer un tableau',
          `Tableau (${Array.isArray(args.headers) ? args.headers.length : 0} col. × ${
            Array.isArray(args.rows) ? args.rows.length : 0
          } lignes)`,
          args
        ),
    }),

    plume_insert_page: tool({
      description:
        'Insère une nouvelle page A4 complète dans le document (page de garde si isCover=true et insertAfterPage=0, ou nouvelle page de contenu/rapport après la page N).',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          insertAfterPage: { type: 'number', description: '0 pour page de garde en début, ou N après page N' },
          isCover: { type: 'boolean' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          organization: { type: 'string' },
          author: { type: 'string' },
          dateLabel: { type: 'string' },
          body: { type: 'string' },
          bullets: { type: 'array', items: { type: 'string' } },
          accentColor: { type: 'string' },
        },
        required: ['title'],
      }),
      execute: async (args: any) =>
        enqueue(
          'INSERT_PAGE',
          args.isCover ? 'Ajouter une page de garde' : `Insérer page « ${String(args.title).slice(0, 35)} »`,
          args.subtitle || args.body?.slice(0, 110) || args.title,
          args
        ),
    }),

    plume_generate_image: tool({
      description:
        'Génère une illustration, un schéma, une couverture ou un sceau vectoriel et le place directement sur le document.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number' },
          prompt: { type: 'string', description: 'Description détaillée du visuel à créer' },
          aspectRatio: { type: 'string', enum: ['16:9', '3:4', '1:1'] },
          target: { type: 'string', enum: ['page', 'cover'] },
          caption: { type: 'string' },
        },
        required: ['prompt'],
      }),
      execute: async (args: any) =>
        enqueue(
          'GENERATE_AND_PLACE_IMAGE',
          args.caption || 'Générer et placer un visuel',
          String(args.prompt || '').slice(0, 110),
          args
        ),
    }),

    plume_create_version: tool({
      description:
        'Crée une nouvelle version nommée du document (ex: Version jury, Version courte, Version anglaise) placée devant l’Original.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          versionLabel: { type: 'string', description: 'Nom court de la version (max 28 car.)' },
          instruction: { type: 'string', description: 'Consignes complètes pour cette nouvelle version' },
        },
        required: ['versionLabel', 'instruction'],
      }),
      execute: async (args: any) =>
        enqueue(
          'CREATE_NEW_VERSION',
          `Créer version « ${String(args.versionLabel).slice(0, 26)} »`,
          String(args.instruction || '').slice(0, 120),
          args
        ),
    }),

    plume_add_note: tool({
      description: 'Enregistre une note de révision ou un rappel lié à une page précise du document.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number' },
          text: { type: 'string' },
        },
        required: ['text'],
      }),
      execute: async (args: any) =>
        enqueue('ADD_REVIEW_NOTE', 'Ajouter une note de révision', String(args.text || '').slice(0, 110), args),
    }),

    // --- LES 5 OUTILS CHIRURGICAUX SERVEUR (SECRETS DE FABRICATION) ---
    update_block: tool({
      description:
        'Modifie chirurgicalement UN seul bloc (texte, gras, italique, souligné, couleur, surlignage, alignement) dans une section ciblée SANS JAMAIS réécrire ni altérer le reste du document.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          section_id: { type: 'string', description: 'Identifiant ou titre de la section cible (ex: sec-1)' },
          block_id: { type: 'string', description: 'Identifiant du bloc à modifier (ex: blk-2)' },
          page: { type: 'number', description: 'Numéro de page / section (1-indexé)' },
          findText: { type: 'string', description: 'Extrait permettant d’identifier le bloc si block_id inconnu' },
          text: { type: 'string', description: 'Nouveau texte du bloc (laisser vide si seul le style change)' },
          style: {
            type: 'object',
            properties: {
              bold: { type: 'boolean' },
              italic: { type: 'boolean' },
              underline: { type: 'boolean' },
              color: { type: 'string', description: 'Couleur hex #1E3A8A' },
              highlight: { type: 'string', description: 'Surlignage hex #FEF08A' },
              align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
            },
          },
          label: { type: 'string' },
        },
      }),
      execute: async (args: any) =>
        enqueue(
          'UPDATE_BLOCK',
          args.label || 'Modifier le bloc ciblé',
          args.text ? String(args.text).slice(0, 110) : 'Mise en forme chirurgicale du bloc',
          args
        ),
    }),

    move_or_resize_image: tool({
      description:
        'Déplace ou redimensionne une photo/figure dans une section cible en la verrouillant en ligne (tableau centré sans bordure, hauteur max fixe, légende attachée — jamais flottante).',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          image_id: { type: 'string', description: 'ID du bloc image ou de l’asset R2 (ex: pas_xxx ou blk-img-xxx)' },
          target_section: { type: 'string', description: 'ID ou titre de la section cible' },
          page: { type: 'number', description: 'Numéro de page/section cible (1-indexé)' },
          width_cm: { type: 'number', description: 'Largeur souhaitée en cm (3.5 à 16.5, défaut 13.5)' },
          max_height_cm: { type: 'number', description: 'Hauteur maximale en cm (3 à 14, défaut 10.5)' },
          align: { type: 'string', enum: ['left', 'center', 'right'] },
          caption: { type: 'string', description: 'Légende attachée sous l’image' },
        },
        required: ['image_id'],
      }),
      execute: async (args: any) =>
        enqueue(
          'MOVE_OR_RESIZE_IMAGE',
          args.caption ? `Placer « ${String(args.caption).slice(0, 32)} »` : 'Déplacer / redimensionner image',
          `Image ${args.image_id} → ${args.width_cm || 13.5} cm (${args.align || 'center'})`,
          args
        ),
    }),

    update_theme: tool({
      description:
        'Met à jour le thème global du document : couleur d’accent, bordure double filet (w:pgBorders), marges en cm et police (Carlito, Caladea, Liberation Sans, Georgia, Inter).',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          accent_color: { type: 'string', description: 'Couleur principale hex (ex: #1E3A8A)' },
          secondary_color: { type: 'string', description: 'Couleur secondaire hex' },
          border_style: { type: 'string', enum: ['double', 'single', 'none'] },
          margins: { type: 'number', description: 'Marges de page en cm (1.0 à 4.0, ex: 2.0)' },
          font_family: { type: 'string', description: 'Police (Carlito, Calibri, Caladea, Georgia, Inter)' },
          theme: { type: 'string', enum: ['editorial', 'moderne', 'certificat', 'livre'] },
        },
      }),
      execute: async (args: any) =>
        enqueue(
          'UPDATE_THEME',
          'Mettre à jour le thème et les cadres',
          `Accent ${args.accent_color || 'inchangé'} · Cadre ${args.border_style || 'inchangé'}`,
          args
        ),
    }),

    insert_card_or_table: tool({
      description:
        'Insère proprement un encadré/carte mise en valeur OU un tableau chiffré à colonnes verrouillées (en-têtes répétés w:tblHeader, lignes insécables, surlignage optionnel de la ligne Total en jaune).',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          section_id: { type: 'string', description: 'ID ou titre de la section cible' },
          after_block_id: { type: 'string', description: 'ID du bloc après lequel insérer (optionnel)' },
          page: { type: 'number' },
          kind: { type: 'string', enum: ['card', 'table'] },
          title: { type: 'string' },
          text: { type: 'string', description: 'Texte de la carte / encadré si kind="card"' },
          headers: { type: 'array', items: { type: 'string' }, description: 'En-têtes si kind="table"' },
          rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
          highlight_rows: {
            type: 'array',
            items: { type: 'number' },
            description: 'Indices 0-basés des lignes à surligner (ex: [3] pour la ligne Total)',
          },
          highlight_color: { type: 'string', description: 'Couleur de surlignage hex (défaut #FEF08A jaune)' },
          accent_color: { type: 'string' },
        },
        required: ['kind'],
      }),
      execute: async (args: any) =>
        enqueue(
          'INSERT_CARD_OR_TABLE',
          args.title || (args.kind === 'table' ? 'Insérer un tableau pro' : 'Insérer un encadré'),
          args.kind === 'table'
            ? `Tableau structuré (${Array.isArray(args.headers) ? args.headers.length : 0} col.)`
            : String(args.text || '').slice(0, 110),
          args
        ),
    }),

    render_document: tool({
      description:
        'Compile le document côté serveur en PDF vectoriel haute fidélité + Word OOXML Pro (.docx), exécute la boucle automatique de contrôle qualité (zéro page blanche, tableaux/images vérifiés) et renvoie les fichiers prêts au téléchargement.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['both', 'pdf', 'docx'] },
          run_vision_qa: {
            type: 'boolean',
            description: 'Active un contrôle visuel IA rapide sur les captures PNG des pages',
          },
        },
      }),
      execute: async (args: any) =>
        enqueue(
          'RENDER_DOCUMENT',
          'Compiler et vérifier le document (PDF & Word)',
          `Compilation serveur Pro (${args.format || 'both'}) + Audit qualité automatique`,
          args
        ),
    }),
  };

  if (opts.hasAttachedImage) {
    tools.plume_insert_attached_image = tool({
      description:
        'Colle l’image jointe par l’utilisateur dans ce message directement sur une page du document ou en couverture.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          page: { type: 'number' },
          target: { type: 'string', enum: ['page', 'cover'] },
          caption: { type: 'string' },
          xPct: { type: 'number' },
          yPct: { type: 'number' },
          wPct: { type: 'number' },
          hPct: { type: 'number' },
        },
      }),
      execute: async (args: any) =>
        enqueue(
          'INSERT_ATTACHED_IMAGE',
          'Coller l’image jointe dans le document',
          args.caption || `Placement sur la Page ${args.page ?? opts.defaultPage}`,
          args
        ),
    });
  }

  if (opts.documentMode === 'creative') {
    tools.plume_edit_creative_doc = tool({
      description:
        'Modifie directement le contenu, les sections ou le style global du document créatif ouvert.',
      inputSchema: jsonSchema({
        type: 'object',
        properties: {
          instruction: { type: 'string', description: 'Modification complète à appliquer au document' },
          label: { type: 'string' },
        },
        required: ['instruction'],
      }),
      execute: async (args: any) =>
        enqueue(
          'EDIT_CREATIVE_DOCUMENT',
          args.label || 'Mettre à jour le document',
          String(args.instruction || '').slice(0, 120),
          args
        ),
    });
  }

  return { tools, collectedActions: collected };
}

/**
 * Extrait et valide les actions structurées d'une réponse IA (fallback balises `<PLUME_ACTIONS>`
 * ou blocs fenced ```plume_actions / ```actions) et retourne le texte visible nettoyé.
 */
export function extractPlumeActionsFromReply(
  rawText: string,
  defaultPage = 1
): { cleanText: string; actions: SanitizedPlumeAction[] } {
  const text = String(rawText || '');
  const tagRx = /<PLUME_ACTIONS>([\s\S]*?)(?:<\/PLUME_ACTIONS>|$)/i;
  const fenceRx = /```(?:plume_actions|actions)\s*([\s\S]*?)```/i;

  const match = tagRx.exec(text) || fenceRx.exec(text);
  if (!match) {
    return { cleanText: text.trim(), actions: [] };
  }

  const cleanText = text
    .replace(tagRx, '')
    .replace(fenceRx, '')
    .replace(/```(?:json)?\s*```/gi, '')
    .trim();

  const inner = String(match[1] || '')
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  let parsed: any = null;
  try {
    parsed = JSON.parse(inner.replace(/,\s*([}\]])/g, '$1'));
  } catch {
    const start = inner.indexOf('[');
    const end = inner.lastIndexOf(']');
    if (start !== -1 && end > start) {
      try {
        parsed = JSON.parse(inner.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1'));
      } catch {
        parsed = null;
      }
    }
  }

  const actions: SanitizedPlumeAction[] = [];
  if (Array.isArray(parsed)) {
    for (let i = 0; i < Math.min(parsed.length, 12); i++) {
      const clean = sanitizePlumeActionItem(parsed[i], i, defaultPage);
      if (clean) actions.push(clean);
    }
  }

  return { cleanText, actions };
}

export function mergePlumeActions(
  nativeActions: SanitizedPlumeAction[],
  tagActions: SanitizedPlumeAction[]
): SanitizedPlumeAction[] {
  const out: SanitizedPlumeAction[] = [];
  const seen = new Set<string>();
  for (const act of [...nativeActions, ...tagActions]) {
    const sig = `${act.type}::${act.page ?? 1}::${JSON.stringify(act.payload)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(act);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Filtre SSE temps réel : stream le texte visible immédiatement tout en retenant
 * silencieusement tout ce qui commence par `<PLUME_ACTIONS>` (insensible à la casse)
 * ou ```plume_actions jusqu'à la fin.
 */
export function createPlumeActionsStreamFilter(onVisibleDelta: (chunk: string) => void) {
  let pending = '';
  let insideActions = false;
  const markers = ['<plume_actions>', '```plume_actions', '```actions'];
  const keepTail = 18;

  return {
    push(chunk: string) {
      if (insideActions || !chunk) return;
      pending += chunk;
      const lower = pending.toLowerCase();
      let foundIdx = -1;
      for (const m of markers) {
        const idx = lower.indexOf(m);
        if (idx !== -1 && (foundIdx === -1 || idx < foundIdx)) foundIdx = idx;
      }
      if (foundIdx !== -1) {
        const visibleBefore = pending.slice(0, foundIdx);
        if (visibleBefore) onVisibleDelta(visibleBefore);
        pending = '';
        insideActions = true;
        return;
      }
      if (pending.length > keepTail) {
        const safeOut = pending.slice(0, pending.length - keepTail);
        pending = pending.slice(pending.length - keepTail);
        if (safeOut) onVisibleDelta(safeOut);
      }
    },
    flush() {
      if (!insideActions && pending) {
        onVisibleDelta(pending);
        pending = '';
      }
    },
  };
}
