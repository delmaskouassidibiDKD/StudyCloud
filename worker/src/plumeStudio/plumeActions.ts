/**
 * ============================================================================
 * PLUME STUDIO — "BRAS IA" (ACTIONS STRUCTURÉES EXÉCUTABLES STYLE MAINTPRO)
 * ============================================================================
 * Donne à l'assistant Plume Studio de véritables bras pour agir sur :
 *  - Les vrais PDF importés (sans jamais les décomposer !)
 *  - Les vrais fichiers Word (.docx) importés (sans casser leur mise en page !)
 *  - Les documents créatifs (rapports, mémoires, CV, e-books, certificats, devis)
 * Compatible 100 % avec TOUS les modèles du Tableau de bord Admin.
 */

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
const ACTIONS_CLOSE_TAG = '</PLUME_ACTIONS>';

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
      ? 'VRAI PDF IMPORTÉ (mode fidèle : la mise en page originale est préservée à 100 %, les modifications s’appliquent sur la Version modifiée par-dessus les vraies pages sans jamais détruire ni décomposer le fichier).'
      : params.documentMode === 'docx-faithful'
        ? 'VRAI DOCUMENT WORD (.docx) IMPORTÉ (mode fidèle : les styles, logos et tableaux d’origine sont préservés, les modifications s’appliquent dans la Version modifiée tout en gardant l’Original intact à droite).'
        : 'DOCUMENT CRÉATIF PLUME STUDIO (rapport, mémoire, e-book, CV, certificat, roman ou devis éditable par sections et exportable PDF/Word).';

  return [
    'Tu es l’assistant éditorial intelligent de Plume Studio (StudyCloud), doté de véritables BRAS (actions exécutables directement sur le document de l’utilisateur, exactement comme dans MaintPro).',
    'Réponds toujours en français clair, naturel, structuré et direct. Ne mentionne jamais de noms de modèles internes ni de plateforme externe.',
    'Quand tu cites une page précise, écris explicitement "Page X" (ex. "Page 2") pour qu’elle soit cliquable.',
    '',
    '=== RÈGLE D’OR SUR TES BRAS (ACTIONS EXÉCUTABLES) ===',
    '- Si l’utilisateur pose une simple QUESTION, demande une explication, un avis ou une relecture sans demander d’appliquer une modification : réponds normalement SANS ajouter de bloc <PLUME_ACTIONS>.',
    '- Si l’utilisateur demande de MODIFIER, CORRIGER, ÉCRIRE, REMPLACER, DESSINER, SURLIGNER, ENCADRER, COLLER UNE IMAGE, GÉNÉRER UN VISUEL/SCHÉMA, AJOUTER UN TABLEAU, AJOUTER UNE PAGE/COUVERTURE ou CRÉER UNE NOUVELLE VERSION : explique brièvement en français ce que tu proposes de faire, PUIS ajoute tout à la fin de ta réponse un UNIQUE bloc strict :',
    '<PLUME_ACTIONS>',
    '[{"type":"...","label":"Titre court","summary":"Explication claire de l’action","page":1,"payload":{...}}]',
    '</PLUME_ACTIONS>',
    '- Ne mets JAMAIS de markdown ```json autour du JSON à l’intérieur de <PLUME_ACTIONS>...</PLUME_ACTIONS>.',
    '- Respecte l’intégrité du document : sur un PDF ou Word importé, ne propose JAMAIS de décomposer ou réécrire tout le fichier ; utilise des actions chirurgicales précises (REPLACE_TEXT, ADD_TEXT_BOX, DRAW_SHAPE, ADD_TABLE_CARD, GENERATE_AND_PLACE_IMAGE, INSERT_ATTACHED_IMAGE, INSERT_PAGE).',
    params.isViewingOriginal
      ? '- Note : l’utilisateur regarde actuellement l’onglet Original (verrouillé). Tes actions basculeront automatiquement sur sa « Version modifiée » (à gauche) pour laisser l’Original intact.'
      : '',
    params.hasAttachedImage
      ? '- L’utilisateur a JOINT UNE IMAGE dans ce message ! S’il demande de la coller/insérer/placer dans le document ou en couverture, utilise INSERT_ATTACHED_IMAGE.'
      : '',
    '',
    '=== CATALOGUE DE TES 10 BRAS DISPONIBLES ===',
    '1. REPLACE_TEXT : Remplace un texte exact existant en place sans casser le design.',
    '   payload: { "page": 1, "findText": "texte exact actuel", "replaceText": "nouveau texte", "bold": false, "color": "#0F172A", "bgColor": "#FFFFFF" }',
    '2. ADD_TEXT_BOX : Écrit un nouveau texte (titre, paragraphe, mention, signature, encadré) sur la page (coordonnées en % de 0 à 100).',
    '   payload: { "page": 1, "xPct": 10, "yPct": 78, "wPct": 80, "hPct": 10, "text": "Contenu à écrire", "fontSize": 11, "bold": false, "color": "#0F172A", "bgColor": "#FFFFFF", "borderColor": "#1E3A8A", "align": "left" }',
    '3. DRAW_SHAPE : Dessine un encadré, bandeau, surlignage, ligne ou flèche sur la page.',
    '   payload: { "page": 1, "shape": "rect"|"highlight"|"line"|"arrow", "xPct": 8, "yPct": 20, "wPct": 84, "hPct": 8, "color": "#1E3A8A", "bgColor": "#EFF6FF", "borderColor": "#1E3A8A", "text": "Texte optionnel dans le cadre", "opacity": 0.9 }',
    '4. GENERATE_AND_PLACE_IMAGE : Génère un beau visuel/schéma/couverture/sceau SVG et le colle directement sur la page (ou en couverture).',
    '   payload: { "page": 1, "prompt": "description précise du visuel", "aspectRatio": "16:9"|"3:4"|"1:1", "target": "page"|"cover", "xPct": 15, "yPct": 40, "wPct": 70, "hPct": 32, "caption": "Légende" }',
    '5. INSERT_ATTACHED_IMAGE : Colle l’image jointe par l’utilisateur directement sur la page ou en couverture.',
    '   payload: { "page": 1, "target": "page"|"cover", "xPct": 18, "yPct": 35, "wPct": 64, "hPct": 35, "caption": "Image insérée" }',
    '6. ADD_TABLE_CARD : Ajoute un tableau propre (devis FCFA, bilan, planning, synthèse) sur la page.',
    '   payload: { "page": 1, "xPct": 8, "yPct": 45, "wPct": 84, "headers": ["Col 1", "Col 2"], "rows": [["Val 1", "Val 2"]], "accentColor": "#1E3A8A", "title": "Titre tableau" }',
    '7. INSERT_PAGE : Insère une nouvelle page pro (page de garde si isCover=true et insertAfterPage=0, ou page de rapport/bilan après la page N).',
    '   payload: { "insertAfterPage": 0, "isCover": true, "title": "Titre", "subtitle": "Sous-titre", "organization": "Organisation", "author": "Auteur", "dateLabel": "2026", "body": "Texte", "bullets": ["Point 1"], "accentColor": "#1E3A8A" }',
    '8. CREATE_NEW_VERSION : Crée une nouvelle version nommée (qui s’affichera devant l’Original à gauche).',
    '   payload: { "versionLabel": "Version corrigée", "instruction": "Consigne précise pour cette version" }',
    '9. EDIT_CREATIVE_DOCUMENT : (Pour document créatif) Applique une modification complète de sections/style/contenu.',
    '   payload: { "instruction": "Description exacte des modifications à appliquer au document créatif" }',
    '10. ADD_REVIEW_NOTE : Enregistre une note de révision sur une page précise.',
    '   payload: { "page": 1, "text": "Remarque à retenir" }',
    '',
    '--- CONTEXTE DU DOCUMENT ACTUELLEMENT OUVERT ---',
    `Mode du document : ${modeDesc}`,
    `Titre du document : ${params.documentTitle}`,
    `Page / Section actuellement affichée : Page ${params.currentPage} sur ${params.totalPages}`,
    params.documentOutline ? `\nPlan / Sommaire :\n${params.documentOutline}` : '',
    params.pageText
      ? `\nContenu textuel de la Page ${params.currentPage} :\n${params.pageText}`
      : `\n(Aucun texte brut extrait pour la Page ${params.currentPage}.)`,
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

function sanitizeActionItem(raw: any, idx: number, defaultPage: number): SanitizedPlumeAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim().toUpperCase();
  if (!ALLOWED_PLUME_ACTION_TYPES.has(type)) return null;

  const rawPayload =
    raw.payload && typeof raw.payload === 'object' ? { ...raw, ...raw.payload } : raw;
  const page = Math.max(1, Math.min(2000, Math.round(Number(raw.page ?? rawPayload.page ?? defaultPage) || defaultPage)));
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
    if (rawPayload.color) payload.color = safeHex(rawPayload.color, '#0F172A');
    if (rawPayload.bgColor) payload.bgColor = safeHex(rawPayload.bgColor, '#FFFFFF');
    if (rawPayload.bold !== undefined) payload.bold = Boolean(rawPayload.bold);
    if (rawPayload.fontSize !== undefined) payload.fontSize = clampNum(rawPayload.fontSize, 7, 36, 10.5);
  } else if (type === 'ADD_TEXT_BOX') {
    const text = String(rawPayload.text || '').trim().slice(0, 4000);
    if (!text) return null;
    payload.page = page;
    payload.xPct = clampNum(rawPayload.xPct, 1, 90, 10);
    payload.yPct = clampNum(rawPayload.yPct, 1, 92, 75);
    payload.wPct = clampNum(rawPayload.wPct, 8, 96, 80);
    payload.hPct = clampNum(rawPayload.hPct, 3, 60, 10);
    payload.text = text;
    payload.fontSize = clampNum(rawPayload.fontSize, 7, 36, 11);
    payload.bold = Boolean(rawPayload.bold);
    payload.italic = Boolean(rawPayload.italic);
    payload.color = safeHex(rawPayload.color, '#0F172A');
    payload.bgColor = safeHex(rawPayload.bgColor, '#FFFFFF');
    if (rawPayload.borderColor) payload.borderColor = safeHex(rawPayload.borderColor);
    payload.align = ['left', 'center', 'right'].includes(String(rawPayload.align)) ? rawPayload.align : 'left';
  } else if (type === 'DRAW_SHAPE') {
    const shape = ['rect', 'highlight', 'line', 'arrow'].includes(String(rawPayload.shape))
      ? String(rawPayload.shape)
      : 'rect';
    payload.page = page;
    payload.shape = shape;
    payload.xPct = clampNum(rawPayload.xPct, 0, 95, 8);
    payload.yPct = clampNum(rawPayload.yPct, 0, 95, 20);
    payload.wPct = clampNum(rawPayload.wPct, -95, 96, 84);
    payload.hPct = clampNum(rawPayload.hPct, -95, 90, 8);
    payload.color = safeHex(rawPayload.color, '#1E3A8A');
    payload.bgColor = safeHex(rawPayload.bgColor, shape === 'highlight' ? '#FEF08A' : '#EFF6FF');
    payload.borderColor = safeHex(rawPayload.borderColor, '#1E3A8A');
    if (rawPayload.text) payload.text = String(rawPayload.text).trim().slice(0, 1000);
    payload.opacity = clampNum(rawPayload.opacity, 0.1, 1, shape === 'highlight' ? 0.45 : 0.94);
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
      ? rawPayload.headers.map((h: any) => String(h || '').trim().slice(0, 60)).filter(Boolean).slice(0, 8)
      : [];
    const rows = Array.isArray(rawPayload.rows)
      ? rawPayload.rows
          .filter((r: any) => Array.isArray(r))
          .slice(0, 20)
          .map((r: any[]) => r.slice(0, Math.max(1, headers.length)).map((c: any) => String(c ?? '').trim().slice(0, 120)))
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
    payload.insertAfterPage = Math.max(0, Math.min(2000, Math.round(Number(rawPayload.insertAfterPage ?? page) || 0)));
    payload.isCover = Boolean(rawPayload.isCover);
    payload.title = String(rawPayload.title || 'Nouvelle page').trim().slice(0, 160);
    if (rawPayload.subtitle) payload.subtitle = String(rawPayload.subtitle).trim().slice(0, 260);
    if (rawPayload.organization) payload.organization = String(rawPayload.organization).trim().slice(0, 120);
    if (rawPayload.author) payload.author = String(rawPayload.author).trim().slice(0, 120);
    if (rawPayload.dateLabel) payload.dateLabel = String(rawPayload.dateLabel).trim().slice(0, 60);
    if (rawPayload.body) payload.body = String(rawPayload.body).trim().slice(0, 4500);
    if (Array.isArray(rawPayload.bullets)) {
      payload.bullets = rawPayload.bullets.map((b: any) => String(b || '').trim().slice(0, 240)).filter(Boolean).slice(0, 16);
    }
    if (rawPayload.table && Array.isArray(rawPayload.table.headers)) {
      payload.table = {
        headers: rawPayload.table.headers.map((h: any) => String(h || '').slice(0, 60)).slice(0, 8),
        rows: Array.isArray(rawPayload.table.rows)
          ? rawPayload.table.rows.slice(0, 15).map((r: any) => (Array.isArray(r) ? r.map((c: any) => String(c ?? '').slice(0, 100)) : []))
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
 * Extrait et valide les actions <PLUME_ACTIONS>...</PLUME_ACTIONS> de la réponse IA
 * et renvoie le texte visible parfaitement nettoyé (zéro JSON brut affiché à l'utilisateur).
 */
export function extractPlumeActionsFromReply(
  rawText: string,
  defaultPage = 1
): { cleanText: string; actions: SanitizedPlumeAction[] } {
  const src = String(rawText || '');
  const openIdx = src.indexOf(ACTIONS_OPEN_TAG);
  if (openIdx === -1) {
    return { cleanText: src.trim(), actions: [] };
  }

  const closeIdx = src.indexOf(ACTIONS_CLOSE_TAG, openIdx + ACTIONS_OPEN_TAG.length);
  const jsonPart =
    closeIdx !== -1
      ? src.slice(openIdx + ACTIONS_OPEN_TAG.length, closeIdx)
      : src.slice(openIdx + ACTIONS_OPEN_TAG.length);

  const before = src.slice(0, openIdx).trim();
  const after = closeIdx !== -1 ? src.slice(closeIdx + ACTIONS_CLOSE_TAG.length).trim() : '';
  const cleanText = [before, after].filter(Boolean).join('\n\n').trim();

  let parsed: any = null;
  try {
    const cleaned = jsonPart
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .replace(/,\s*([}\]])/g, '$1')
      .trim();
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr !== -1 && endArr > startArr) {
      parsed = JSON.parse(cleaned.slice(startArr, endArr + 1));
    }
  } catch {
    parsed = null;
  }

  const actions: SanitizedPlumeAction[] = [];
  if (Array.isArray(parsed)) {
    for (let i = 0; i < Math.min(parsed.length, 12); i++) {
      const clean = sanitizeActionItem(parsed[i], i, defaultPage);
      if (clean) actions.push(clean);
    }
  }

  return { cleanText, actions };
}

/**
 * Filtre SSE temps réel : stream le texte visible immédiatement tout en retenant
 * silencieusement tout ce qui commence par `<PLUME_ACTIONS>` jusqu'à la fin.
 */
export function createPlumeActionsStreamFilter(onVisibleDelta: (chunk: string) => void) {
  let pending = '';
  let insideActions = false;
  const tagLen = ACTIONS_OPEN_TAG.length;

  return {
    push(chunk: string) {
      if (insideActions || !chunk) return;
      pending += chunk;
      const openIdx = pending.indexOf(ACTIONS_OPEN_TAG);
      if (openIdx !== -1) {
        const visibleBefore = pending.slice(0, openIdx);
        if (visibleBefore) onVisibleDelta(visibleBefore);
        pending = '';
        insideActions = true;
        return;
      }
      // Keep tail of length (tagLen - 1) in case `<PLUME_ACTIONS>` is split across chunks
      if (pending.length > tagLen) {
        const safeOut = pending.slice(0, pending.length - tagLen);
        pending = pending.slice(pending.length - tagLen);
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
