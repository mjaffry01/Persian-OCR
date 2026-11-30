# Fine-tune the Persian OCR model

Start with the stock Persian model from [tessdata_best](https://github.com/tesseract-ocr/tessdata_best/blob/main/fas.traineddata). Run OCR on representative scans and record recurring character errors. Keep complete pages aside for the final comparison before cropping lines from the training pages.

## Prepare the examples

Create a ground-truth folder containing paired files. For each cropped line image such as `line001.png`, create a UTF-8 file named `line001.gt.txt` with the exact single-line Persian transcription. Save the text in normal reading order. Preserve Persian and Arabic characters as printed, including diacritics where present. Verify the labels against the scan.

## Train

Run this from a [tesstrain](https://github.com/tesseract-ocr/tesstrain) checkout in a Linux or WSL environment with its documented prerequisites. Put the stock `fas.traineddata` in the directory passed as `TESSDATA`.

```bash
make training MODEL_NAME=fas_custom START_MODEL=fas LANG_TYPE=RTL \
  TESSDATA=/path/to/tessdata GROUND_TRUTH_DIR=/path/to/ground-truth
```

## Compare in the app

Place the generated `fas_custom.traineddata` next to `fas.traineddata` in `python/tessdata`. Start the app from the project root in PowerShell with the custom model selected.

```powershell
$env:OCR_MODEL = 'fas_custom'
go run ./go
```

Run the same held-out pages with `OCR_MODEL` set to `fas` and then to `fas_custom`. Compare both outputs with verified transcriptions. Use character error rate, which counts substitutions, insertions, and deletions relative to the reference length. Check reading order separately, especially on pages with multiple columns or footnotes.
