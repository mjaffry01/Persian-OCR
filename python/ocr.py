import base64
import csv
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.error import HTTPError, URLError


def page_images(path):
    from PIL import Image, ImageOps

    if path.suffix == ".pdf":
        import pymupdf

        with pymupdf.open(path) as document:
            if document.needs_pass:
                raise ValueError("Choose a PDF without password protection.")
            if not 1 <= len(document) <= 100:
                raise ValueError("Choose a PDF with 1 to 100 pages.")
            for page in document:
                longest_side = max(page.rect.width, page.rect.height)
                dpi = min(300, max(1, int(4200 * 72 / longest_side)))
                pixels = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
                yield Image.frombytes("L", (pixels.width, pixels.height), pixels.samples)
    else:
        with Image.open(path) as image:
            if image.format not in {"PNG", "JPEG"}:
                raise ValueError("Choose a valid PNG or JPEG.")
            if image.width * image.height > 30_000_000:
                raise ValueError("Choose an image under 30 megapixels.")
            corrected = ImageOps.exif_transpose(image).convert("RGBA")
            background = Image.new("RGBA", corrected.size, "white")
            background.alpha_composite(corrected)
            yield background.convert("L")


def review_lines(tsv):
    lines = {}
    for word in csv.DictReader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE):
        if word["level"] != "5" or not word["text"].strip():
            continue
        key = tuple(word[field] for field in ("block_num", "par_num", "line_num"))
        lines.setdefault(key, []).append(word)

    flagged = []
    for words in lines.values():
        confidence = min(float(word["conf"]) for word in words)
        if confidence >= 65:
            continue
        x = min(int(word["left"]) for word in words)
        y = min(int(word["top"]) for word in words)
        right = max(int(word["left"]) + int(word["width"]) for word in words)
        bottom = max(int(word["top"]) + int(word["height"]) for word in words)
        flagged.append({"box": [x, y, right - x, bottom - y], "confidence": round(confidence)})
    return flagged


def jpeg_preview(image):
    preview = image.copy()
    preview.thumbnail((1200, 1600))
    buffer = io.BytesIO()
    preview.save(buffer, format="JPEG", quality=85)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def mask_regions(image, regions):
    from PIL import ImageDraw

    width, height = image.size
    masked = image.copy()
    draw = ImageDraw.Draw(masked)
    boxes = []
    for region in regions:
        left, top, right, bottom = region["box"]
        x, y = left * width // 1000, top * height // 1000
        right = (right * width + 999) // 1000
        bottom = (bottom * height + 999) // 1000
        draw.rectangle((x, y, right - 1, bottom - 1), fill=255)
        boxes.append({"box": [x, y, right - x, bottom - y], "kind": region["kind"]})
    return masked, boxes


def recognize(path, api_key=None, preferences=None):
    worker_dir = Path(__file__).resolve().parent
    engine = os.environ.get("OCR_TESSERACT") or shutil.which("tesseract")
    if not engine:
        candidates = [
            worker_dir / "tesseract/tesseract.exe",
            Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Tesseract-OCR/tesseract.exe",
        ]
        engine = next((str(candidate) for candidate in candidates if candidate.is_file()), None)
    if not engine:
        raise ValueError("Install Tesseract and its Persian (fas) language model.")
    model = os.environ.get("OCR_MODEL", "fas")
    tessdata = os.environ.get("OCR_TESSDATA")
    local_data = worker_dir / "tessdata"
    if not tessdata and (local_data / f"{model}.traineddata").is_file():
        tessdata = str(local_data)
    data_args = ["--tessdata-dir", tessdata] if tessdata else []
    installed = subprocess.run(
        [engine, "--list-langs", *data_args], capture_output=True, check=True, timeout=10,
    )
    if model not in installed.stdout.decode("utf-8", errors="replace").splitlines():
        raise ValueError(f"Could not find {model}.traineddata in Tesseract's language data folder.")

    pages = []
    layout_unavailable = None
    for image in page_images(path):
        image.thumbnail((4200, 4200))
        width, height = image.size
        source = path.with_name("ocr-input.png")
        output = path.with_name("ocr-output")
        original_preview = jpeg_preview(image)
        prepared = image
        exclusions = []
        layout_warning = layout_unavailable
        if api_key and not layout_unavailable:
            from claude_review import exclusion_regions

            try:
                regions = exclusion_regions(original_preview, api_key, 18, preferences)
                if regions:
                    prepared, exclusions = mask_regions(image, regions)
            except HTTPError as exc:
                exc.close()
                layout_warning = f"Layout review returned HTTP {exc.code}. This page used the full scan for OCR."
                if exc.code in (401, 403):
                    layout_unavailable = layout_warning
            except (URLError, OSError, ValueError, KeyError, TypeError):
                layout_warning = "Layout review was unavailable. This page used the full scan for OCR."
        prepared.save(source, dpi=(300, 300))
        subprocess.run(
            [
                engine, str(source), str(output), *data_args, "-l", model, "--psm", "3",
                "-c", "tessedit_create_txt=1", "-c", "tessedit_create_tsv=1",
            ],
            capture_output=True, check=True, timeout=45,
        )
        pages.append({
            "text": output.with_suffix(".txt").read_text(encoding="utf-8").strip(),
            "flags": review_lines(output.with_suffix(".tsv").read_text(encoding="utf-8")),
            "width": width,
            "height": height,
            "preview": original_preview,
            "review_image": jpeg_preview(prepared) if exclusions else original_preview,
            "exclusions": exclusions,
            "layout_warning": layout_warning,
        })
    return {"pages": pages}


if __name__ == "__main__":
    try:
        use_claude = "--claude-review" in sys.argv[2:]
        api_key = os.environ.get("ANTHROPIC_API_KEY") if use_claude else None
        feedback_data = sys.stdin.buffer.read() if use_claude and not sys.stdin.isatty() else b""
        options = json.loads(feedback_data) if feedback_data else []
        feedback = options.get("feedback", []) if isinstance(options, dict) else options
        preferences = options.get("training") if isinstance(options, dict) else None
        result = recognize(Path(sys.argv[1]), api_key, preferences)
        if use_claude:
            from claude_review import review_pages

            warning = review_pages(result["pages"], api_key, feedback, preferences)
            if warning:
                result["review_warning"] = warning
        for page in result["pages"]:
            page.pop("review_image")
    except ValueError as exc:
        result = {"error": str(exc)}
    except ImportError:
        result = {"error": "Install the worker dependencies from python/requirements.txt."}
    except subprocess.TimeoutExpired:
        result = {"error": "OCR timed out on a page. Try a smaller or clearer scan."}
    except subprocess.CalledProcessError as exc:
        print(exc.stderr.decode("utf-8", errors="replace"), file=sys.stderr)
        result = {"error": "Tesseract could not process the scan. Check the engine and language model."}
    except (OSError, RuntimeError):
        result = {"error": "The scan could not be opened or rendered."}
    print(json.dumps(result))
