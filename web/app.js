const byId = (id) => document.getElementById(id);
const upload = byId("upload");
const start = byId("start");
const status = byId("status");
const results = byId("results");
const reviewParagraphs = byId("review-paragraphs");
const download = byId("download");
const preview = byId("preview-image");
const marks = byId("marks");
const previous = byId("previous");
const next = byId("next");
let pages = [];
let current = 0;
let filename = "";
const feedbackKey = "persian-ocr.accepted-feedback.v1";

function readFeedback() {
  try {
    const saved = JSON.parse(localStorage.getItem(feedbackKey) ?? "[]");
    return Array.isArray(saved) ? saved.slice(-24) : [];
  } catch {
    return [];
  }
}

function saveFeedback(paragraph) {
  try {
    if (!paragraph.feedbackId) paragraph.feedbackId = crypto.randomUUID();
    const saved = readFeedback().filter((item) => item.id !== paragraph.feedbackId);
    if (paragraph.accepted) {
      for (const line of paragraph.lines) {
        const before = line.sourceText.trim();
        const after = line.text.trim();
        if (before && after && before !== after && before.length <= 350 && after.length <= 350) {
          saved.push({ id: paragraph.feedbackId, before, after });
        }
      }
    }
    localStorage.setItem(feedbackKey, JSON.stringify(saved.slice(-24)));
  } catch {
    byId("feedback-status").textContent = "This browser could not save feedback.";
  }
}

function updateProgress() {
  const paragraphs = pages.flatMap((page) => page.paragraphs);
  const accepted = paragraphs.filter((paragraph) => paragraph.accepted).length;
  byId("review-progress").textContent = `${accepted} of ${paragraphs.length} paragraphs accepted`;
  download.disabled = accepted !== paragraphs.length;
}

function renderLine(line, label, reopenParagraph) {
  const row = document.createElement("div");
  row.className = "review-line";
  const field = document.createElement("textarea");
  field.dir = "rtl";
  field.lang = "fa";
  field.spellcheck = false;
  field.rows = 2;
  field.value = line.text;
  field.setAttribute("aria-label", label);
  field.addEventListener("input", () => {
    line.text = field.value;
    reopenParagraph();
  });
  row.append(field);
  if (line.confidence != null || line.restored_from_ocr) {
    const rating = document.createElement("small");
    rating.className = "line-rating";
    rating.classList.toggle("low-confidence", line.restored_from_ocr || line.confidence <= 3);
    rating.textContent = line.restored_from_ocr
      ? "Restored from Tesseract · check against scan"
      : `Claude confidence ${line.confidence}/5`
        + (line.inferred ? " · Text inferred from context" : "")
        + (line.added_from_scan ? " · Added from the scan" : "");
    row.append(rating);
  }
  return row;
}

function renderParagraphs(page) {
  reviewParagraphs.replaceChildren(...page.paragraphs.map((paragraph, index) => {
    const number = index + 1;
    const group = document.createElement("fieldset");
    group.className = "review-paragraph";
    const label = document.createElement("legend");
    label.textContent = `Paragraph ${number}`;
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = "icon-button";
    accept.setAttribute("aria-label", `Accept paragraph ${number}`);
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    accept.append(icon);
    const setAccepted = (accepted) => {
      const changed = paragraph.accepted !== accepted;
      paragraph.accepted = accepted;
      icon.textContent = accepted ? "✓" : "○";
      accept.title = accepted ? "Paragraph accepted · click to reopen" : "Accept paragraph";
      accept.setAttribute("aria-pressed", String(accepted));
      group.classList.toggle("accepted", accepted);
      if (changed) saveFeedback(paragraph);
      updateProgress();
    };
    const rows = paragraph.lines.map((line, index) => renderLine(
      line, `Paragraph ${number}, line ${index + 1}`, () => setAccepted(false),
    ));
    group.append(label, ...rows, accept);
    accept.addEventListener("click", () => setAccepted(!paragraph.accepted));
    setAccepted(paragraph.accepted);
    return group;
  }));
}

function groupParagraphs(lines) {
  const paragraphs = [];
  let paragraph;
  for (const line of lines) {
    if (!line.text.trim()) {
      paragraph = undefined;
      continue;
    }
    if (!paragraph) {
      paragraph = { lines: [], accepted: false };
      paragraphs.push(paragraph);
    }
    paragraph.lines.push(line);
  }
  return paragraphs.length ? paragraphs : [{ lines: [lines[0]], accepted: false }];
}

function showPage(index) {
  current = index;
  const page = pages[index];
  renderParagraphs(page);
  byId("page-review-status").textContent = page.corrected === undefined
    ? "Tesseract transcription"
    : "Claude-reviewed transcription";
  byId("raw-ocr").textContent = page.text;
  preview.src = "data:image/jpeg;base64," + page.preview;
  preview.alt = "Scan of page " + (index + 1);
  byId("page").textContent = `Page ${index + 1} of ${pages.length}`;
  previous.disabled = index === 0;
  next.disabled = index === pages.length - 1;
  byId("flags").textContent = page.flags.length
    ? `${page.flags.length} lines highlighted for review.`
    : "No low-confidence lines flagged.";
  const exclusions = page.exclusions ?? [];
  const layoutStatus = byId("layout-status");
  layoutStatus.textContent = page.layout_warning
    || (exclusions.length ? `${exclusions.length} regions outlined in purple were excluded from OCR.` : "");
  layoutStatus.hidden = !layoutStatus.textContent;
  marks.replaceChildren(...[...page.flags, ...exclusions].map(({ box, kind }) => {
    const [x, y, width, height] = box;
    const mark = document.createElement("div");
    mark.className = "mark";
    if (kind) mark.classList.add("excluded");
    mark.style.left = `${100 * x / page.width}%`;
    mark.style.top = `${100 * y / page.height}%`;
    mark.style.width = `${100 * width / page.width}%`;
    mark.style.height = `${100 * height / page.height}%`;
    return mark;
  }));
}

upload.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = byId("scan").files[0];
  status.classList.remove("error");
  if (file.size > 25 * 1024 * 1024) {
    status.textContent = "The scan exceeds the 25 MB limit.";
    status.classList.add("error");
    return;
  }
  const data = new FormData(upload);
  const feedback = readFeedback().map(({ before, after }) => ({ before, after }));
  data.append("feedback", JSON.stringify({ feedback, training: training.preferences() }));
  start.disabled = true;
  status.textContent = "Checking the layout, extracting Persian text, and reviewing it with Claude…";
  try {
    const response = await fetch("/api/ocr", {
      method: "POST",
      body: data,
      headers: { "X-OCR-Claude-Review": "1" },
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    pages = result.pages.map((page) => {
      const text = page.corrected ?? page.text;
      const sourceLines = page.review_lines ?? text.split(/\r?\n/).map((text) => ({ text }));
      const rawLines = page.text.split(/\r?\n/).filter((line) => line.trim());
      const lines = sourceLines.map((line) => ({
        ...line, sourceText: rawLines[line.source_line - 1] ?? line.text,
      }));
      return { ...page, lines, paragraphs: groupParagraphs(lines) };
    });
    filename = file.name.replace(/\.[^.]+$/, "");
    showPage(0);
    results.hidden = false;
    updateProgress();
    status.textContent = "Review and accept each paragraph to download the final text.";
    if (result.review_warning) {
      status.textContent = result.review_warning + " You can review the remaining Tesseract text manually.";
    }
  } catch (error) {
    status.textContent = error.message || "Could not process the scan.";
    status.classList.add("error");
  } finally {
    start.disabled = false;
  }
});

previous.addEventListener("click", () => showPage(current - 1));
next.addEventListener("click", () => showPage(current + 1));
download.addEventListener("click", () => {
  const text = pages.map((page) => page.lines.map((line) => line.text).join("\n")).join("\n\f\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename + ".txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
