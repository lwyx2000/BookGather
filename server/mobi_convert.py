"""MOBI / AZW3 -> EPUB converter.

Only dependency is the PyPI `mobi` library (GPL-3.0, pure Python). No Calibre,
no external binaries. Two paths:
  * KF8 (mobi8): `mobi.extract` already yields a spec-compliant .epub -> copy it.
  * Legacy mobi7: extract yields HTML + images + content.opf, wrap it into an
    EPUB 2 container using only the standard library zipfile.
"""
import os
import shutil
import uuid
import zipfile

try:
    import mobi as _mobi
    _HAS_MOBI = True
    _IMPORT_ERR = ""
except Exception as _e:  # server must still start if the lib is missing
    _mobi = None
    _HAS_MOBI = False
    _IMPORT_ERR = "%s: %s" % (type(_e).__name__, _e)

MOBI_EXTS = (".mobi", ".azw", ".azw3", ".prc")


def available():
    return _HAS_MOBI, _IMPORT_ERR


def is_mobi(name):
    return str(name or "").lower().endswith(MOBI_EXTS)


def target_epub_name(name):
    return os.path.splitext(os.path.basename(name))[0] + ".epub"


def _write_epub2_from_mobi7(root, out_path, tmp_out):
    """Pack a mobi7 unpack directory into an EPUB2 zip (stdlib only)."""
    opf = os.path.join(root, "content.opf")
    if not os.path.isfile(opf):
        raise RuntimeError("content.opf not found in mobi7 output")
    with zipfile.ZipFile(tmp_out, "w") as z:
        # EPUB spec: mimetype must be the first entry, uncompressed, no extra field.
        zi = zipfile.ZipInfo("mimetype")
        zi.compress_type = zipfile.ZIP_STORED
        z.writestr(zi, "application/epub+zip")
        container = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<container version="1.0" '
            'xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
            '<rootfiles><rootfile full-path="content.opf" '
            'media-type="application/oebps-package+xml"/></rootfiles></container>'
        )
        z.writestr("META-INF/container.xml", container)
        for dp, _dn, fn in os.walk(root):
            for f in fn:
                full = os.path.join(dp, f)
                rel = os.path.relpath(full, root).replace(os.sep, "/")
                if rel in ("mimetype", "META-INF/container.xml"):
                    continue
                z.write(full, rel, compress_type=zipfile.ZIP_DEFLATED)
    os.replace(tmp_out, out_path)
    return out_path


def convert(src_path, dest_dir, force=False):
    """Convert one .mobi/.azw3 file into EPUB under dest_dir.

    Returns dict: ok, epub_filename, epub_path, mode (kf8|mobi7|reuse),
    size, error. Original source file is never touched here.

    If a non-empty EPUB already exists it is reused unless force=True.
    A unique temp file per call keeps concurrent conversions from colliding.
    """
    if not _HAS_MOBI:
        return {"ok": False, "error": "mobi library not installed: " + _IMPORT_ERR}
    if not os.path.isfile(src_path):
        return {"ok": False, "error": "source file not found"}

    epub_name = target_epub_name(src_path)
    out_path = os.path.join(dest_dir, epub_name)
    if not force and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
        return {"ok": True, "epub_filename": epub_name, "epub_path": out_path,
                "mode": "reuse", "size": os.path.getsize(out_path)}

    # Unique temp path per invocation so concurrent requests never share it.
    tmp_out = "%s.tmp.%s" % (out_path, uuid.uuid4().hex)
    tmp = None
    try:
        tmp, result = _mobi.extract(src_path)
        if os.path.splitext(result)[1].lower() == ".epub" and zipfile.is_zipfile(result):
            shutil.copyfile(result, tmp_out)
            os.replace(tmp_out, out_path)
            mode = "kf8"
        else:
            m7 = os.path.join(tmp, "mobi7")
            if not os.path.isdir(m7):
                m7 = None
                for dp, _dn, fn in os.walk(tmp):
                    if "content.opf" in fn:
                        m7 = dp
                        break
                if not m7:
                    raise RuntimeError("no mobi7 output containing content.opf")
            _write_epub2_from_mobi7(m7, out_path, tmp_out)
            mode = "mobi7"
        return {"ok": True, "epub_filename": epub_name, "epub_path": out_path,
                "mode": mode, "size": os.path.getsize(out_path)}
    except Exception as e:
        return {"ok": False, "error": "%s: %s" % (type(e).__name__, e)}
    finally:
        if os.path.exists(tmp_out):
            try:
                os.remove(tmp_out)
            except OSError:
                pass
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)
