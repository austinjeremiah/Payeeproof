#!/usr/bin/env python3
"""Extract text from a PDF or image. Prints JSON to stdout.

Strategy: try the PDF text layer first (fast, exact). Fall back to rasterise +
Tesseract only when the text layer is effectively empty. Most real invoices are
digital PDFs with a text layer, and running Tesseract on those is both slower
and *less* accurate.

Without the Tesseract program, a scan comes back with no text and engine
"vision": the page image is still there for the vision model to read.

Note: imports `pymupdf`, not the legacy `fitz` alias, which PyMuPDF 2.3
deprecates with a FutureWarning.
"""
import io
import json
import sys

MIN_CHARS = 40
DPI = 200


def from_pdf_text_layer(path):
    import pymupdf

    with pymupdf.open(path) as doc:
        return "\n".join(page.get_text("text") for page in doc)


def fonts_in_pdf(path):
    """Every distinct typeface the PDF draws text in.

    A vision model will sometimes report that the payment block is set in a
    different face from the rest of the page. On a document that uses one
    face throughout, that is not an observation, it is an invention, and the
    font table says so plainly. Returns [] when it cannot tell, which is
    never read as agreement.
    """
    try:
        import pymupdf

        names = set()
        with pymupdf.open(path) as doc:
            for page in doc:
                for block in page.get_text("dict").get("blocks", []):
                    for line in block.get("lines", []):
                        for span in line.get("spans", []):
                            name = span.get("font")
                            if name:
                                # Drop the subset tag: "ABCDEF+Helvetica".
                                names.add(name.split("+")[-1])
        return sorted(names)
    except Exception:  # noqa: BLE001
        return []


def from_pdf_ocr(path):
    import pymupdf
    import pytesseract
    from PIL import Image

    zoom = DPI / 72
    out = []
    with pymupdf.open(path) as doc:
        for page in doc:
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
            img = Image.open(io.BytesIO(pix.tobytes("png")))
            out.append(pytesseract.image_to_string(img))
    return "\n".join(out)


def from_image(path):
    import pytesseract
    from PIL import Image

    return pytesseract.image_to_string(Image.open(path))


def ocr(read, path):
    import pytesseract

    try:
        return read(path), "tesseract"
    except pytesseract.TesseractNotFoundError:
        return "", "vision"


def page_png_base64(path, mime, dpi=150, max_pages=1):
    """Render the first page(s) to PNG for the vision model.

    The LLM reads the rendered page, not only the text layer: layout carries
    meaning on an invoice (which number is the total, which address is the
    remittance destination) that a flat text dump loses.
    """
    import base64

    images = []
    if mime == "application/pdf" or path.lower().endswith(".pdf"):
        import pymupdf

        zoom = dpi / 72
        with pymupdf.open(path) as doc:
            for page in list(doc)[:max_pages]:
                pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom))
                images.append(base64.b64encode(pix.tobytes("png")).decode("ascii"))
    else:
        with open(path, "rb") as fh:
            images.append(base64.b64encode(fh.read()).decode("ascii"))
    return images


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "usage: extract_text.py <path> [mime]"}))
        sys.exit(2)

    path = sys.argv[1]
    mime = sys.argv[2] if len(sys.argv) > 2 else ""

    try:
        if mime == "application/pdf" or path.lower().endswith(".pdf"):
            text = from_pdf_text_layer(path)
            engine = "pymupdf"
            if len(text.strip()) < MIN_CHARS:
                text, engine = ocr(from_pdf_ocr, path)
        else:
            text, engine = ocr(from_image, path)

        images = page_png_base64(path, mime)
        fonts = fonts_in_pdf(path) if mime == "application/pdf" else []
        print(
            json.dumps(
                {
                    "ok": True,
                    "engine": engine,
                    "text": text,
                    "pageImages": images,
                    "fonts": fonts,
                }
            )
        )
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        sys.exit(1)


if __name__ == "__main__":
    main()
