# Persian OCR

A local browser app for printed Persian scans. Go serves the JavaScript interface and accepts uploads. A Python worker renders PDFs and calls Tesseract with the Persian language model.

## Setup on Windows

1. Install Go 1.22 or later and Python 3.10 or later.
2. Install [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) and place [fas.traineddata](https://github.com/tesseract-ocr/tessdata_best/blob/main/fas.traineddata) in the installation's `tessdata` directory. Run `tesseract --list-langs` and confirm that `fas` appears. The app also checks the default Program Files installation directory. For a different executable path, set `$env:OCR_TESSERACT` to its full path.
3. From this folder, run the following commands in PowerShell.

   ```powershell
   python -m venv python/.venv
   .\python\.venv\Scripts\python.exe -m pip install -r python/requirements.txt
   $env:OCR_PYTHON = (Resolve-Path .\python\.venv\Scripts\python.exe).Path
   .\Start-OCR.ps1
   ```

4. Enter your Anthropic API key at the masked prompt. After verification, open [Persian OCR](http://127.0.0.1:8091).

The launcher requires PowerShell 7. Set `OCR_PORT` before launching to use a different local port.

## Review a scan

Upload a PDF, PNG, or JPEG up to 25 MB. PDFs can contain up to 100 pages. Keep the tab open while long scans are being processed. Compare the scan with the editable right-to-left transcription. Edit any line and then choose **Accept paragraph**. Editing a line reopens its paragraph for review. The preview highlights lines where at least one recognized word scored below 65. Once every paragraph is accepted, download the final UTF-8 text file with form-feed page breaks. Download before reloading or replacing the scan to keep your edits.

Tesseract runs on your computer. The server uses a temporary directory for each upload and removes it after the request.

## Review with Claude Haiku 5.5

The launcher verifies model access through the Anthropic Models API before starting the server. It passes the key in the process environment for the running session. Claude Haiku 5.5 identifies artwork, signatures with their associated dates, and ornaments before Tesseract runs. The app masks those regions on the OCR copy and outlines them in purple on the original preview. Printed footnotes, captions, and unrelated dates are kept. If layout review fails, the app uses the full scan and shows a notice.

Claude review sends page images and raw OCR text to the Anthropic API and uses your API account. The editor starts with Claude's corrections on reviewed pages, and **Raw OCR transcription** shows the original output. If the API is unavailable, the app keeps the Tesseract transcription for any unreviewed pages.

Each reviewed line shows Claude's estimated confidence from 1 (very uncertain) to 5 (high confidence). Claude checks the full scan for lines missed by Tesseract and uses visible letters and surrounding Persian text to infer unclear words or lines. Contextual guesses are labeled and capped at 3. If Claude omits a numbered OCR line, the app restores and flags the original Tesseract text. Ratings describe Claude's transcription before manual edits.

Accepting a paragraph saves up to 24 recent before-and-after corrections in this browser. Matching examples are sent with later Claude correction requests. Editing or unaccepting a paragraph withdraws its saved examples until you accept it again. Clearing the site's browser data clears this history. Feedback guides Claude during review. Tesseract weight training uses the separate [fine-tuning workflow](python/training/README.md).

## Training settings

Choose a project beside **Training settings**. Inside settings, create named projects and edit the instructions for **All projects** or **This project**. The selected project's rules take precedence where they conflict. Add up to five reference images per scope. Choose an image file or click the paste area and press **Ctrl+V**. Tell Claude what to keep, omit, or correct in each example. You can edit the image instructions or remove examples later.

Settings are saved in this browser. The active text and images are sent to Claude for both layout and correction. Reference images illustrate the rules and are excluded from the transcription.

See [Persian model fine-tuning](python/training/README.md) for training data and model selection.
