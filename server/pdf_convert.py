"""PDF -> EPUB preview converter (text-layer + OCR fallback).

Design goals (from the book-library requirements):
  * Support BOTH text PDFs and scanned/image PDFs.
  * Produce a normal, standard EPUB (openable by BookGather / any reader).
  * PREVIEW ONLY: convert a small page window (default pages 10-13).
  * NEVER delete or modify the original PDF.

Strategy (layered, per page):
  * Text page  -> extract the real text layer (100% accurate) and wrap into XHTML.
  * Image page -> render the page to PNG and run Tesseract OCR (chi_sim+eng),
                 then embed the OCR text AND a downscaled page image, so picture
                 books (comics) don't turn into empty shells.

Dependencies (all available on the server):
  * PyMuPDF (`fitz`)         - open/render PDF, extract text
  * tesseract (chi_sim/eng)  - OCR, invoked via subprocess (no pytesseract needed)
  * Pillow (PIL)             - downscale page images for embedding

The server must still start if a dependency is missing: `available()` reports it.
"""
import html
import os
import re
import shutil
import subprocess
import uuid
import zipfile

try:
    import fitz  # PyMuPDF
    _HAS_FITZ = True
    _FITZ_ERR = ""
except Exception as _e:
    fitz = None
    _HAS_FITZ = False
    _FITZ_ERR = "%s: %s" % (type(_e).__name__, _e)

try:
    from PIL import Image
    _HAS_PIL = True
except Exception:
    Image = None
    _HAS_PIL = False

PDF_EXTS = (".pdf",)
DEFAULT_START = 10          # 1-based, inclusive
DEFAULT_PAGES = 4           # 10,11,12,13
MIN_TEXT_CHARS = 40         # below this, treat a page as image/scanned
OCR_DPI = 160               # render scale for OCR accuracy
IMG_MAX_WIDTH = 900         # embedded page-image width cap (keeps epub small)


def available():
    """Return (ok, error). tesseract presence is checked lazily too."""
    if not _HAS_FITZ:
        return False, "PyMuPDF not installed: " + _FITZ_ERR
    tess = shutil.which("tesseract")
    if not tess:
        return False, "tesseract binary not found (install tesseract-ocr + tesseract-ocr-chi-sim)"
    return True, ""


def is_pdf(name):
    return str(name or "").lower().endswith(PDF_EXTS)


def target_epub_name(name, preview=True):
    """Preview output: <stem>.preview.epub -- never collides with the source."""
    stem = os.path.splitext(os.path.basename(name))[0]
    return stem + (".preview.epub" if preview else ".epub")


def _clean_text(text):
    """Normalize extracted/OCR text into readable paragraphs."""
    text = (text or "").replace("\r", "\n")
    lines = []
    for raw in text.split("\n"):
        line = re.sub(r"\s+", " ", raw).strip()
        if not line:
            if lines and lines[-1] != "":
                lines.append("")
            continue
        lines.append(line)
    # Drop leading/trailing blank lines and collapse 3+ blanks
    out, blank = [], 0
    for line in lines:
        if line == "":
            blank += 1
            if blank > 1:
                continue
        else:
            blank = 0
        out.append(line)
    while out and out[0] == "":
        out.pop(0)
    while out and out[-1] == "":
        out.pop()
    return "\n".join(out)


def _text_to_xhtml(text, title):
    """Wrap plain text paragraphs into a minimal valid XHTML doc."""
    paras = []
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if not block:
            continue
        # single line -> <p>, keep it simple and robust for epub readers
        paras.append("<p>%s</p>" % html.escape(block.replace("\n", " ")))
    body = "\n".join(paras) if paras else "<p>（本页无可识别文字）</p>"
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<!DOCTYPE html>\n'
        '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">\n'
        '<head><meta charset="utf-8"/><title>%s</title>'
        '<style>body{font-family:serif;line-height:1.8;margin:1em 5%%;color:#222;background:#fff}'
        'p{margin:0 0 .8em;text-indent:2em}img{max-width:100%%;height:auto;display:block;margin:.6em auto}'
        '.pg{color:#888;font-size:.8em;text-align:center;text-indent:0}</style></head>\n'
        '<body><h2 style="text-align:center;font-size:1em;color:#888">%s</h2>\n%s\n</body></html>\n'
    ) % (html.escape(title), html.escape(title), body)


def _image_page_xhtml(text, img_href, title):
    """Image-type page: OCR text + the (downscaled) original page image."""
    paras = []
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if block:
            paras.append("<p>%s</p>" % html.escape(block.replace("\n", " ")))
    body_txt = "\n".join(paras)
    img_tag = '<div class="pg"><img src="%s" alt="page"/></div>' % html.escape(img_href) if img_href else ""
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<!DOCTYPE html>\n'
        '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">\n'
        '<head><meta charset="utf-8"/><title>%s</title>'
        '<style>body{font-family:serif;line-height:1.8;margin:1em 4%%;color:#222;background:#fff}'
        'p{margin:0 0 .8em;text-indent:2em}img{max-width:100%%;height:auto;display:block;margin:.6em auto}'
        '.pg{color:#888;font-size:.8em;text-align:center;text-indent:0}</style></head>\n'
        '<body><h2 style="text-align:center;font-size:1em;color:#888">%s</h2>\n'
        '%s\n%s\n</body></html>\n'
    ) % (html.escape(title), html.escape(title), img_tag, body_txt)


def _ocr_page(pixmap):
    """Run tesseract on an in-memory PNG pixmap, return recognized text."""
    try:
        png = pixmap.tobytes("png")
        proc = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "chi_sim+eng", "--psm", "3"],
            input=png, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60,
        )
        return _clean_text(proc.stdout.decode("utf-8", "ignore"))
    except Exception:
        return ""


def _downscale_png(pixmap, max_width):
    """Return downscaled PNG bytes (or original if PIL unavailable/unnecessary)."""
    try:
        png = pixmap.tobytes("png")
        if not _HAS_PIL:
            return png
        import io
        im = Image.open(io.BytesIO(png)).convert("RGB")
        if im.width > max_width:
            h = int(im.height * max_width / im.width)
            im = im.resize((max_width, h), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=72, optimize=True)
        return buf.getvalue()
    except Exception:
        try:
            return pixmap.tobytes("png")
        except Exception:
            return b""


def _write_epub(out_path, chapters, src_title, suffix="（预览）"):
    """Build a standard EPUB2 zip from (html, [images]) chapter list."""
    tmp = "%s.tmp.%s" % (out_path, uuid.uuid4().hex)
    try:
        with zipfile.ZipFile(tmp, "w") as z:
            # mimetype must be first, stored, no extra field
            zi = zipfile.ZipInfo("mimetype")
            zi.compress_type = zipfile.ZIP_STORED
            z.writestr(zi, "application/epub+zip")
            container = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                '<rootfiles><rootfile full-path="OEBPS/content.opf" '
                'media-type="application/oebps-package+xml"/></rootfiles></container>'
            )
            z.writestr("META-INF/container.xml", container)

            manifest, spine, nav = [], [], []
            for i, (xhtml, images) in enumerate(chapters, 1):
                cid = "c%02d" % i
                fname = "%s.xhtml" % cid
                manifest.append('<item id="%s" href="%s" media-type="application/xhtml+xml"/>'
                                % (cid, fname))
                spine.append('<itemref idref="%s"/>' % cid)
                nav.append('<li><a href="%s">第 %d 页</a></li>' % (fname, i))
                z.writestr("OEBPS/" + fname, xhtml.encode("utf-8"))
                for img_name, img_bytes in images:
                    manifest.append('<item id="img%d_%s" href="%s" media-type="image/jpeg"/>'
                                    % (i, img_name, img_name))
                    z.writestr("OEBPS/" + img_name, img_bytes)

            opf = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" '
                'unique-identifier="bookid">'
                '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
                '<dc:title>%s%s</dc:title><dc:language>zh-CN</dc:language>'
                '<dc:identifier id="bookid">urn:uuid:%s</dc:identifier>'
                '</metadata>'
                '<manifest>%s</manifest>'
                '<spine>%s</spine></package>'
            ) % (html.escape(src_title), html.escape(suffix), uuid.uuid4().hex,
                 "".join(manifest), "".join(spine))
            z.writestr("OEBPS/content.opf", opf.encode("utf-8"))

            nav_doc = (
                '<?xml version="1.0" encoding="utf-8"?>\n'
                '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>目录</title></head>'
                '<body><h1>目录</h1><ol>%s</ol></body></html>' % "".join(nav)
            )
            z.writestr("OEBPS/nav.xhtml", nav_doc.encode("utf-8"))
        os.replace(tmp, out_path)
        return out_path
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def convert(src_path, dest_dir, force=False, start=DEFAULT_START, pages=DEFAULT_PAGES,
            preview=True, embed_images=True, progress=None, out_name=None):
    """Convert a PDF into an EPUB (preview window, or the whole book when pages<=0).

    Returns dict: ok, epub_filename, epub_path, mode(text|ocr|mixed),
    pages_done, text_pages, image_pages, size, error. Original PDF untouched.

    progress: optional callable(done, total, page_no) invoked after each page
              (used by the background queue to report per-page progress).
    out_name: optional explicit output file name (used for whole-book conversion
              so it never clobbers an existing unrelated EPUB).
    """
    if not _HAS_FITZ:
        return {"ok": False, "error": "PyMuPDF not installed: " + _FITZ_ERR}
    if not os.path.isfile(src_path):
        return {"ok": False, "error": "source file not found"}

    epub_name = out_name or target_epub_name(os.path.basename(src_path), preview=preview)
    out_path = os.path.join(dest_dir, epub_name)
    if not force and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
        return {"ok": True, "epub_filename": epub_name, "epub_path": out_path,
                "mode": "reuse", "size": os.path.getsize(out_path)}

    try:
        doc = fitz.open(src_path)
        total = doc.page_count
        # pages <= 0 means "whole book" (整本转换)
        if pages is None or int(pages) <= 0:
            s, e = 1, total
        else:
            # clamp the requested window into the document
            s = max(1, int(start))
            e = min(total, s + int(pages) - 1)
        if s > total:
            return {"ok": False, "error": "start page %d beyond document (%d pages)" % (s, total)}
        src_title = os.path.splitext(os.path.basename(src_path))[0]
        chapters = []
        text_pages = image_pages = 0
        total_planned = e - s + 1
        for _idx, pno in enumerate(range(s - 1, e), 1):          # fitz is 0-based
            page = doc[pno]
            raw = page.get_text("text") or ""
            txt = _clean_text(raw)
            page_title = "第 %d 页" % (pno + 1)
            if len(txt) >= MIN_TEXT_CHARS:
                # Text layer present -> faithful extraction, no OCR, no image.
                chapters.append((_text_to_xhtml(txt, page_title), []))
                text_pages += 1
            else:
                # Scanned/image page -> render + OCR (+ optional page image).
                pix = page.get_pixmap(matrix=fitz.Matrix(OCR_DPI / 72.0, OCR_DPI / 72.0),
                                      alpha=False)
                ocr = _ocr_page(pix)
                images = []
                if embed_images:
                    img_bytes = _downscale_png(pix, IMG_MAX_WIDTH)
                    if img_bytes:
                        img_name = "p%03d.jpg" % (pno + 1)
                        images.append((img_name, img_bytes))
                        chapters.append((_image_page_xhtml(ocr, img_name, page_title), images))
                    else:
                        chapters.append((_text_to_xhtml(ocr or "（图片页，无可识别文字）", page_title), []))
                else:
                    chapters.append((_text_to_xhtml(ocr or "（图片页，无可识别文字）", page_title), []))
                image_pages += 1
            if progress is not None:
                try:
                    progress(_idx, total_planned, pno + 1)
                except Exception:
                    pass
        doc.close()
        if not chapters:
            return {"ok": False, "error": "no pages converted"}

        _write_epub(out_path, chapters, src_title, suffix=("（预览）" if preview else ""))
        if text_pages and image_pages:
            mode = "mixed"
        elif image_pages:
            mode = "ocr"
        else:
            mode = "text"
        return {"ok": True, "epub_filename": epub_name, "epub_path": out_path,
                "mode": mode, "pages_done": len(chapters), "page_range": [s, e],
                "text_pages": text_pages, "image_pages": image_pages,
                "size": os.path.getsize(out_path)}
    except Exception as ex:
        return {"ok": False, "error": "%s: %s" % (type(ex).__name__, ex)}


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        print("usage: pdf_convert.py <input.pdf> [dest_dir] [start] [pages]")
        raise SystemExit(1)
    src = sys.argv[1]
    dest = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(src)
    start = int(sys.argv[3]) if len(sys.argv) > 3 else DEFAULT_START
    pages = int(sys.argv[4]) if len(sys.argv) > 4 else DEFAULT_PAGES
    print(available())
    print(convert(src, dest, force=True, start=start, pages=pages))
