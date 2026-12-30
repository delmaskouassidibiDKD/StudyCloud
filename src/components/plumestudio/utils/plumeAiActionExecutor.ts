import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  CreativeDocument,
  FaithfulVersionPayload,
  PdfInsertedPage,
  PdfOverlayItem,
  PlumeAiProposedAction,
  ProjectVersion,
  StudioAsset,
  WordPatchOp,
} from '../types/studio';
import { findTextBoxOnPdfPage } from './pdfOverlayEngine';
import { plumeStudioApi } from '../../../services/plumeStudioApi';

export interface PlumeActionExecOutcome {
  actionId: string;
  ok: boolean;
  message: string;
}

export interface ExecutePlumeActionsContext {
  projectId: string;
  documentTitle: string;
  documentMode: 'pdf-faithful' | 'docx-faithful' | 'creative';
  currentPage: number;
  pdfDoc: PDFDocumentProxy | null;
  creativeDocument?: CreativeDocument;
  projectAssets?: StudioAsset[];
  faithfulData: FaithfulVersionPayload;
  modelId?: string;
  powerLevel?: string;
  attachedImage?: { mimeType: string; data: string; previewUrl: string; label: string } | null;
  ensureEditableVersion: () => FaithfulVersionPayload;
  onUpdateFaithfulData: (next: FaithfulVersionPayload) => void;
  onApplyCreativeDocument?: (next: CreativeDocument) => void;
  onCreateVersionReady?: (version: ProjectVersion) => void;
  onSaveGeneratedAsset?: (asset: StudioAsset) => void;
  onUploadAttachedImage?: (att: { mimeType: string; data: string; label: string }) => Promise<string | null>;
  onAddNote?: (page: number, text: string) => void;
  onJumpToPage?: (page: number) => void;
  onCreditsUpdated?: (remaining: number | null) => void;
  onServerRenderCompleted?: (result: import('../types/studio').PlumeServerRenderResult) => void;
}

function genOverlayId(prefix: string): string {
  return `ov_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Exécute de façon déterministe et sécurisée une liste d'actions ("bras")
 * proposées par l'assistant IA Plume Studio sur le vrai PDF, le vrai Word ou
 * le document créatif — en préservant TOUJOURS la version Originale intacte.
 */
export async function executePlumeAiActions(
  actions: PlumeAiProposedAction[],
  ctx: ExecutePlumeActionsContext
): Promise<PlumeActionExecOutcome[]> {
  const results: PlumeActionExecOutcome[] = [];
  let workingFaithful: FaithfulVersionPayload = ctx.ensureEditableVersion();
  let faithfulDirty = false;
  let workingCreative: CreativeDocument | undefined = ctx.creativeDocument
    ? structuredClone(ctx.creativeDocument)
    : undefined;
  let creativeDirty = false;
  let jumpTargetPage: number | null = null;

  const commitFaithful = (next: FaithfulVersionPayload) => {
    workingFaithful = next;
    faithfulDirty = true;
  };

  for (const act of actions) {
    const p = act.payload || {};
    const targetPage = Math.max(1, Math.round(Number(p.page ?? act.page ?? ctx.currentPage) || 1));

    try {
      if (act.type === 'REPLACE_TEXT') {
        const findText = String(p.findText || '').trim();
        const replaceText = String(p.replaceText ?? '');
        if (!findText) {
          results.push({ actionId: act.id, ok: false, message: 'Texte source manquant.' });
          continue;
        }

        if (ctx.documentMode === 'pdf-faithful') {
          const located = ctx.pdfDoc
            ? await findTextBoxOnPdfPage(ctx.pdfDoc, targetPage, findText)
            : null;
          const overlay: PdfOverlayItem = {
            id: genOverlayId('rep'),
            page: targetPage,
            kind: 'replace_text',
            xPct: located ? located.xPct : 10,
            yPct: located ? located.yPct : 18,
            wPct: located ? Math.max(located.wPct, Math.min(84, replaceText.length * 1.15)) : 76,
            hPct: located ? Math.max(located.hPct, 2.8) : 5,
            findText,
            text: replaceText,
            fontSize: p.fontSize || located?.fontSizePt || 10.5,
            bold: Boolean(p.bold),
            color: p.color || '#0F172A',
            bgColor: p.bgColor || '#FFFFFF',
            createdBy: 'ai',
          };
          commitFaithful({
            ...workingFaithful,
            overlays: [...(workingFaithful.overlays || []), overlay],
          });
          jumpTargetPage = targetPage;
          results.push({
            actionId: act.id,
            ok: true,
            message: located
              ? `Texte remplacé en place sur la Page ${targetPage}.`
              : `Correction posée sur la Page ${targetPage} (déplaçable à la souris).`,
          });
        } else if (ctx.documentMode === 'docx-faithful') {
          const op: WordPatchOp = {
            id: `wp_rep_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            kind: 'replace_text',
            findText,
            replaceText,
            createdBy: 'ai',
            createdAt: new Date().toISOString(),
          };
          commitFaithful({
            ...workingFaithful,
            wordPatches: [...(workingFaithful.wordPatches || []), op],
          });
          results.push({ actionId: act.id, ok: true, message: 'Texte remplacé dans le document Word.' });
        } else if (workingCreative) {
          let replacedCount = 0;
          const rx = new RegExp(findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
          workingCreative = {
            ...workingCreative,
            title: workingCreative.title.replace(rx, () => {
              replacedCount++;
              return replaceText;
            }),
            subtitle: workingCreative.subtitle.replace(rx, () => {
              replacedCount++;
              return replaceText;
            }),
            sections: workingCreative.sections.map((sec) => ({
              ...sec,
              title: sec.title.replace(rx, () => {
                replacedCount++;
                return replaceText;
              }),
              blocks: sec.blocks.map((blk) => ({
                ...blk,
                text: blk.text
                  ? blk.text.replace(rx, () => {
                      replacedCount++;
                      return replaceText;
                    })
                  : blk.text,
                runs: undefined,
                items: blk.items?.map((it) =>
                  it.replace(rx, () => {
                    replacedCount++;
                    return replaceText;
                  })
                ),
              })),
            })),
          };
          creativeDirty = true;
          results.push({
            actionId: act.id,
            ok: true,
            message:
              replacedCount > 0
                ? `${replacedCount} occurrence(s) remplacée(s).`
                : 'Modification préparée dans le document.',
          });
        }
        continue;
      }

      if (act.type === 'ADD_TEXT_BOX') {
        const text = String(p.text || '').trim();
        if (!text) {
          results.push({ actionId: act.id, ok: false, message: 'Texte vide.' });
          continue;
        }
        if (ctx.documentMode === 'pdf-faithful') {
          const ov: PdfOverlayItem = {
            id: genOverlayId('txt'),
            page: targetPage,
            kind: 'text_box',
            xPct: Number(p.xPct ?? 10),
            yPct: Number(p.yPct ?? 74),
            wPct: Number(p.wPct ?? 80),
            hPct: Number(p.hPct ?? 8),
            text,
            fontFamily: p.fontFamily || 'Calibri',
            fontSize: Number(p.fontSize ?? 11),
            bold: Boolean(p.bold),
            italic: Boolean(p.italic),
            underline: Boolean(p.underline),
            color: p.color || '#0F172A',
            bgColor: p.bgColor && p.bgColor !== '#FFFFFF' ? p.bgColor : 'transparent',
            align: p.align || 'left',
            createdBy: 'ai',
          };
          commitFaithful({
            ...workingFaithful,
            overlays: [...(workingFaithful.overlays || []), ov],
          });
          jumpTargetPage = targetPage;
          results.push({ actionId: act.id, ok: true, message: `Texte écrit sur la Page ${targetPage}.` });
        } else if (ctx.documentMode === 'docx-faithful') {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                kind: 'append_paragraph',
                text,
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
          results.push({ actionId: act.id, ok: true, message: 'Paragraphe ajouté au document Word.' });
        } else if (workingCreative) {
          const secIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
          workingCreative.sections[secIdx].blocks.push({
            id: `blk-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            type: 'paragraph',
            text,
          });
          creativeDirty = true;
          results.push({ actionId: act.id, ok: true, message: `Texte inséré dans la section ${secIdx + 1}.` });
        }
        continue;
      }

      if (act.type === 'DRAW_SHAPE') {
        if (ctx.documentMode === 'pdf-faithful') {
          const shapeKind = (['rect', 'highlight', 'line', 'arrow'].includes(String(p.shape))
            ? p.shape
            : 'rect') as PdfOverlayItem['kind'];
          const ov: PdfOverlayItem = {
            id: genOverlayId('shp'),
            page: targetPage,
            kind: shapeKind,
            xPct: Number(p.xPct ?? 8),
            yPct: Number(p.yPct ?? 20),
            wPct: Number(p.wPct ?? 84),
            hPct: Number(p.hPct ?? 9),
            color: p.color || '#1E3A8A',
            bgColor: p.bgColor || (shapeKind === 'highlight' ? '#FEF08A' : '#EFF6FF'),
            borderColor: p.borderColor || '#1E3A8A',
            borderWidth: 1.5,
            text: p.text ? String(p.text) : undefined,
            opacity: p.opacity !== undefined ? Number(p.opacity) : shapeKind === 'highlight' ? 0.45 : 0.94,
            createdBy: 'ai',
          };
          commitFaithful({
            ...workingFaithful,
            overlays: [...(workingFaithful.overlays || []), ov],
          });
          jumpTargetPage = targetPage;
          results.push({ actionId: act.id, ok: true, message: `Forme dessinée sur la Page ${targetPage}.` });
        } else if (ctx.documentMode === 'docx-faithful' && p.text) {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_box_${Date.now()}`,
                kind: 'append_paragraph',
                text: String(p.text),
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
          results.push({ actionId: act.id, ok: true, message: 'Encadré texte ajouté au document Word.' });
        } else if (workingCreative && p.text) {
          const secIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
          workingCreative.sections[secIdx].blocks.push({
            id: `blk-q-${Date.now()}`,
            type: 'quote',
            text: String(p.text),
          });
          creativeDirty = true;
          results.push({ actionId: act.id, ok: true, message: 'Encadré ajouté dans le document.' });
        }
        continue;
      }

      if (act.type === 'GENERATE_AND_PLACE_IMAGE') {
        const prompt = String(p.prompt || '').trim();
        const aspectRatio = (['3:4', '16:9', '1:1'].includes(String(p.aspectRatio))
          ? p.aspectRatio
          : '16:9') as '3:4' | '16:9' | '1:1';
        const vis = await plumeStudioApi.generateVisual({
          prompt,
          aspectRatio,
          documentTitle: ctx.documentTitle,
          projectId: ctx.projectId,
          modelId: ctx.modelId,
          powerLevel: ctx.powerLevel,
        });
        if (vis.creditsRemaining !== undefined) ctx.onCreditsUpdated?.(vis.creditsRemaining);
        const imgUrl = vis.dataUrl || vis.inlineDataUrl || '';
        const asset: StudioAsset = {
          id: vis.id || `vis_${Date.now()}`,
          label: vis.label || p.caption || prompt.slice(0, 50),
          prompt,
          dataUrl: imgUrl,
          aspectRatio,
          createdAt: new Date().toISOString(),
        };
        ctx.onSaveGeneratedAsset?.(asset);

        if (ctx.documentMode === 'pdf-faithful') {
          commitFaithful({
            ...workingFaithful,
            overlays: [
              ...(workingFaithful.overlays || []),
              {
                id: genOverlayId('img'),
                page: targetPage,
                kind: 'image',
                xPct: Number(p.xPct ?? 15),
                yPct: Number(p.yPct ?? 40),
                wPct: Number(p.wPct ?? 70),
                hPct: Number(p.hPct ?? 32),
                imageUrl: imgUrl,
                caption: asset.label,
                createdBy: 'ai',
              },
            ],
          });
          jumpTargetPage = targetPage;
        } else if (ctx.documentMode === 'docx-faithful') {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_vis_${Date.now()}`,
                kind: 'insert_image',
                imageUrl: imgUrl,
                caption: asset.label,
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
        } else if (workingCreative) {
          if (p.target === 'cover') {
            workingCreative.coverImageUrl = imgUrl;
            workingCreative.showCover = workingCreative.category !== 'certificat';
          } else {
            const secIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
            workingCreative.sections[secIdx].blocks.push({
              id: `blk-img-${Date.now()}`,
              type: 'image',
              imageUrl: imgUrl,
              caption: asset.label,
            });
          }
          creativeDirty = true;
        }
        results.push({ actionId: act.id, ok: true, message: `Visuel généré et collé (Page ${targetPage}).` });
        continue;
      }

      if (act.type === 'INSERT_ATTACHED_IMAGE') {
        if (!ctx.attachedImage) {
          results.push({ actionId: act.id, ok: false, message: 'Aucune image jointe trouvée dans ce message.' });
          continue;
        }
        let imgUrl = ctx.attachedImage.previewUrl;
        if (ctx.onUploadAttachedImage) {
          const cloudUrl = await ctx.onUploadAttachedImage(ctx.attachedImage);
          if (cloudUrl) imgUrl = cloudUrl;
        }
        if (ctx.documentMode === 'pdf-faithful') {
          commitFaithful({
            ...workingFaithful,
            overlays: [
              ...(workingFaithful.overlays || []),
              {
                id: genOverlayId('att'),
                page: targetPage,
                kind: 'image',
                xPct: Number(p.xPct ?? 18),
                yPct: Number(p.yPct ?? 35),
                wPct: Number(p.wPct ?? 64),
                hPct: Number(p.hPct ?? 34),
                imageUrl: imgUrl,
                caption: p.caption || ctx.attachedImage.label,
                createdBy: 'ai',
              },
            ],
          });
          jumpTargetPage = targetPage;
        } else if (ctx.documentMode === 'docx-faithful') {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_att_${Date.now()}`,
                kind: 'insert_image',
                imageUrl: imgUrl,
                caption: p.caption || ctx.attachedImage.label,
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
        } else if (workingCreative) {
          if (p.target === 'cover') {
            workingCreative.coverImageUrl = imgUrl;
            workingCreative.showCover = workingCreative.category !== 'certificat';
          } else {
            const secIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
            workingCreative.sections[secIdx].blocks.push({
              id: `blk-att-${Date.now()}`,
              type: 'image',
              imageUrl: imgUrl,
              caption: p.caption || ctx.attachedImage.label,
            });
          }
          creativeDirty = true;
        }
        results.push({ actionId: act.id, ok: true, message: `Image collée sur la Page ${targetPage}.` });
        continue;
      }

      if (act.type === 'ADD_TABLE_CARD') {
        const headers = Array.isArray(p.headers) ? p.headers : [];
        const rows = Array.isArray(p.rows) ? p.rows : [];
        if (headers.length === 0) {
          results.push({ actionId: act.id, ok: false, message: 'Tableau sans colonnes.' });
          continue;
        }
        const tableData = { headers, rows };
        if (ctx.documentMode === 'pdf-faithful') {
          commitFaithful({
            ...workingFaithful,
            overlays: [
              ...(workingFaithful.overlays || []),
              {
                id: genOverlayId('tbl'),
                page: targetPage,
                kind: 'table',
                xPct: Number(p.xPct ?? 8),
                yPct: Number(p.yPct ?? 45),
                wPct: Number(p.wPct ?? 84),
                hPct: Math.min(48, 8 + rows.length * 4),
                borderColor: p.accentColor || '#1E3A8A',
                table: tableData,
                createdBy: 'ai',
              },
            ],
          });
          jumpTargetPage = targetPage;
          results.push({ actionId: act.id, ok: true, message: `Tableau dessiné sur la Page ${targetPage}.` });
        } else if (ctx.documentMode === 'docx-faithful') {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              ...(p.title
                ? [
                    {
                      id: `wp_tbl_h_${Date.now()}`,
                      kind: 'append_paragraph' as const,
                      heading: String(p.title),
                      createdBy: 'ai' as const,
                      createdAt: new Date().toISOString(),
                    },
                  ]
                : []),
              {
                id: `wp_tbl_${Date.now()}`,
                kind: 'append_table',
                table: tableData,
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
          results.push({ actionId: act.id, ok: true, message: 'Tableau ajouté au document Word.' });
        } else if (workingCreative) {
          const secIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
          workingCreative.sections[secIdx].blocks.push({
            id: `blk-tbl-${Date.now()}`,
            type: 'table',
            table: tableData,
          });
          creativeDirty = true;
          results.push({ actionId: act.id, ok: true, message: 'Tableau ajouté dans le document.' });
        }
        continue;
      }

      if (act.type === 'INSERT_PAGE') {
        if (ctx.documentMode === 'pdf-faithful') {
          const newPage: PdfInsertedPage = {
            id: `ins_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            insertAfterPage: Math.max(0, Number(p.insertAfterPage ?? targetPage)),
            isCover: Boolean(p.isCover),
            title: String(p.title || 'Nouvelle page'),
            subtitle: p.subtitle ? String(p.subtitle) : undefined,
            organization: p.organization ? String(p.organization) : undefined,
            author: p.author ? String(p.author) : undefined,
            dateLabel: p.dateLabel ? String(p.dateLabel) : undefined,
            body: p.body ? String(p.body) : undefined,
            bullets: Array.isArray(p.bullets) ? p.bullets : undefined,
            table: p.table,
            accentColor: p.accentColor || '#1E3A8A',
          };
          commitFaithful({
            ...workingFaithful,
            insertedPages: [...(workingFaithful.insertedPages || []), newPage],
          });
          results.push({
            actionId: act.id,
            ok: true,
            message: newPage.isCover
              ? 'Page de garde ajoutée (incluse dans le PDF exporté).'
              : `Nouvelle page « ${newPage.title} » ajoutée après la page ${newPage.insertAfterPage}.`,
          });
        } else if (ctx.documentMode === 'docx-faithful') {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_pg_${Date.now()}`,
                kind: 'append_paragraph',
                heading: String(p.title || 'Nouvelle section'),
                text: [p.subtitle, p.body, ...(Array.isArray(p.bullets) ? p.bullets.map((b: string) => `• ${b}`) : [])]
                  .filter(Boolean)
                  .join('\n'),
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
              ...(p.table
                ? [
                    {
                      id: `wp_pg_tbl_${Date.now()}`,
                      kind: 'append_table' as const,
                      table: p.table,
                      createdBy: 'ai' as const,
                      createdAt: new Date().toISOString(),
                    },
                  ]
                : []),
            ],
          });
          results.push({ actionId: act.id, ok: true, message: `Section « ${p.title || 'Nouvelle page'} » ajoutée au Word.` });
        } else if (workingCreative) {
          workingCreative.sections.push({
            id: `sec-ai-${Date.now()}`,
            title: String(p.title || 'Nouvelle section'),
            subtitle: p.subtitle ? String(p.subtitle) : undefined,
            blocks: [
              ...(p.body ? [{ id: `blk-p-${Date.now()}`, type: 'paragraph' as const, text: String(p.body) }] : []),
              ...(Array.isArray(p.bullets) && p.bullets.length > 0
                ? [{ id: `blk-b-${Date.now()}`, type: 'bullets' as const, items: p.bullets }]
                : []),
              ...(p.table ? [{ id: `blk-t-${Date.now()}`, type: 'table' as const, table: p.table }] : []),
            ],
          });
          creativeDirty = true;
          results.push({ actionId: act.id, ok: true, message: `Page « ${p.title} » insérée.` });
        }
        continue;
      }

      if (act.type === 'CREATE_NEW_VERSION') {
        const label = String(p.versionLabel || 'Version modifiée').trim().slice(0, 32);
        if (ctx.documentMode === 'pdf-faithful' || ctx.documentMode === 'docx-faithful') {
          const cloned: ProjectVersion = {
            id: `ver_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            label,
            description: String(p.instruction || act.summary),
            createdAt: new Date().toISOString(),
            kind: ctx.documentMode === 'pdf-faithful' ? 'pdf-overlay' : 'docx-faithful',
            faithfulData: structuredClone(workingFaithful),
          };
          ctx.onCreateVersionReady?.(cloned);
          results.push({ actionId: act.id, ok: true, message: `Nouvelle version fidèle « ${label} » créée devant l’Original.` });
        } else {
          const res = await plumeStudioApi.createVersion({
            instruction: String(p.instruction || act.summary),
            versionLabel: label,
            document: workingCreative,
            sourceTitle: ctx.documentTitle,
            modelId: ctx.modelId,
            powerLevel: ctx.powerLevel,
          });
          if (res.creditsRemaining !== undefined) ctx.onCreditsUpdated?.(res.creditsRemaining);
          ctx.onCreateVersionReady?.({
            id: `ver_${Date.now()}`,
            label: res.versionLabel || label,
            description: String(p.instruction || act.summary),
            createdAt: new Date().toISOString(),
            kind: 'creative',
            document: res.document,
          });
          results.push({ actionId: act.id, ok: true, message: `Version « ${res.versionLabel || label} » créée.` });
        }
        continue;
      }

      if (act.type === 'EDIT_CREATIVE_DOCUMENT' && workingCreative) {
        const res = await plumeStudioApi.editDoc({
          instruction: String(p.instruction || act.summary),
          document: workingCreative,
          modelId: ctx.modelId,
          powerLevel: ctx.powerLevel,
        });
        if (res.creditsRemaining !== undefined) ctx.onCreditsUpdated?.(res.creditsRemaining);
        workingCreative = res.document;
        creativeDirty = true;
        results.push({ actionId: act.id, ok: true, message: res.summaryNote || 'Document mis à jour.' });
        continue;
      }

      if (act.type === 'ADD_REVIEW_NOTE') {
        ctx.onAddNote?.(targetPage, String(p.text || act.summary));
        results.push({ actionId: act.id, ok: true, message: `Note enregistrée sur la Page ${targetPage}.` });
        continue;
      }

      // --- LES 5 OUTILS CHIRURGICAUX (SECRETS N°1 À N°5) ---
      if (act.type === 'UPDATE_BLOCK') {
        if (workingCreative) {
          const resolveSecIdx = () => {
            if (p.sectionId) {
              const exact = workingCreative!.sections.findIndex((s) => s.id === p.sectionId);
              if (exact !== -1) return exact;
              const lower = String(p.sectionId).toLowerCase();
              const byTitle = workingCreative!.sections.findIndex((s) => s.title.toLowerCase().includes(lower));
              if (byTitle !== -1) return byTitle;
            }
            return Math.max(0, Math.min(workingCreative!.sections.length - 1, targetPage - 1));
          };
          const sIdx = resolveSecIdx();
          const sec = workingCreative.sections[sIdx];
          if (!sec) {
            results.push({ actionId: act.id, ok: false, message: 'Section introuvable.' });
            continue;
          }
          let bIdx = p.blockId ? sec.blocks.findIndex((b) => b.id === p.blockId) : -1;
          if (bIdx === -1 && p.findText) {
            const needle = String(p.findText).toLowerCase();
            bIdx = sec.blocks.findIndex((b) => String(b.text || '').toLowerCase().includes(needle));
          }
          if (bIdx === -1) {
            bIdx = sec.blocks.findIndex((b) => b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote');
          }
          if (bIdx === -1) {
            results.push({ actionId: act.id, ok: false, message: `Aucun bloc modifiable trouvé dans « ${sec.title} ».` });
            continue;
          }
          const prevBlk = sec.blocks[bIdx];
          sec.blocks[bIdx] = {
            ...prevBlk,
            text: typeof p.text === 'string' && p.text.trim() ? p.text : prevBlk.text,
            runs: typeof p.text === 'string' && p.text.trim() ? undefined : prevBlk.runs,
            style: p.style ? { ...(prevBlk.style || {}), ...p.style } : prevBlk.style,
          };
          creativeDirty = true;
          jumpTargetPage = sIdx + 1;
          results.push({
            actionId: act.id,
            ok: true,
            message: `Bloc mis à jour chirurgicalement dans « ${sec.title} » (reste du document intact).`,
          });
          continue;
        } else if (ctx.documentMode === 'pdf-faithful' && p.findText && p.text) {
          const located = ctx.pdfDoc ? await findTextBoxOnPdfPage(ctx.pdfDoc, targetPage, String(p.findText)) : null;
          commitFaithful({
            ...workingFaithful,
            overlays: [
              ...(workingFaithful.overlays || []),
              {
                id: genOverlayId('rep'),
                page: targetPage,
                kind: 'replace_text',
                xPct: located ? located.xPct : 10,
                yPct: located ? located.yPct : 22,
                wPct: located ? Math.max(located.wPct, 40) : 78,
                hPct: located ? Math.max(located.hPct, 2.8) : 5,
                findText: String(p.findText),
                text: String(p.text),
                bold: Boolean(p.style?.bold),
                italic: Boolean(p.style?.italic),
                underline: Boolean(p.style?.underline),
                color: p.style?.color || '#0F172A',
                bgColor: p.style?.highlight || '#FFFFFF',
                createdBy: 'ai',
              },
            ],
          });
          jumpTargetPage = targetPage;
          results.push({ actionId: act.id, ok: true, message: `Bloc corrigé sur la Page ${targetPage}.` });
          continue;
        } else if (ctx.documentMode === 'docx-faithful' && p.findText && p.text) {
          commitFaithful({
            ...workingFaithful,
            wordPatches: [
              ...(workingFaithful.wordPatches || []),
              {
                id: `wp_blk_${Date.now()}`,
                kind: 'replace_text',
                findText: String(p.findText),
                replaceText: String(p.text),
                createdBy: 'ai',
                createdAt: new Date().toISOString(),
              },
            ],
          });
          results.push({ actionId: act.id, ok: true, message: 'Bloc mis à jour dans le document Word.' });
          continue;
        }
      }

      if (act.type === 'MOVE_OR_RESIZE_IMAGE' && workingCreative) {
        const imageId = String(p.imageId || '').trim();
        let targetSIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
        if (p.targetSectionId) {
          const exact = workingCreative.sections.findIndex((s) => s.id === p.targetSectionId);
          if (exact !== -1) targetSIdx = exact;
          else {
            const byTitle = workingCreative.sections.findIndex((s) =>
              s.title.toLowerCase().includes(String(p.targetSectionId).toLowerCase())
            );
            if (byTitle !== -1) targetSIdx = byTitle;
          }
        }
        let existingBlock: CreativeDocument['sections'][number]['blocks'][number] | null = null;
        for (const sec of workingCreative.sections) {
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
          const matchedAsset = (ctx.projectAssets || []).find(
            (a) => a.id === imageId || a.label.toLowerCase().includes(imageId.toLowerCase())
          );
          if (!matchedAsset) {
            results.push({ actionId: act.id, ok: false, message: `Image « ${imageId} » introuvable dans ce projet.` });
            continue;
          }
          existingBlock = {
            id: `blk-img-${Date.now()}`,
            type: 'image',
            imageId: matchedAsset.id,
            imageUrl: matchedAsset.dataUrl,
            caption: p.caption || matchedAsset.label,
          };
        }
        if (typeof p.widthCm === 'number') existingBlock.widthCm = p.widthCm;
        if (typeof p.maxHeightCm === 'number') existingBlock.maxHeightCm = p.maxHeightCm;
        if (['left', 'center', 'right'].includes(String(p.align))) existingBlock.align = p.align;
        if (p.caption) existingBlock.caption = String(p.caption);
        workingCreative.sections[targetSIdx].blocks.push(existingBlock);
        creativeDirty = true;
        jumpTargetPage = targetSIdx + 1;
        results.push({
          actionId: act.id,
          ok: true,
          message: `Image ancrée en ligne (${existingBlock.widthCm || 13.5} cm) dans « ${workingCreative.sections[targetSIdx].title} ».`,
        });
        continue;
      }

      if (act.type === 'UPDATE_THEME' && workingCreative) {
        if (p.accentColor) workingCreative.accentColor = String(p.accentColor);
        if (p.secondaryColor) workingCreative.secondaryColor = String(p.secondaryColor);
        if (p.borderStyle) {
          workingCreative.borderStyle = p.borderStyle;
          workingCreative.showBorder = p.borderStyle !== 'none';
        } else if (typeof p.showBorder === 'boolean') {
          workingCreative.showBorder = p.showBorder;
        }
        if (p.marginsCm !== undefined) workingCreative.marginsCm = p.marginsCm;
        if (p.fontFamily) workingCreative.fontFamily = String(p.fontFamily);
        if (p.theme) workingCreative.theme = p.theme;
        creativeDirty = true;
        results.push({
          actionId: act.id,
          ok: true,
          message: `Thème mis à jour (accent ${workingCreative.accentColor}, bordure ${
            workingCreative.borderStyle || (workingCreative.showBorder ? 'double' : 'aucune')
          }).`,
        });
        continue;
      }

      if (act.type === 'INSERT_CARD_OR_TABLE' && workingCreative) {
        let sIdx = Math.max(0, Math.min(workingCreative.sections.length - 1, targetPage - 1));
        if (p.sectionId) {
          const exact = workingCreative.sections.findIndex((s) => s.id === p.sectionId);
          if (exact !== -1) sIdx = exact;
        }
        const sec = workingCreative.sections[sIdx];
        const newBlock: CreativeDocument['sections'][number]['blocks'][number] =
          p.kind === 'table' && Array.isArray(p.headers)
            ? {
                id: `blk-tbl-${Date.now()}`,
                type: 'table',
                table: {
                  title: p.title,
                  headers: p.headers,
                  rows: Array.isArray(p.rows) ? p.rows : [],
                  highlightRows: Array.isArray(p.highlightRows) ? p.highlightRows : undefined,
                  highlightColor: p.highlightColor,
                },
              }
            : {
                id: `blk-card-${Date.now()}`,
                type: 'quote',
                title: p.title,
                text: String(p.text || ''),
                accentColor: p.accentColor,
              };
        const afterIdx = p.afterBlockId ? sec.blocks.findIndex((b) => b.id === p.afterBlockId) : -1;
        if (afterIdx !== -1) sec.blocks.splice(afterIdx + 1, 0, newBlock);
        else sec.blocks.push(newBlock);
        creativeDirty = true;
        jumpTargetPage = sIdx + 1;
        results.push({
          actionId: act.id,
          ok: true,
          message:
            newBlock.type === 'table'
              ? `Tableau pro inséré dans « ${sec.title} ».`
              : `Encadré inséré dans « ${sec.title} ».`,
        });
        continue;
      }

      if (act.type === 'RENDER_DOCUMENT' && workingCreative) {
        const renderRes = await plumeStudioApi.renderProject(ctx.projectId, {
          format: p.format || 'both',
          document: workingCreative,
          runVisionQa: Boolean(p.runVisionQa),
          modelId: ctx.modelId,
          powerLevel: ctx.powerLevel,
        });
        ctx.onServerRenderCompleted?.(renderRes);
        const qa = renderRes.qaReport;
        results.push({
          actionId: act.id,
          ok: true,
          message: `Document compilé côté serveur (${renderRes.engine}, QA ${qa.score}/100, ${qa.pageCount} p.${
            qa.blankPagesRemoved > 0 ? `, ${qa.blankPagesRemoved} page(s) blanche(s) retirée(s)` : ''
          }).`,
        });
        continue;
      }

      results.push({ actionId: act.id, ok: false, message: `Action non supportée dans ce mode (${act.type}).` });
    } catch (err: any) {
      results.push({
        actionId: act.id,
        ok: false,
        message: err?.message || 'Erreur lors de l’exécution de cette action.',
      });
    }
  }

  if (faithfulDirty) {
    ctx.onUpdateFaithfulData(workingFaithful);
  }
  if (creativeDirty && workingCreative) {
    ctx.onApplyCreativeDocument?.(workingCreative);
  }
  if (jumpTargetPage !== null) {
    ctx.onJumpToPage?.(jumpTargetPage);
  }

  return results;
}
