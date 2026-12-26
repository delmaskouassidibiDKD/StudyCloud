import katex from 'katex';
import { resolveFreshSandboxImageUrl } from '../services/liveVoiceEngine';
import { sanitizeLatexInput, repairCommonLatexTypos, latexToReadableUnicode } from './latexRepair';

function safeFileSlug(raw?: string | null, fallback = 'creation-studycloud'): string {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLatexExprToHtml(expr: string, displayMode: boolean): string {
  const clean = repairCommonLatexTypos(String(expr || '').replace(/(?<!\\)\$/g, '').trim(), true)
    .replace(/\\frac\b/g, '\\dfrac');
  if (!clean) return '';
  try {
    const html = katex.renderToString(clean, {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'htmlAndMathml',
    });
    if (!html.includes('katex-error') && !html.includes('#cc0000')) {
      return html;
    }
  } catch {}
  return `<span class="math-fallback">${escapeHtml(latexToReadableUnicode(clean))}</span>`;
}

/**
 * Convertit un texte pédagogique contenant du LaTeX ($...$, $$...$$ ou commandes orphelines)
 * en HTML riche avec rendu KaTeX + MathML natif (fonctionne même 100 % hors-ligne !).
 */
export function renderMathTextToHtml(raw: string): string {
  if (!raw) return '';
  const sanitized = sanitizeLatexInput(String(raw), false);
  const parts = sanitized.split(/(\$\$[\s\S]+?\$\$|\$[^\$\n\r]+?\$)/g);
  return parts
    .map((part) => {
      if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
        return `<div class="math-block">${renderLatexExprToHtml(part.slice(2, -2), true)}</div>`;
      }
      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        return `<span class="math-inline">${renderLatexExprToHtml(part.slice(1, -1), false)}</span>`;
      }
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br/>');
    })
    .join('');
}

function renderStandaloneFormulaToHtml(rawFormula: string): string {
  const trimmed = String(rawFormula || '').trim();
  if (!trimmed) return '';
  // Si la formule contient déjà des délimiteurs ou de la prose, déléguer à renderMathTextToHtml
  if (trimmed.includes('$')) {
    return `<div class="formula">${renderMathTextToHtml(trimmed)}</div>`;
  }
  // Séparer une éventuelle note explicative en français entre parenthèses à la fin
  const trailingNoteMatch = trimmed.match(/^(.*?)(\s*\([a-zA-ZÀ-ÿ]{3,}(?:\s+[a-zA-ZÀ-ÿ'’]{2,})+\)\s*)$/);
  if (trailingNoteMatch && trailingNoteMatch[1].trim().length >= 3) {
    return `<div class="formula">${renderLatexExprToHtml(trailingNoteMatch[1], true)}<div class="formula-note">${escapeHtml(trailingNoteMatch[2].trim())}</div></div>`;
  }
  return `<div class="formula">${renderLatexExprToHtml(trimmed, true)}</div>`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

const PRETTY_SECTION_LABELS: Record<string, string> = {
  columns: 'Axes & Concepts Clés',
  piliers: 'Piliers du Cours',
  branches: 'Branches Thématiques',
  questions: 'Questions',
  exercises: 'Exercices',
  exercices: 'Exercices',
  cards: 'Cartes Mémoires',
  flashcards: 'Cartes Mémoires',
  affirmations: 'Affirmations Vrai ou Faux',
  sections: 'Sections',
  context: 'Énoncé & Mise en situation',
  donnees: 'Données Numériques',
  correction: 'Corrigé & Méthodologie',
  summary: 'Synthèse',
  conclusion: 'Conclusion',
};

function renderStructuredValueToHtml(val: any, depth = 0): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    return `<p>${renderMathTextToHtml(trimmed)}</p>`;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return `<p>${escapeHtml(String(val))}</p>`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '';
    const items = val
      .map((entry, idx) => {
        if (typeof entry === 'string' || typeof entry === 'number') {
          return `<li>${renderMathTextToHtml(String(entry))}</li>`;
        }
        if (entry && typeof entry === 'object') {
          const title =
            entry.title ||
            entry.heading ||
            entry.question ||
            entry.front ||
            entry.term ||
            entry.label ||
            entry.statement ||
            entry.name ||
            `Élément ${idx + 1}`;
          const bodyParts: string[] = [];
          const descStr = String(entry.description || entry.desc || entry.content || '').trim();
          if (entry.summary) bodyParts.push(`<p>${renderMathTextToHtml(String(entry.summary))}</p>`);
          if (descStr) bodyParts.push(`<p>${renderMathTextToHtml(descStr)}</p>`);
          if (entry.back || entry.definition) {
            bodyParts.push(`<p><strong>Réponse :</strong> ${renderMathTextToHtml(String(entry.back || entry.definition))}</p>`);
          }
          if (Array.isArray(entry.options) && entry.options.length > 0) {
            bodyParts.push(
              `<ul>${entry.options.map((opt: any) => `<li>${renderMathTextToHtml(typeof opt === 'string' ? opt : opt?.text || opt?.label || JSON.stringify(opt))}</li>`).join('')}</ul>`
            );
          }
          if (entry.correctAnswer !== undefined || entry.answer !== undefined) {
            bodyParts.push(
              `<p class="answer"><strong>Bonne réponse :</strong> ${renderMathTextToHtml(String(entry.correctAnswer ?? entry.answer))}</p>`
            );
          }
          if (entry.sampleAnswer) {
            bodyParts.push(
              `<p class="answer"><strong>Corrigé officiel :</strong><br/>${renderMathTextToHtml(String(entry.sampleAnswer))}</p>`
            );
          }
          if (entry.explanation || entry.correction) {
            bodyParts.push(
              `<p class="note"><strong>Explication :</strong> ${renderMathTextToHtml(String(entry.explanation || entry.correction))}</p>`
            );
          }
          if (Array.isArray(entry.points) && entry.points.length > 0) {
            bodyParts.push(`<ul>${entry.points.map((p: any) => `<li>${renderMathTextToHtml(String(p))}</li>`).join('')}</ul>`);
          }
          const rawFormula = String(entry.formula || entry.formule || '').trim();
          if (rawFormula) {
            const normDesc = descStr.replace(/\s+/g, '');
            const normForm = rawFormula.replace(/[\s$]+/g, '');
            if (!normForm || !normDesc.includes(normForm.slice(0, 18))) {
              bodyParts.push(renderStandaloneFormulaToHtml(rawFormula));
            }
          }
          if (entry.example) bodyParts.push(`<p class="note"><em>Exemple :</em> ${renderMathTextToHtml(String(entry.example))}</p>`);
          if (Array.isArray(entry.children) && entry.children.length > 0 && depth < 3) {
            bodyParts.push(renderStructuredValueToHtml(entry.children, depth + 1));
          }
          return `<div class="card"><h3>${renderMathTextToHtml(String(title))}</h3>${bodyParts.join('')}</div>`;
        }
        return '';
      })
      .join('');
    return typeof val[0] === 'object' ? `<div class="cards">${items}</div>` : `<ul>${items}</ul>`;
  }
  if (typeof val === 'object') {
    const skipKeys = new Set([
      'id',
      'userId',
      'conversationId',
      'fileId',
      'status',
      'tokens',
      'credits',
      'stage',
      'progressPercent',
      'progressText',
      'persistedToCloud',
      'modelUsed',
      'posterOnly',
      'kind',
      'type',
      'toolType',
      'rootColor',
      'root_title',
      'rootTitle',
    ]);
    const blocks: string[] = [];
    for (const [k, v] of Object.entries(val)) {
      if (skipKeys.has(k) || v === null || v === undefined || v === '') continue;
      if (k === 'title' || k === 'mainTitle' || k === 'subtitle') continue;
      const rendered = renderStructuredValueToHtml(v, depth + 1);
      if (rendered) {
        const prettyKey =
          PRETTY_SECTION_LABELS[k] ||
          k
            .replace(/([A-Z])/g, ' $1')
            .replace(/[_-]+/g, ' ')
            .replace(/^\w/, (c) => c.toUpperCase());
        blocks.push(`<section><h2>${escapeHtml(prettyKey)}</h2>${rendered}</section>`);
      }
    }
    return blocks.join('');
  }
  return '';
}

/**
 * Télécharge n'importe quelle création StudyCloud :
 * - Image / Infographie HD / Photo retouchée -> fichier .png haute définition
 * - Audio / Vidéo / PDF externe -> fichier média d'origine
 * - Résumé / QCM / Flashcards / Carte mentale / Conceptuelle / Exercices / Devoir -> fiche HTML avec KaTeX + MathML natif
 */
export async function downloadStudyCreation(item: any): Promise<boolean> {
  if (!item) return false;
  const rawType = String(item.toolType || item.type || '').toLowerCase().trim();
  const title = String(item.title || item.name || 'Création StudyCloud').trim();
  const slug = safeFileSlug(title);

  let data = item.data || item.content || item;
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object') data = parsed;
    } catch {
      // texte brut
    }
  }
  const inner = data?.content && typeof data.content === 'object' ? data.content : data;

  // 1. Cas Image / Infographie HD / Retouche photo -> PNG HD
  const rawImgUrl = inner?.imageUrl || inner?.heroImageUrl || (['image-generation', 'infographie-image', 'image-enhance'].includes(rawType) ? inner?.url : '');
  if (rawImgUrl && typeof rawImgUrl === 'string') {
    const freshUrl = resolveFreshSandboxImageUrl(rawImgUrl);
    try {
      const resp = await fetch(freshUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const ext = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png';
      triggerBlobDownload(blob, `${slug}.${ext}`);
      return true;
    } catch {
      const a = document.createElement('a');
      a.href = freshUrl;
      a.download = `${slug}.png`;
      a.click();
      return true;
    }
  }

  // 2. Cas fichier média direct (PDF externe, audio, vidéo)
  const directMediaUrl = inner?.pdfUrl || inner?.audioUrl || inner?.videoUrl || inner?.url || '';
  if (typeof directMediaUrl === 'string' && /^(https?:|blob:|data:)/i.test(directMediaUrl)) {
    try {
      const resp = await fetch(directMediaUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        const ext = directMediaUrl.match(/\.([a-z0-9]{2,5})(?:\?|$)/i)?.[1] || 'bin';
        triggerBlobDownload(blob, `${slug}.${ext}`);
        return true;
      }
    } catch {}
  }

  // 3. Cas texte / code brut
  if (typeof data === 'string' || typeof inner?.code === 'string') {
    const textContent = typeof inner?.code === 'string' ? inner.code : String(data);
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${slug}.txt`);
    return true;
  }

  // 4. Toutes les créations pédagogiques structurées -> Fiche HTML autonome KaTeX + MathML prête à imprimer PDF
  const subtitle = String(inner?.subtitle || item.sourceFileName || '').trim();
  const bodyHtml = renderStructuredValueToHtml(inner);
  const dateStr = new Date(item.createdAt || item.created_at || Date.now()).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const htmlDoc = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/katex.min.css" crossorigin="anonymous" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #18181b; background: #f8fafc; margin: 0; padding: 28px 16px; line-height: 1.7; }
    .page { max-width: 900px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e4e7; border-radius: 12px; padding: 34px; box-shadow: 0 8px 30px rgba(0,0,0,0.06); }
    header { border-bottom: 2px solid #ea580c; padding-bottom: 16px; margin-bottom: 26px; }
    h1 { margin: 0 0 6px; font-size: 24px; color: #09090b; }
    .meta { font-size: 13px; color: #71717a; }
    h2 { font-size: 17px; color: #ea580c; margin: 26px 0 12px; border-left: 4px solid #f97316; padding-left: 10px; }
    h3 { font-size: 15px; color: #18181b; margin: 0 0 8px; }
    .cards { display: grid; gap: 14px; }
    .card { background: #fafafa; border: 1px solid #e4e4e7; border-radius: 10px; padding: 16px 18px; page-break-inside: avoid; }
    ul { margin: 8px 0; padding-left: 20px; }
    li { margin: 5px 0; }
    .answer { color: #047857; background: #ecfdf5; border-left: 3px solid #10b981; padding: 8px 12px; border-radius: 6px; }
    .note { color: #3f3f46; font-size: 14px; }
    .formula { background: #f4f4f5; border: 1px solid #e4e4e7; padding: 12px 16px; border-radius: 8px; overflow-x: auto; text-align: center; margin: 10px 0; }
    .formula-note { font-size: 12.5px; color: #52525b; margin-top: 6px; font-style: italic; }
    .math-block { margin: 10px 0; text-align: center; overflow-x: auto; }
    .math-inline { display: inline-block; vertical-align: middle; margin: 0 2px; }
    .math-fallback { font-family: "Cambria Math", "Times New Roman", serif; font-weight: 600; }
    /* Fallback hors-ligne si le CDN KaTeX n'est pas joignable : masque les spans HTML KaTeX non stylés et affiche le MathML natif */
    .katex-mathml { font-family: "Cambria Math", "STIX Two Math", serif; font-size: 1.08em; }
    @media print { body { background: #fff; padding: 0; } .page { border: none; box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="page">
    <header>
      <h1>${renderMathTextToHtml(title)}</h1>
      <div class="meta">${subtitle ? `${escapeHtml(subtitle)} · ` : ''}Exporté par StudyCloud le ${escapeHtml(dateStr)}</div>
    </header>
    ${bodyHtml || '<p>Contenu de la création.</p>'}
  </div>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${slug}.html`);
  return true;
}
