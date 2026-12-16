import { resolveFreshSandboxImageUrl } from '../services/liveVoiceEngine';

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

function renderStructuredValueToHtml(val: any, depth = 0): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    return `<p>${escapeHtml(trimmed).replace(/\n/g, '<br/>')}</p>`;
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return `<p>${escapeHtml(String(val))}</p>`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '';
    const items = val
      .map((entry, idx) => {
        if (typeof entry === 'string' || typeof entry === 'number') {
          return `<li>${escapeHtml(String(entry))}</li>`;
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
          if (entry.summary) bodyParts.push(`<p>${escapeHtml(String(entry.summary))}</p>`);
          if (entry.description) bodyParts.push(`<p>${escapeHtml(String(entry.description)).replace(/\n/g, '<br/>')}</p>`);
          if (entry.content && typeof entry.content === 'string') bodyParts.push(`<p>${escapeHtml(entry.content).replace(/\n/g, '<br/>')}</p>`);
          if (entry.back || entry.definition) bodyParts.push(`<p><strong>Réponse :</strong> ${escapeHtml(String(entry.back || entry.definition))}</p>`);
          if (Array.isArray(entry.options) && entry.options.length > 0) {
            bodyParts.push(
              `<ul>${entry.options.map((opt: any) => `<li>${escapeHtml(typeof opt === 'string' ? opt : opt?.text || opt?.label || JSON.stringify(opt))}</li>`).join('')}</ul>`
            );
          }
          if (entry.correctAnswer !== undefined || entry.answer !== undefined) {
            bodyParts.push(
              `<p class="answer"><strong>Bonne réponse :</strong> ${escapeHtml(String(entry.correctAnswer ?? entry.answer))}</p>`
            );
          }
          if (entry.explanation || entry.correction) {
            bodyParts.push(
              `<p class="note"><strong>Explication :</strong> ${escapeHtml(String(entry.explanation || entry.correction))}</p>`
            );
          }
          if (Array.isArray(entry.points) && entry.points.length > 0) {
            bodyParts.push(`<ul>${entry.points.map((p: any) => `<li>${escapeHtml(String(p))}</li>`).join('')}</ul>`);
          }
          if (entry.formula) bodyParts.push(`<pre class="formula">${escapeHtml(String(entry.formula))}</pre>`);
          if (entry.example) bodyParts.push(`<p class="note"><em>Exemple :</em> ${escapeHtml(String(entry.example))}</p>`);
          if (Array.isArray(entry.children) && entry.children.length > 0 && depth < 3) {
            bodyParts.push(renderStructuredValueToHtml(entry.children, depth + 1));
          }
          return `<div class="card"><h3>${escapeHtml(String(title))}</h3>${bodyParts.join('')}</div>`;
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
    ]);
    const blocks: string[] = [];
    for (const [k, v] of Object.entries(val)) {
      if (skipKeys.has(k) || v === null || v === undefined || v === '') continue;
      if (k === 'title' || k === 'mainTitle' || k === 'subtitle') continue;
      const rendered = renderStructuredValueToHtml(v, depth + 1);
      if (rendered) {
        const prettyKey = k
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
 * - Résumé / QCM / Flashcards / Carte mentale / Exercices / Devoir / Code -> fiche autonome prête à ouvrir & imprimer (.html / .txt)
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

  // 4. Toutes les créations pédagogiques structurées -> Fiche HTML autonome élégante & imprimable PDF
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
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #18181b; background: #f8fafc; margin: 0; padding: 28px 16px; line-height: 1.6; }
    .page { max-width: 860px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e4e7; border-radius: 16px; padding: 32px; box-shadow: 0 8px 30px rgba(0,0,0,0.06); }
    header { border-bottom: 2px solid #f97316; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { margin: 0 0 6px; font-size: 24px; color: #09090b; }
    .meta { font-size: 13px; color: #71717a; }
    h2 { font-size: 17px; color: #ea580c; margin: 24px 0 10px; border-left: 4px solid #f97316; padding-left: 10px; }
    h3 { font-size: 15px; color: #18181b; margin: 0 0 8px; }
    .cards { display: grid; gap: 12px; }
    .card { background: #fafafa; border: 1px solid #e4e4e7; border-radius: 12px; padding: 14px 16px; }
    ul { margin: 8px 0; padding-left: 20px; }
    li { margin: 4px 0; }
    .answer { color: #047857; background: #ecfdf5; padding: 6px 10px; border-radius: 8px; }
    .note { color: #3f3f46; font-size: 14px; }
    pre.formula { background: #f4f4f5; padding: 10px 12px; border-radius: 8px; overflow-x: auto; font-family: monospace; }
    @media print { body { background: #fff; padding: 0; } .page { border: none; box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="page">
    <header>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">${subtitle ? `${escapeHtml(subtitle)} · ` : ''}Exporté le ${escapeHtml(dateStr)}</div>
    </header>
    ${bodyHtml || '<p>Contenu de la création.</p>'}
  </div>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${slug}.html`);
  return true;
}
