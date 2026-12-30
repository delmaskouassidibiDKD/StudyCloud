import JSZip from 'jszip';
import type { WordPatchOp } from '../types/studio';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function createWEl(xmlDoc: Document, localName: string): Element {
  return xmlDoc.createElementNS(WORD_NS, `w:${localName}`);
}

function patchWordXmlWithoutDom(
  xmlStr: string,
  patches: WordPatchOp[],
  directParagraphEdits?: Record<number, string>
): string {
  let out = xmlStr;

  if (directParagraphEdits && Object.keys(directParagraphEdits).length > 0) {
    let nonEmptyIdx = 0;
    out = out.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (pBlock) => {
      const tMatches = [...pBlock.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
      const fullText = tMatches.map((m) => m[1]).join('');
      if (!fullText.trim()) return pBlock;
      const edited = directParagraphEdits[nonEmptyIdx];
      nonEmptyIdx++;
      if (typeof edited !== 'string' || edited === fullText || tMatches.length === 0) {
        return pBlock;
      }
      let first = true;
      return pBlock.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => {
        if (first) {
          first = false;
          return `<w:t xml:space="preserve">${escapeXml(edited)}</w:t>`;
        }
        return '<w:t></w:t>';
      });
    });
  }

  for (const patch of patches || []) {
    if (patch.kind === 'replace_text' && patch.findText) {
      const needle = patch.findText.trim();
      const replacement = patch.replaceText ?? '';
      if (!needle) continue;
      const needleLower = needle.toLowerCase();
      let replaced = false;
      out = out.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (pBlock) => {
        if (replaced) return pBlock;
        const tMatches = [...pBlock.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
        const fullText = tMatches.map((m) => m[1]).join('');
        const pos = fullText.toLowerCase().indexOf(needleLower);
        if (pos < 0) return pBlock;
        replaced = true;
        const updated = fullText.slice(0, pos) + replacement + fullText.slice(pos + needle.length);
        let first = true;
        return pBlock.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => {
          if (first) {
            first = false;
            return `<w:t xml:space="preserve">${escapeXml(updated)}</w:t>`;
          }
          return '<w:t></w:t>';
        });
      });
    } else if (patch.kind === 'append_paragraph' && (patch.heading || patch.text)) {
      let chunk = '';
      if (patch.heading) {
        chunk += `<w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${escapeXml(patch.heading)}</w:t></w:r></w:p>`;
      }
      if (patch.text) {
        for (const paraLine of patch.text.split(/\r?\n/).filter((l) => l.trim())) {
          chunk += `<w:p><w:r><w:t xml:space="preserve">${escapeXml(paraLine)}</w:t></w:r></w:p>`;
        }
      }
      if (chunk) {
        out = /<w:sectPr\b/.test(out)
          ? out.replace(/<w:sectPr\b/, `${chunk}<w:sectPr`)
          : out.replace(/<\/w:body>/, `${chunk}</w:body>`);
      }
    } else if (patch.kind === 'append_table' && patch.table) {
      const allRows = [patch.table.headers, ...(patch.table.rows || [])];
      const rowsXml = allRows
        .map((rowCells, rIdx) => {
          const cellsXml = rowCells
            .map(
              (c) =>
                `<w:tc><w:p><w:r>${rIdx === 0 ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(String(c || ''))}</w:t></w:r></w:p></w:tc>`
            )
            .join('');
          return `<w:tr>${cellsXml}</w:tr>`;
        })
        .join('');
      const tblXml = `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
      out = /<w:sectPr\b/.test(out)
        ? out.replace(/<w:sectPr\b/, `${tblXml}<w:sectPr`)
        : out.replace(/<\/w:body>/, `${tblXml}</w:body>`);
    }
  }

  return out;
}

/**
 * Applique proprement une liste de patchs (remplacements de texte, paragraphes,
 * tableaux et modifications directes de l'utilisateur) sur les octets du VRAI
 * fichier Word (.docx) original en préservant 100 % des styles, images,
 * tableaux, en-têtes et pieds de page d'origine.
 */
export async function applyWordPatchesToDocxBytes(
  originalBytes: Uint8Array,
  patches: WordPatchOp[],
  directParagraphEdits?: Record<number, string>
): Promise<Uint8Array> {
  const hasDirect = directParagraphEdits && Object.keys(directParagraphEdits).length > 0;
  if ((!patches || patches.length === 0) && !hasDirect) {
    return originalBytes;
  }

  const zip = await JSZip.loadAsync(originalBytes);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) return originalBytes;

  const xmlStr = await docXmlFile.async('string');
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    zip.file('word/document.xml', patchWordXmlWithoutDom(xmlStr, patches, directParagraphEdits));
    return await zip.generateAsync({ type: 'uint8array' });
  }
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
  if (xmlDoc.querySelector('parsererror')) return originalBytes;

  const xmlPs = Array.from(xmlDoc.getElementsByTagNameNS('*', 'p'));

  // 1. Appliquer les modifications directes saisies par l'utilisateur dans la vue Word fidèle
  if (hasDirect && directParagraphEdits) {
    let nonEmptyIdx = 0;
    for (const wp of xmlPs) {
      const tNodes = Array.from(wp.getElementsByTagNameNS('*', 't'));
      const currentText = tNodes.map((n) => n.textContent || '').join('');
      if (currentText.trim().length > 0) {
        const edited = directParagraphEdits[nonEmptyIdx];
        if (typeof edited === 'string' && edited !== currentText && tNodes.length > 0) {
          tNodes[0].textContent = edited;
          tNodes[0].setAttribute('xml:space', 'preserve');
          for (let j = 1; j < tNodes.length; j++) {
            tNodes[j].textContent = '';
          }
        }
        nonEmptyIdx++;
      }
    }
  }

  // 2. Appliquer chaque patch IA / utilisateur (replace_text, append_paragraph, append_table)
  const body = Array.from(xmlDoc.documentElement.children).find((el) => el.localName === 'body');

  for (const patch of patches || []) {
    if (patch.kind === 'replace_text' && patch.findText) {
      const needle = patch.findText.trim();
      const replacement = patch.replaceText ?? '';
      if (!needle) continue;
      const needleLower = needle.toLowerCase();

      for (const wp of xmlPs) {
        const tNodes = Array.from(wp.getElementsByTagNameNS('*', 't'));
        if (tNodes.length === 0) continue;
        const fullText = tNodes.map((n) => n.textContent || '').join('');
        const pos = fullText.toLowerCase().indexOf(needleLower);
        if (pos >= 0) {
          const updated = fullText.slice(0, pos) + replacement + fullText.slice(pos + needle.length);
          tNodes[0].textContent = updated;
          tNodes[0].setAttribute('xml:space', 'preserve');
          for (let j = 1; j < tNodes.length; j++) {
            tNodes[j].textContent = '';
          }
          break;
        }
      }
    } else if (patch.kind === 'append_paragraph' && body && (patch.heading || patch.text)) {
      const sectPr = Array.from(body.children).find((el) => el.localName === 'sectPr') || null;
      if (patch.heading) {
        const hp = createWEl(xmlDoc, 'p');
        const hr = createWEl(xmlDoc, 'r');
        const hrPr = createWEl(xmlDoc, 'rPr');
        hrPr.appendChild(createWEl(xmlDoc, 'b'));
        const sz = createWEl(xmlDoc, 'sz');
        sz.setAttributeNS(WORD_NS, 'w:val', '28');
        hrPr.appendChild(sz);
        hr.appendChild(hrPr);
        const ht = createWEl(xmlDoc, 't');
        ht.setAttribute('xml:space', 'preserve');
        ht.textContent = patch.heading;
        hr.appendChild(ht);
        hp.appendChild(hr);
        body.insertBefore(hp, sectPr);
      }
      if (patch.text) {
        for (const paraLine of patch.text.split(/\r?\n/).filter((l) => l.trim())) {
          const p = createWEl(xmlDoc, 'p');
          const r = createWEl(xmlDoc, 'r');
          const t = createWEl(xmlDoc, 't');
          t.setAttribute('xml:space', 'preserve');
          t.textContent = paraLine;
          r.appendChild(t);
          p.appendChild(r);
          body.insertBefore(p, sectPr);
        }
      }
    } else if (patch.kind === 'append_table' && body && patch.table) {
      const sectPr = Array.from(body.children).find((el) => el.localName === 'sectPr') || null;
      const tbl = createWEl(xmlDoc, 'tbl');
      const tblPr = createWEl(xmlDoc, 'tblPr');
      const tblBorders = createWEl(xmlDoc, 'tblBorders');
      for (const edge of ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']) {
        const b = createWEl(xmlDoc, edge);
        b.setAttributeNS(WORD_NS, 'w:val', 'single');
        b.setAttributeNS(WORD_NS, 'w:sz', '4');
        b.setAttributeNS(WORD_NS, 'w:color', edge.startsWith('inside') ? 'E2E8F0' : 'CBD5E1');
        tblBorders.appendChild(b);
      }
      tblPr.appendChild(tblBorders);
      tbl.appendChild(tblPr);
      const allRows = [patch.table.headers, ...(patch.table.rows || [])];
      allRows.forEach((rowCells, rIdx) => {
        const tr = createWEl(xmlDoc, 'tr');
        rowCells.forEach((cellText) => {
          const tc = createWEl(xmlDoc, 'tc');
          const p = createWEl(xmlDoc, 'p');
          const r = createWEl(xmlDoc, 'r');
          if (rIdx === 0) {
            const rPr = createWEl(xmlDoc, 'rPr');
            rPr.appendChild(createWEl(xmlDoc, 'b'));
            r.appendChild(rPr);
          }
          const t = createWEl(xmlDoc, 't');
          t.setAttribute('xml:space', 'preserve');
          t.textContent = String(cellText || '');
          r.appendChild(t);
          p.appendChild(r);
          tc.appendChild(p);
          tr.appendChild(tc);
        });
        tbl.appendChild(tr);
      });
      body.insertBefore(tbl, sectPr);
    }
  }

  const serializer = new XMLSerializer();
  zip.file('word/document.xml', serializer.serializeToString(xmlDoc));

  const out = await zip.generateAsync({ type: 'uint8array' });
  return out;
}

export function triggerDocxDownload(bytes: Uint8Array, filename: string): void {
  const safeBytes = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([safeBytes], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.toLowerCase().endsWith('.docx') ? filename : `${filename}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
