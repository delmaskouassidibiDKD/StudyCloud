/**
 * ============================================================================
 * PLUME STUDIO — MOTEUR DE PATCHS CHIRURGICAUX SUR DOCUMENT (SECRETS N°1 & N°4)
 * ============================================================================
 * Applique des modifications ciblées sur UN bloc, UNE image, le thème ou
 * l'insertion d'une carte/tableau SANS JAMAIS réécrire tout le document ni
 * altérer les autres sections, chiffres ou noms propres.
 */
import type { CompilerCreativeDocument, CompilerDocBlock } from './ooxmlCompiler';

export interface SurgicalPatchOutcome {
  actionType: string;
  ok: boolean;
  message: string;
}

function findSectionIndex(doc: CompilerCreativeDocument, sectionId?: string, page?: number): number {
  const sections = doc.sections || [];
  if (sections.length === 0) return -1;
  if (sectionId) {
    const exact = sections.findIndex((s) => s.id === sectionId);
    if (exact !== -1) return exact;
    const lower = sectionId.trim().toLowerCase();
    const byTitle = sections.findIndex((s) => String(s.title || '').toLowerCase().includes(lower));
    if (byTitle !== -1) return byTitle;
    const numMatch = lower.match(/(?:sec|section|page|p)[-_ ]?(\d+)/);
    if (numMatch) {
      const idx = Math.max(0, Math.min(sections.length - 1, Number(numMatch[1]) - 1));
      return idx;
    }
  }
  if (typeof page === 'number' && Number.isFinite(page) && page >= 1) {
    return Math.max(0, Math.min(sections.length - 1, Math.round(page) - 1));
  }
  return 0;
}

export function applySurgicalDocumentPatches(
  doc: CompilerCreativeDocument,
  actions: Array<{ type: string; page?: number; payload: Record<string, any> }>,
  assetUrlMap?: Map<string, { url: string; label?: string }>
): { document: CompilerCreativeDocument; outcomes: SurgicalPatchOutcome[]; modified: boolean } {
  const next: CompilerCreativeDocument = JSON.parse(JSON.stringify(doc));
  if (!Array.isArray(next.sections)) next.sections = [];
  const outcomes: SurgicalPatchOutcome[] = [];
  let modified = false;

  for (const act of actions) {
    const p = act.payload || {};

    if (act.type === 'UPDATE_BLOCK') {
      const sIdx = findSectionIndex(next, p.sectionId, act.page ?? p.page);
      if (sIdx === -1) {
        outcomes.push({ actionType: act.type, ok: false, message: 'Aucune section disponible.' });
        continue;
      }
      const sec = next.sections[sIdx];
      let bIdx = p.blockId ? sec.blocks.findIndex((b) => b.id === p.blockId) : -1;
      if (bIdx === -1 && typeof p.blockIndex === 'number') {
        bIdx = Math.max(0, Math.min(sec.blocks.length - 1, Math.round(p.blockIndex)));
      }
      if (bIdx === -1 && p.findText) {
        const needle = String(p.findText).toLowerCase();
        bIdx = sec.blocks.findIndex((b) => String(b.text || '').toLowerCase().includes(needle));
      }
      if (bIdx === -1) {
        bIdx = sec.blocks.findIndex((b) => b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote');
      }
      if (bIdx === -1) {
        outcomes.push({ actionType: act.type, ok: false, message: `Bloc introuvable dans « ${sec.title} ».` });
        continue;
      }

      const target = sec.blocks[bIdx];
      const nextStyle = { ...(target.style || {}), ...(p.style && typeof p.style === 'object' ? p.style : {}) };
      const updatedBlock: CompilerDocBlock = {
        ...target,
        text: typeof p.text === 'string' && p.text.trim() ? p.text : target.text,
        runs: typeof p.text === 'string' && p.text.trim() ? undefined : target.runs,
        style: Object.keys(nextStyle).length > 0 ? nextStyle : target.style,
      };
      sec.blocks[bIdx] = updatedBlock;
      modified = true;
      outcomes.push({
        actionType: act.type,
        ok: true,
        message: `Bloc ${updatedBlock.id} mis à jour chirurgicalement dans « ${sec.title} » (reste du document intact).`,
      });
      continue;
    }

    if (act.type === 'MOVE_OR_RESIZE_IMAGE') {
      const imageId = String(p.imageId || '').trim();
      const targetSIdx = findSectionIndex(next, p.targetSectionId || p.sectionId, p.targetPage ?? act.page ?? p.page);
      if (targetSIdx === -1) {
        outcomes.push({ actionType: act.type, ok: false, message: 'Section cible introuvable.' });
        continue;
      }

      // Chercher si l'image existe déjà dans une section du document
      let existingBlock: CompilerDocBlock | null = null;
      for (const sec of next.sections) {
        const idx = sec.blocks.findIndex(
          (b) =>
            b.type === 'image' &&
            ((imageId && (b.id === imageId || b.imageId === imageId || String(b.imageUrl || '').includes(imageId))) ||
              (p.caption && String(b.caption || '').toLowerCase().includes(String(p.caption).toLowerCase())))
        );
        if (idx !== -1) {
          existingBlock = sec.blocks.splice(idx, 1)[0];
          break;
        }
      }

      if (!existingBlock) {
        const assetEntry = imageId ? assetUrlMap?.get(imageId) : undefined;
        const fallbackUrl = p.imageUrl || assetEntry?.url;
        if (!fallbackUrl) {
          outcomes.push({
            actionType: act.type,
            ok: false,
            message: `Image « ${imageId || 'sans identifiant'} » introuvable dans le document ou les médias du projet.`,
          });
          continue;
        }
        existingBlock = {
          id: `blk-img-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'image',
          imageId: imageId || undefined,
          imageUrl: fallbackUrl,
          caption: p.caption || assetEntry?.label || 'Illustration',
        };
      }

      if (typeof p.widthCm === 'number' && Number.isFinite(p.widthCm)) {
        existingBlock.widthCm = Math.max(3.5, Math.min(16.5, Number(p.widthCm)));
      }
      if (typeof p.maxHeightCm === 'number' && Number.isFinite(p.maxHeightCm)) {
        existingBlock.maxHeightCm = Math.max(3.0, Math.min(14.0, Number(p.maxHeightCm)));
      }
      if (['left', 'center', 'right'].includes(String(p.align))) {
        existingBlock.align = p.align;
      } else if (!existingBlock.align) {
        existingBlock.align = 'center';
      }
      if (typeof p.caption === 'string' && p.caption.trim()) {
        existingBlock.caption = p.caption.trim().slice(0, 160);
      }

      next.sections[targetSIdx].blocks.push(existingBlock);
      modified = true;
      outcomes.push({
        actionType: act.type,
        ok: true,
        message: `Image verrouillée en ligne (${existingBlock.widthCm || 13.5} cm, ${existingBlock.align}) dans « ${next.sections[targetSIdx].title} ».`,
      });
      continue;
    }

    if (act.type === 'UPDATE_THEME') {
      if (typeof p.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.accentColor)) {
        next.accentColor = p.accentColor;
      }
      if (typeof p.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.secondaryColor)) {
        next.secondaryColor = p.secondaryColor;
      }
      if (typeof p.showBorder === 'boolean') {
        next.showBorder = p.showBorder;
      }
      if (['double', 'single', 'none'].includes(String(p.borderStyle))) {
        next.borderStyle = p.borderStyle;
        next.showBorder = p.borderStyle !== 'none';
      }
      if (typeof p.marginsCm === 'number' && Number.isFinite(p.marginsCm)) {
        next.marginsCm = Math.max(1.0, Math.min(4.0, p.marginsCm));
      } else if (p.marginsCm && typeof p.marginsCm === 'object') {
        next.marginsCm = p.marginsCm;
      }
      if (typeof p.fontFamily === 'string' && p.fontFamily.trim()) {
        next.fontFamily = p.fontFamily.trim().slice(0, 40);
      }
      if (['editorial', 'moderne', 'certificat', 'livre'].includes(String(p.theme))) {
        next.theme = p.theme;
      }
      modified = true;
      outcomes.push({
        actionType: act.type,
        ok: true,
        message: `Thème du document mis à jour (couleur ${next.accentColor || '#1E3A8A'}, bordure ${
          next.borderStyle || (next.showBorder ? 'double' : 'aucune')
        }).`,
      });
      continue;
    }

    if (act.type === 'INSERT_CARD_OR_TABLE') {
      const sIdx = findSectionIndex(next, p.sectionId, act.page ?? p.page);
      if (sIdx === -1) {
        outcomes.push({ actionType: act.type, ok: false, message: 'Section cible introuvable.' });
        continue;
      }
      const sec = next.sections[sIdx];
      let newBlock: CompilerDocBlock;
      if (p.kind === 'table' || (Array.isArray(p.headers) && p.headers.length > 0)) {
        const headers = (Array.isArray(p.headers) ? p.headers : []).map((h: any) => String(h || '').trim()).filter(Boolean);
        if (headers.length === 0) {
          outcomes.push({ actionType: act.type, ok: false, message: 'Tableau sans colonnes.' });
          continue;
        }
        const rows = Array.isArray(p.rows)
          ? p.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => String(c ?? '')) : []))
          : [];
        newBlock = {
          id: `blk-tbl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'table',
          table: {
            title: p.title ? String(p.title).trim().slice(0, 140) : undefined,
            headers,
            rows,
            highlightRows: Array.isArray(p.highlightRows)
              ? p.highlightRows.map((n: any) => Number(n)).filter((n: number) => Number.isInteger(n) && n >= 0)
              : undefined,
            highlightColor: typeof p.highlightColor === 'string' ? p.highlightColor : undefined,
          },
        };
      } else {
        newBlock = {
          id: `blk-card-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'quote',
          title: p.title ? String(p.title).trim().slice(0, 140) : undefined,
          text: String(p.text || '').trim(),
          accentColor: typeof p.accentColor === 'string' ? p.accentColor : undefined,
        };
      }

      const afterIdx = p.afterBlockId ? sec.blocks.findIndex((b) => b.id === p.afterBlockId) : -1;
      if (afterIdx !== -1) {
        sec.blocks.splice(afterIdx + 1, 0, newBlock);
      } else {
        sec.blocks.push(newBlock);
      }
      modified = true;
      outcomes.push({
        actionType: act.type,
        ok: true,
        message:
          newBlock.type === 'table'
            ? `Tableau structuré (${newBlock.table!.headers.length} col.) inséré dans « ${sec.title} ».`
            : `Encadré « ${newBlock.title || 'Remarque'} » inséré dans « ${sec.title} ».`,
      });
    }
  }

  return { document: next, outcomes, modified };
}
