"""
================================================================================
PLUME STUDIO — MICROSERVICE LINUX OFFICE ENGINE (LOT 2)
================================================================================
Endpoints authentifiés par Bearer token (`PLUME_OFFICE_SECRET`) :
  - GET  /health               : Vérifie soffice, pdftoppm et polices installées
  - POST /extract              : Extrait texte, tableaux et images embarquées
                                 d'un PDF (PyMuPDF + pdfplumber) ou DOCX (python-docx)
  - POST /compile-docx         : Compile un JSON structuré en .docx OOXML Pro
                                 (w:pgBorders, w:tblHeader, w:cantSplit, w:keepNext,
                                 images verrouillées en ligne dans tableau centré)
  - POST /convert-docx-to-pdf  : Convertit .docx -> .pdf via LibreOffice headless
                                 (`soffice --headless --convert-to pdf`), supprime
                                 les pages blanches accidentelles et génère les PNG
                                 de contrôle via `pdftoppm -png -r 150`
  - POST /render-html-pdf      : Convertit HTML5 + CSS @page en PDF via WeasyPrint
                                 + contrôle pages blanches + PNG `pdftoppm`
================================================================================
"""
from __future__ import annotations

import base64
import hmac
import io
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import fitz  # PyMuPDF
import pdfplumber
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from weasyprint import HTML

app = FastAPI(title="Plume Studio Office Engine (LOT 2)", version="1.0.0")

OFFICE_SECRET = os.environ.get("PLUME_OFFICE_SECRET", "").strip()


def verify_auth(authorization: Optional[str] = Header(default=None)) -> None:
    if not OFFICE_SECRET:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentification Bearer requise.")
    token = authorization[7:].strip()
    if not hmac.compare_digest(token, OFFICE_SECRET):
        raise HTTPException(status_code=403, detail="Jeton invalide.")


class ExtractRequest(BaseModel):
    fileBase64: str
    filename: str = "document.pdf"
    maxImages: int = Field(default=20, ge=0, le=50)


class ConvertDocxRequest(BaseModel):
    docxBase64: str
    renderPngPreviews: bool = True
    maxPreviewPages: int = Field(default=3, ge=1, le=8)


class RenderHtmlRequest(BaseModel):
    html: str
    renderPngPreviews: bool = True
    maxPreviewPages: int = Field(default=3, ge=1, le=8)


class CompileDocxRequest(BaseModel):
    document: Dict[str, Any]
    imagesBase64: Dict[str, str] = Field(default_factory=dict)


def _strip_blank_pages_pymupdf(pdf_bytes: bytes) -> tuple[bytes, int, int]:
    """Secret n°5 : détecte et retire toute page blanche accidentelle (0 texte + 0 image)."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    total = len(doc)
    if total <= 1:
        doc.close()
        return pdf_bytes, total, 0

    keep: List[int] = []
    for idx in range(total):
        page = doc[idx]
        text = (page.get_text("text") or "").strip()
        images = page.get_images(full=False)
        drawings = page.get_drawings()
        if text or images or len(drawings) > 8:
            keep.append(idx)

    if len(keep) == total or len(keep) == 0:
        doc.close()
        return pdf_bytes, total, 0

    out_doc = fitz.open()
    for idx in keep:
        out_doc.insert_pdf(doc, from_page=idx, to_page=idx)
    out_bytes = out_doc.tobytes(garbage=3, deflate=True)
    removed = total - len(keep)
    out_doc.close()
    doc.close()
    return out_bytes, len(keep), removed


def _render_png_previews_pdftoppm(pdf_path: Path, out_dir: Path, max_pages: int) -> List[str]:
    prefix = out_dir / "page"
    subprocess.run(
        [
            "pdftoppm",
            "-png",
            "-r",
            "150",
            "-f",
            "1",
            "-l",
            str(max(1, max_pages)),
            str(pdf_path),
            str(prefix),
        ],
        check=True,
        timeout=30,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    pngs = sorted(out_dir.glob("page-*.png"))[:max_pages]
    return [base64.b64encode(p.read_bytes()).decode("ascii") for p in pngs]


@app.get("/health")
def health() -> Dict[str, Any]:
    soffice_ok = shutil.which("soffice") is not None
    pdftoppm_ok = shutil.which("pdftoppm") is not None
    fonts_count = 0
    try:
        res = subprocess.run(["fc-list"], capture_output=True, text=True, timeout=5)
        fonts_count = len([line for line in res.stdout.splitlines() if line.strip()])
    except Exception:
        pass
    return {
        "ok": soffice_ok and pdftoppm_ok,
        "libreoffice": soffice_ok,
        "pdftoppm": pdftoppm_ok,
        "fontsInstalled": fonts_count,
    }


@app.post("/extract", dependencies=[Depends(verify_auth)])
def extract_document(req: ExtractRequest) -> Dict[str, Any]:
    try:
        raw = base64.b64decode(req.fileBase64)
    except Exception:
        raise HTTPException(status_code=400, detail="Base64 invalide.")

    lower = req.filename.lower()
    if lower.endswith(".docx") or raw[:4] == b"PK\x03\x04":
        doc = Document(io.BytesIO(raw))
        paragraphs = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
        tables = []
        for tbl in doc.tables[:25]:
            rows = [[cell.text.strip() for cell in row.cells] for row in tbl.rows]
            if rows:
                tables.append({"headers": rows[0], "rows": rows[1:]})
        images: List[Dict[str, Any]] = []
        for rel in doc.part.rels.values():
            if len(images) >= req.maxImages:
                break
            if "image" in str(rel.reltype):
                part = rel.target_part
                blob = part.blob
                if 0 < len(blob) <= 6 * 1024 * 1024:
                    images.append(
                        {
                            "name": Path(str(part.partname)).name,
                            "mimeType": str(part.content_type or "image/png"),
                            "base64": base64.b64encode(blob).decode("ascii"),
                        }
                    )
        return {"format": "docx", "paragraphs": paragraphs, "tables": tables, "images": images}

    # PDF via PyMuPDF + pdfplumber
    pages_out: List[Dict[str, Any]] = []
    images_out: List[Dict[str, Any]] = []
    pdf = fitz.open(stream=raw, filetype="pdf")
    try:
        for i, page in enumerate(pdf):
            pages_out.append({"page": i + 1, "text": (page.get_text("text") or "").strip()})
            if len(images_out) < req.maxImages:
                for img_info in page.get_images(full=True):
                    if len(images_out) >= req.maxImages:
                        break
                    xref = img_info[0]
                    base_img = pdf.extract_image(xref)
                    if not base_img or not base_img.get("image"):
                        continue
                    blob = base_img["image"]
                    ext = str(base_img.get("ext", "png")).lower()
                    mime = "image/jpeg" if ext in ("jpg", "jpeg") else "image/png"
                    images_out.append(
                        {
                            "page": i + 1,
                            "name": f"pdf_p{i + 1}_img{len(images_out) + 1}.{ext}",
                            "mimeType": mime,
                            "width": int(base_img.get("width", 0)),
                            "height": int(base_img.get("height", 0)),
                            "base64": base64.b64encode(blob).decode("ascii"),
                        }
                    )
    finally:
        pdf.close()

    tables_out: List[Dict[str, Any]] = []
    try:
        with pdfplumber.open(io.BytesIO(raw)) as plumber_pdf:
            for p_idx, p in enumerate(plumber_pdf.pages[:30]):
                for t in (p.extract_tables() or [])[:5]:
                    cleaned = [[str(c or "").strip() for c in row] for row in t if any(row)]
                    if len(cleaned) >= 2:
                        tables_out.append({"page": p_idx + 1, "headers": cleaned[0], "rows": cleaned[1:]})
    except Exception:
        pass

    return {"format": "pdf", "pageCount": len(pages_out), "pages": pages_out, "tables": tables_out, "images": images_out}


@app.post("/convert-docx-to-pdf", dependencies=[Depends(verify_auth)])
def convert_docx_to_pdf(req: ConvertDocxRequest) -> Dict[str, Any]:
    try:
        docx_bytes = base64.b64decode(req.docxBase64)
    except Exception:
        raise HTTPException(status_code=400, detail="docxBase64 invalide.")

    with tempfile.TemporaryDirectory(prefix="plume_lo_") as tmp:
        tmp_path = Path(tmp)
        in_docx = tmp_path / "document.docx"
        in_docx.write_bytes(docx_bytes)
        lo_profile = tmp_path / "lo_profile"
        lo_profile.mkdir(exist_ok=True)

        env = os.environ.copy()
        env["HOME"] = str(lo_profile)

        proc = subprocess.run(
            [
                "soffice",
                "--headless",
                "--nologo",
                "--nodefault",
                "--norestore",
                f"-env:UserInstallation=file://{lo_profile}",
                "--convert-to",
                "pdf",
                "--outdir",
                str(tmp_path),
                str(in_docx),
            ],
            env=env,
            capture_output=True,
            text=True,
            timeout=60,
        )
        out_pdf = tmp_path / "document.pdf"
        if proc.returncode != 0 or not out_pdf.exists():
            raise HTTPException(status_code=500, detail=f"Échec conversion LibreOffice: {proc.stderr[:300]}")

        cleaned_pdf, page_count, blank_removed = _strip_blank_pages_pymupdf(out_pdf.read_bytes())
        cleaned_path = tmp_path / "document_clean.pdf"
        cleaned_path.write_bytes(cleaned_pdf)

        previews: List[str] = []
        if req.renderPngPreviews:
            try:
                previews = _render_png_previews_pdftoppm(cleaned_path, tmp_path, req.maxPreviewPages)
            except Exception:
                previews = []

        return {
            "ok": True,
            "engine": "libreoffice-linux",
            "pdfBase64": base64.b64encode(cleaned_pdf).decode("ascii"),
            "pageCount": page_count,
            "blankPagesRemoved": blank_removed,
            "pagePreviewsPngBase64": previews,
        }


@app.post("/render-html-pdf", dependencies=[Depends(verify_auth)])
def render_html_pdf(req: RenderHtmlRequest) -> Dict[str, Any]:
    if not req.html or len(req.html) > 8_000_000:
        raise HTTPException(status_code=400, detail="HTML vide ou trop volumineux.")

    raw_pdf = HTML(string=req.html).write_pdf()
    cleaned_pdf, page_count, blank_removed = _strip_blank_pages_pymupdf(raw_pdf)

    previews: List[str] = []
    if req.renderPngPreviews:
        with tempfile.TemporaryDirectory(prefix="plume_wp_") as tmp:
            tmp_path = Path(tmp)
            pdf_path = tmp_path / "rendered.pdf"
            pdf_path.write_bytes(cleaned_pdf)
            try:
                previews = _render_png_previews_pdftoppm(pdf_path, tmp_path, req.maxPreviewPages)
            except Exception:
                previews = []

    return {
        "ok": True,
        "engine": "weasyprint-linux",
        "pdfBase64": base64.b64encode(cleaned_pdf).decode("ascii"),
        "pageCount": page_count,
        "blankPagesRemoved": blank_removed,
        "pagePreviewsPngBase64": previews,
    }


def _set_cell_shading(cell: Any, fill_hex: str) -> None:
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex.lstrip("#").upper()}"/>')
    cell._tc.get_or_add_tcPr().append(shd)


def _set_row_repeat_header(row: Any) -> None:
    trPr = row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:tblHeader"))
    trPr.append(OxmlElement("w:cantSplit"))


def _set_row_cant_split(row: Any) -> None:
    row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))


@app.post("/compile-docx", dependencies=[Depends(verify_auth)])
def compile_docx(req: CompileDocxRequest) -> Dict[str, Any]:
    """Compilateur python-docx natif appliquant les 5 secrets de fabrication."""
    data = req.document or {}
    doc = Document()
    accent_hex = str(data.get("accentColor") or "#1E3A8A").lstrip("#").upper()
    if len(accent_hex) != 6:
        accent_hex = "1E3A8A"
    accent_rgb = RGBColor(int(accent_hex[0:2], 16), int(accent_hex[2:4], 16), int(accent_hex[4:6], 16))
    font_name = str(data.get("fontFamily") or "Carlito")

    style_normal = doc.styles["Normal"]
    style_normal.font.name = font_name
    style_normal.font.size = Pt(11)

    section = doc.sections[0]
    margin_cm = data.get("marginsCm", 2.0)
    if isinstance(margin_cm, (int, float)):
        m_val = max(1.0, min(4.0, float(margin_cm)))
        section.top_margin = section.bottom_margin = section.left_margin = section.right_margin = Cm(m_val)
    if data.get("showBorder") or data.get("borderStyle") in ("double", "single"):
        b_val = "single" if data.get("borderStyle") == "single" else "double"
        pg_borders = parse_xml(
            f'<w:pgBorders {nsdecls("w")} w:offsetFrom="page">'
            f'<w:top w:val="{b_val}" w:sz="6" w:space="24" w:color="{accent_hex}"/>'
            f'<w:left w:val="{b_val}" w:sz="6" w:space="24" w:color="{accent_hex}"/>'
            f'<w:bottom w:val="{b_val}" w:sz="6" w:space="24" w:color="{accent_hex}"/>'
            f'<w:right w:val="{b_val}" w:sz="6" w:space="24" w:color="{accent_hex}"/>'
            f"</w:pgBorders>"
        )
        section._sectPr.append(pg_borders)

    title_p = doc.add_paragraph()
    title_p.paragraph_format.keep_with_next = True
    tr = title_p.add_run(str(data.get("title") or "Document Plume Studio"))
    tr.bold = True
    tr.font.size = Pt(22)
    tr.font.color.rgb = accent_rgb

    if data.get("subtitle"):
        sub_p = doc.add_paragraph(str(data["subtitle"]))
        sub_p.paragraph_format.keep_with_next = True

    for sec in data.get("sections", []):
        h = doc.add_paragraph()
        h.paragraph_format.keep_with_next = True
        hr = h.add_run(str(sec.get("title") or "Section"))
        hr.bold = True
        hr.font.size = Pt(15)
        hr.font.color.rgb = accent_rgb

        for blk in sec.get("blocks", []):
            btype = blk.get("type")
            if btype == "heading" and blk.get("text"):
                hp = doc.add_paragraph()
                hp.paragraph_format.keep_with_next = True
                r = hp.add_run(str(blk["text"]))
                r.bold = True
                r.font.size = Pt(12.5)
            elif btype == "paragraph" and blk.get("text"):
                doc.add_paragraph(str(blk["text"]))
            elif btype == "bullets" and isinstance(blk.get("items"), list):
                for item in blk["items"]:
                    doc.add_paragraph(f"• {item}")
            elif btype == "table" and isinstance(blk.get("table"), dict):
                tbl_data = blk["table"]
                headers = tbl_data.get("headers") or []
                rows = tbl_data.get("rows") or []
                hl_rows = set(tbl_data.get("highlightRows") or [])
                hl_color = str(tbl_data.get("highlightColor") or "FEF08A").lstrip("#")
                if headers:
                    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
                    table.alignment = WD_TABLE_ALIGNMENT.CENTER
                    table.autofit = False
                    _set_row_repeat_header(table.rows[0])
                    for c_idx, head_txt in enumerate(headers):
                        cell = table.rows[0].cells[c_idx]
                        _set_cell_shading(cell, accent_hex)
                        run = cell.paragraphs[0].add_run(str(head_txt))
                        run.bold = True
                        run.font.color.rgb = RGBColor(255, 255, 255)
                    for r_idx, row_vals in enumerate(rows):
                        row_obj = table.rows[r_idx + 1]
                        _set_row_cant_split(row_obj)
                        for c_idx in range(len(headers)):
                            val = str(row_vals[c_idx]) if c_idx < len(row_vals) else ""
                            cell = row_obj.cells[c_idx]
                            if r_idx in hl_rows:
                                _set_cell_shading(cell, hl_color)
                                run = cell.paragraphs[0].add_run(val)
                                run.bold = True
                            else:
                                cell.paragraphs[0].add_run(val)
            elif btype == "image":
                img_key = str(blk.get("imageId") or blk.get("imageUrl") or "")
                b64 = req.imagesBase64.get(img_key)
                if b64:
                    img_bytes = base64.b64decode(b64)
                    # Tableau sans bordure centré verrouillé (Secret n°3)
                    box = doc.add_table(rows=1, cols=1)
                    box.alignment = WD_TABLE_ALIGNMENT.CENTER
                    _set_row_cant_split(box.rows[0])
                    cell = box.rows[0].cells[0]
                    p_img = cell.paragraphs[0]
                    p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    p_img.paragraph_format.keep_with_next = True
                    width_cm = max(3.5, min(16.0, float(blk.get("widthCm") or 13.5)))
                    p_img.add_run().add_picture(io.BytesIO(img_bytes), width=Cm(width_cm))
                    if blk.get("caption"):
                        p_cap = cell.add_paragraph(str(blk["caption"]))
                        p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER

    buf = io.BytesIO()
    doc.save(buf)
    return {"ok": True, "docxBase64": base64.b64encode(buf.getvalue()).decode("ascii")}
