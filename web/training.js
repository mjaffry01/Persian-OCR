const training = (() => {
  const get = (id) => document.getElementById(id);
  const storageKey = "persian-ocr.training.v1";
  const emptyProfile = () => ({ rules: "", images: [] });
  const state = { global: emptyProfile(), projects: { Default: emptyProfile() }, active: "Default" };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.global && saved.projects && Object.hasOwn(saved.projects, saved.active)) {
      Object.assign(state, saved);
    }
  } catch {
    // Allow OCR when browser storage is unavailable.
  }

  const project = get("training-project");
  const scope = get("training-scope");
  const rules = get("training-rules");
  const dialog = get("training-dialog");
  const status = get("training-status");
  const imageInput = get("training-image");
  const imageNote = get("training-image-note");
  let draft;
  let dirty = false;
  let adding = false;
  let referenceFile = null;

  function setReferenceFile(file, description = "") {
    referenceFile = file;
    get("training-image-source").textContent = description;
  }

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      status.textContent = "Browser storage is unavailable or full.";
      return false;
    }
  }

  function listProjects() {
    project.replaceChildren(...Object.keys(state.projects).map((name) => new Option(name)));
    project.value = state.active;
  }

  function renderImages() {
    get("training-images").replaceChildren(...draft.images.map(({ note, data }, index) => {
      const row = document.createElement("div");
      row.className = "training-image-row";
      const image = document.createElement("img");
      image.src = "data:image/jpeg;base64," + data;
      image.alt = "OCR reference " + (index + 1);
      const caption = document.createElement("input");
      caption.value = note;
      caption.maxLength = 250;
      caption.dir = "auto";
      caption.setAttribute("aria-label", "Instructions for reference image " + (index + 1));
      caption.addEventListener("input", () => {
        draft.images[index].note = caption.value;
        dirty = true;
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-button icon-button-secondary";
      remove.title = "Remove reference image";
      remove.setAttribute("aria-label", "Remove reference image " + (index + 1));
      const icon = document.createElement("span");
      icon.textContent = "×";
      icon.setAttribute("aria-hidden", "true");
      remove.append(icon);
      remove.addEventListener("click", () => {
        draft.images.splice(index, 1);
        dirty = true;
        renderImages();
      });
      row.append(image, caption, remove);
      return row;
    }));
  }

  let loadedScope = "global";
  function loadScope() {
    scope.options[1].textContent = "This project (" + state.active + ")";
    loadedScope = scope.value;
    draft = structuredClone(loadedScope === "global" ? state.global : state.projects[state.active]);
    rules.value = draft.rules;
    dirty = false;
    get("training-image-form").reset();
    setReferenceFile(null);
    renderImages();
  }

  function save() {
    if (draft.images.some((image) => !image.note.trim())) {
      status.textContent = "Add instructions for each reference image.";
      return false;
    }
    const target = loadedScope === "global" ? state : state.projects;
    const key = loadedScope === "global" ? "global" : state.active;
    const previous = target[key];
    target[key] = { rules: rules.value.trim(), images: draft.images };
    if (!persist()) {
      target[key] = previous;
      return false;
    }
    draft = structuredClone(target[key]);
    dirty = false;
    status.textContent = "Training settings saved.";
    return true;
  }

  async function compress(file) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      throw new Error("Choose a PNG, JPEG, or WebP image up to 8 MB.");
    }
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.6, 0.42, 0.25]) {
        const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        if (data.length <= 90000) return data;
      }
      throw new Error("Crop the reference image to the relevant area and try again.");
    } finally {
      bitmap.close();
    }
  }

  listProjects();
  project.addEventListener("change", () => {
    state.active = project.value;
    persist();
  });
  get("open-training").addEventListener("click", () => {
    status.textContent = "";
    loadScope();
    dialog.showModal();
  });
  rules.addEventListener("input", () => { dirty = true; });
  scope.addEventListener("change", () => {
    if (adding || (dirty && !save())) {
      scope.value = loadedScope;
      return;
    }
    loadScope();
  });
  get("new-training-project").addEventListener("submit", (event) => {
    event.preventDefault();
    if (adding || (dirty && !save())) return;
    const input = get("training-project-name");
    const name = input.value.trim();
    if (!name || Object.hasOwn(state.projects, name) || name === "__proto__") {
      status.textContent = "Enter a new project name.";
      return;
    }
    const previous = state.active;
    state.projects[name] = emptyProfile();
    state.active = name;
    if (!persist()) {
      delete state.projects[name];
      state.active = previous;
      return;
    }
    listProjects();
    input.value = "";
    scope.value = "project";
    loadScope();
    status.textContent = "Project created.";
  });
  const close = () => {
    if (!adding && (!dirty || save())) dialog.close();
  };
  get("save-training").addEventListener("click", () => { if (!adding) save(); });
  get("close-training").addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  imageInput.addEventListener("change", () => {
    const file = imageInput.files[0] ?? null;
    setReferenceFile(file, file?.name);
  });
  dialog.addEventListener("paste", (event) => {
    const item = Array.from(event.clipboardData?.items ?? []).find(
      (item) => item.kind === "file" && item.type.startsWith("image/"),
    );
    const file = item?.getAsFile();
    if (!file) return;
    event.preventDefault();
    if (adding) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setReferenceFile(null);
      imageInput.value = "";
      status.textContent = "Paste a PNG, JPEG, or WebP image up to 8 MB.";
      return;
    }
    imageInput.value = "";
    setReferenceFile(file, "Pasted image ready to add.");
    status.textContent = "";
    imageNote.focus();
  });
  get("training-image-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (adding) return;
    if (draft.images.length >= 5) {
      status.textContent = "Use up to five reference images per scope.";
      return;
    }
    if (!referenceFile) {
      status.textContent = "Choose a file or paste a reference image.";
      return;
    }
    const note = imageNote.value.trim();
    if (!note) return;
    const add = get("add-training-image");
    adding = true;
    add.disabled = true;
    try {
      const data = await compress(referenceFile);
      draft.images.push({ note, data });
      dirty = true;
      renderImages();
      event.target.reset();
      setReferenceFile(null);
      status.textContent = "Image added. Save settings to remember it.";
    } catch (error) {
      status.textContent = error.message || "Could not read the image.";
    } finally {
      adding = false;
      add.disabled = false;
    }
  });

  return {
    preferences: () => ({ global: state.global, project: state.projects[state.active] }),
  };
})();
