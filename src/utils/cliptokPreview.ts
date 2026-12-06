/**
 * Génère de légers aperçus visuels (première page PDF/Word/texte ou première image vidéo)
 * pour les bulles ClipTok Business (style Image 1).
 */

export async function generateVideoPosterDataUrl(file: File): Promise<{ posterDataUrl: string; durationSec: number }> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;
      let resolved = false;

      const finish = (posterDataUrl: string, durationSec: number) => {
        if (resolved) return;
        resolved = true;
        URL.revokeObjectURL(url);
        resolve({ posterDataUrl, durationSec });
      };

      const timeout = window.setTimeout(() => finish('', Number.isFinite(video.duration) ? video.duration : 0), 4500);

      video.onloadeddata = () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        try {
          video.currentTime = Math.min(0.6, dur > 0 ? dur * 0.15 : 0);
        } catch {
          window.clearTimeout(timeout);
          finish('', dur);
        }
      };

      video.onseeked = () => {
        window.clearTimeout(timeout);
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        try {
          const w = video.videoWidth || 480;
          const h = video.videoHeight || 270;
          const scale = Math.min(1, 420 / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(120, Math.round(w * scale));
          canvas.height = Math.max(90, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            finish(canvas.toDataURL('image/jpeg', 0.72), dur);
            return;
          }
        } catch {}
        finish('', dur);
      };

      video.onerror = () => {
        window.clearTimeout(timeout);
        finish('', 0);
      };

      video.src = url;
    } catch {
      resolve({ posterDataUrl: '', durationSec: 0 });
    }
  });
}

function drawDocumentPageThumbnail(title: string, lines: string[], accentColor: string): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 440;
    canvas.height = 175;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Fond feuille blanche réaliste
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Barre d'accent en haut
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, canvas.width, 6);

    // Titre de document
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
    ctx.fillText(title.slice(0, 44), 18, 30);

    // Lignes extraites ou simulées propres
    ctx.fillStyle = '#475569';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    if (lines.length > 0) {
      lines.slice(0, 7).forEach((ln, idx) => {
        ctx.fillText(ln.slice(0, 62), 18, 52 + idx * 16);
      });
    } else {
      ctx.fillStyle = '#E2E8F0';
      [0.88, 0.94, 0.72, 0.9, 0.81, 0.65].forEach((ratio, idx) => {
        ctx.fillRect(18, 48 + idx * 18, Math.round((canvas.width - 36) * ratio), 7);
      });
    }

    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

/**
 * Génère un aperçu rapide de la 1ère page (PDF via pdfjs si disponible, Word/TXT/CSV sur canvas) + nombre de pages estimé.
 */
export async function generateDocumentPreviewDataUrl(
  file: File
): Promise<{ previewDataUrl: string; pageCount: number }> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  // 1. PDF : tenter un vrai rendu 1ère page via pdfjs-dist (déjà présent dans le bundle StudyCloud)
  if (ext === 'pdf') {
    try {
      const pdfjsLib: any = await import('pdfjs-dist');
      const arr = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: arr, disableWorker: true }).promise;
      const pageCount = Number(doc.numPages || 1);
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: 0.75 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(440, Math.max(220, Math.round(viewport.width)));
      canvas.height = Math.min(200, Math.max(120, Math.round((viewport.height / viewport.width) * canvas.width)));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const scaledViewport = page.getViewport({ scale: canvas.width / viewport.width * 0.75 });
        await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;
        return { previewDataUrl: canvas.toDataURL('image/jpeg', 0.72), pageCount };
      }
      return { previewDataUrl: '', pageCount };
    } catch {
      return { previewDataUrl: drawDocumentPageThumbnail(file.name, [], '#EF4444'), pageCount: 1 };
    }
  }

  // 2. Fichiers texte / CSV / Markdown : lire les premières lignes réelles
  if (['txt', 'csv', 'md', 'rtf'].includes(ext)) {
    try {
      const txt = await file.slice(0, 4096).text();
      const lines = txt
        .replace(/\r/g, '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const pages = Math.max(1, Math.ceil(file.size / 3200));
      return { previewDataUrl: drawDocumentPageThumbnail(file.name, lines, '#64748B'), pageCount: pages };
    } catch {
      return { previewDataUrl: '', pageCount: 1 };
    }
  }

  // 3. Word (.docx / .doc) : extraire un extrait texte si .docx (XML zip) via mammoth si installé, sinon belle vignette page Word
  if (ext === 'docx' || ext === 'doc') {
    try {
      if (ext === 'docx') {
        const mammoth: any = await import('mammoth');
        const arr = await file.arrayBuffer();
        const res = await mammoth.extractRawText({ arrayBuffer: arr });
        const raw = String(res?.value || '').trim();
        const lines = raw
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        const estPages = Math.max(1, Math.ceil(raw.length / 2600));
        return { previewDataUrl: drawDocumentPageThumbnail(file.name, lines, '#2563EB'), pageCount: estPages };
      }
    } catch {}
    return { previewDataUrl: drawDocumentPageThumbnail(file.name, [], '#2563EB'), pageCount: 1 };
  }

  // 4. PowerPoint / Excel : pas de bandeau blanc inutile si format tableur (exactement comme Image 1 où .xls est compact et .docx a l'aperçu !)
  return { previewDataUrl: '', pageCount: 0 };
}
