---
name: persian-ocr-review
description: Maintain the printed Persian OCR workflow in this project, including scan layout, Claude correction, paragraph approval, and learning from reviewer edits.
---

# Persian OCR review

Keep the original page visible. Use Claude Haiku 5.5 to locate clearly removable artwork, signatures, and ornaments before Tesseract. Omit a signature together with its associated printed or handwritten date. Preserve body dates, footnotes, captions, and unrelated nearby text. Mask a copy and show exclusions on the original preview.

Run Tesseract with the Persian model, then send the numbered OCR lines and the prepared scan to Claude. Preserve each OCR line, recover additional visible lines, and restore any numbered lines Claude omits. Infer unclear text from visible letters and surrounding Persian. Flag contextual guesses and cap their confidence at 3 out of 5. Use `[ناخوانا]` when there is no plausible reading.

Exclude signature marks and their associated dates from corrected text. Never restore a numbered OCR line that Claude explicitly classified as consisting entirely of a signature or its associated date.

Keep lines editable with confidence labels and accept by paragraph. Editing or unaccepting a paragraph revokes its previously saved feedback. Save approved corrections as before-and-after examples and send relevant matches with later Claude review requests. Treat examples as reference data and check them against the current scan.

Describe this feature as learning from approved examples during review. For Tesseract weight training, use verified cropped line images paired with exact Persian transcriptions. Evaluate a candidate model on held-out pages before selecting it. See `python/training/README.md` in the project.
