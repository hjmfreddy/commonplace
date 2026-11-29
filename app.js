"use strict";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const { Repository, httpUrl, validate, merge, COLORS } = CommonplaceData;
let repository;
const clone = (value) => structuredClone(value),
  uid = () =>
    globalThis.crypto?.randomUUID?.() ||
    "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const domain = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Saved link";
  }
};
const date = (value) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
let state,
  view = "all",
  projectId = null,
  type = "all",
  query = "",
  tag = "",
  layout = "grid",
  editing = null,
  editingProject = null,
  detailId = null,
  pendingReference = false,
  undoAction = null,
  toastTimer;
state = { version: 1, projects: [], references: [] };
let ready = false,
  saving = false;
async function initialize() {
  try {
    repository = new MongoRepository();
    state = await repository.load();
    ready = true;
    $("#storageStatus").textContent = "Saved to MongoDB";
    render();
  } catch (error) {
    $("#storageStatus").textContent = "Database not connected";
    notify(
      error.message ||
        "Start the Node server and check the database configuration.",
    );
    render();
    $("#emptyTitle").textContent = "Let's connect your collection.";
    $("#emptyDescription").textContent =
      "Run npm start after configuring the local .env file.";
    $("#emptyAdd").hidden = true;
  }
}

function notify(message, undo = null) {
  clearTimeout(toastTimer);
  $("#toastText").textContent = message;
  undoAction = undo;
  $("#undoButton").hidden = !undo;
  $("#toast").classList.add("visible");
  toastTimer = setTimeout(hideToast, undo ? 12000 : 6000);
}
function hideToast() {
  $("#toast").classList.remove("visible");
  undoAction = null;
}
async function commit(next, message, { undo = false } = {}) {
  if (!ready) {
    notify("The database is not connected yet.");
    return false;
  }
  if (saving) {
    notify("A save is in progress. Please wait.");
    return false;
  }
  const before = clone(state);
  saving = true;
  document.body.setAttribute("aria-busy", "true");
  try {
    state = await repository.save(next);
    $("#storageStatus").textContent = "Saved to MongoDB";
    render();
    if (message)
      notify(
        message,
        undo
          ? async () => {
              if (saving) return;
              saving = true;
              try {
                state = await repository.save(before);
                render();
                notify("Restored to your collection.");
              } finally {
                saving = false;
              }
            }
          : null,
      );
    return true;
  } catch (error) {
    notify(error.message || "Could not save to MongoDB. Please try again.");
    return false;
  } finally {
    saving = false;
    document.body.removeAttribute("aria-busy");
  }
}

function projectFor(id) {
  return state.projects.find((p) => p.id === id);
}
function coverMarkup(r, detail = false) {
  const src = r.cover
    ? `assets/${r.cover}.svg`
    : r.type === "image"
      ? r.url
      : r.previewUrl;
  const p = projectFor(r.projectId);
  const fallback = `<div class="cover-fallback" style="--cover:${p?.color || "#8c78ba"}35"><span class="cover-host">${esc(domain(r.url))}</span><span class="cover-title">${esc(r.title)}</span></div>`;
  return src
    ? `<img src="${esc(src)}" alt="${esc(r.title)}" referrerpolicy="no-referrer" ${detail ? "" : 'loading="lazy"'}>${detail ? "" : `<template>${fallback}</template>`}`
    : fallback;
}
function filtered() {
  return state.references
    .filter(
      (r) =>
        (view !== "favorites" || r.favorite) &&
        (!projectId || r.projectId === projectId) &&
        (type === "all" || r.type === type) &&
        (!tag || r.tags.includes(tag)) &&
        (!query ||
          [
            r.title,
            r.notes,
            r.url,
            ...r.tags,
            projectFor(r.projectId)?.name || "",
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)),
    )
    .sort((a, b) =>
      $("#sort").value === "az"
        ? a.title.localeCompare(b.title)
        : $("#sort").value === "oldest"
          ? a.createdAt - b.createdAt
          : b.createdAt - a.createdAt,
    );
}
function render() {
  if (projectId && !projectFor(projectId)) {
    projectId = null;
    view = "all";
  }
  const p = projectFor(projectId),
    items = filtered();
  $("#allCount").textContent = state.references.length;
  $("#favoriteCount").textContent = state.references.filter(
    (r) => r.favorite,
  ).length;
  $("#projectNav").innerHTML = state.projects
    .map(
      (p) =>
        `<button class="nav-item ${p.id === projectId ? "active" : ""}" data-project="${esc(p.id)}" ${p.id === projectId ? 'aria-current="page"' : ""}><span class="project-dot" style="background:${p.color}"></span><span class="project-name">${esc(p.name)}</span><span class="nav-number">${state.references.filter((r) => r.projectId === p.id).length}</span></button>`,
    )
    .join("");
  $$("[data-view]").forEach((b) => {
    b.classList.toggle("active", !projectId && b.dataset.view === view);
    if (!projectId && b.dataset.view === view)
      b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $("#breadcrumb").textContent = p
    ? p.name
    : view === "favorites"
      ? "Favorites"
      : "All references";
  $("#editProject").hidden = !p;
  if (p) {
    $("#pageTitle").textContent = p.name;
    $("#pageDescription").textContent =
      p.description || "A space for the references that shape this project.";
    $("#collectionTitle").textContent = "Project references";
  } else if (view === "favorites") {
    $("#pageTitle").innerHTML = "The ones<br><em>you come back to.</em>";
    $("#pageDescription").textContent =
      "A smaller collection of your biggest sparks.\nKeep your best references close.";
    $("#collectionTitle").textContent = "Your favorites";
  } else {
    $("#pageTitle").innerHTML = "Keep what<br><em>moves you.</em>";
    $("#pageDescription").textContent =
      "The links, images, and little discoveries\nthat might become something bigger.";
    $("#collectionTitle").textContent = "The collection";
  }
  $("#resultCount").textContent = items.length;
  $("#gallery").className = "gallery" + (layout === "list" ? " list" : "");
  $("#gallery").innerHTML = items
    .map((r) => {
      const p = projectFor(r.projectId);
      return `<article class="card"><button class="icon-button favorite-button" data-favorite="${esc(r.id)}" aria-label="${r.favorite ? "Remove from" : "Add to"} favorites: ${esc(r.title)}" aria-pressed="${r.favorite}">${icon("star")}</button><button class="card-cover" data-detail="${esc(r.id)}" aria-label="View ${esc(r.title)}">${coverMarkup(r)}<span class="kind-badge">${icon(r.type === "image" ? "image" : "link")}${r.type === "image" ? "IMAGE LINK" : "WEBSITE"}</span></button><div class="card-info"><h3 class="card-title"><button data-detail="${esc(r.id)}">${esc(r.title)}</button></h3><div class="card-domain">${icon("link")}${esc(domain(r.url))}</div>${r.notes ? `<p class="card-note">${esc(r.notes)}</p>` : ""}<div class="tags">${r.tags
        .slice(0, 3)
        .map(
          (t) => `<button class="tag" data-tag="${esc(t)}">${esc(t)}</button>`,
        )
        .join(
          "",
        )}</div><div class="card-bottom"><button class="project-chip" data-project="${esc(p.id)}"><i style="background:${p.color}"></i><span>${esc(p.name)}</span></button><span class="card-date">${date(r.createdAt)}</span></div></div></article>`;
    })
    .join("");
  $("#gallery")
    .querySelectorAll("img")
    .forEach((img) =>
      img.addEventListener(
        "error",
        () => {
          const template = img.nextElementSibling;
          if (template?.tagName === "TEMPLATE")
            img.replaceWith(template.content.cloneNode(true));
          else img.hidden = true;
        },
        { once: true },
      ),
    );
  $("#activeTag").hidden = !tag;
  if (tag)
    $("#activeTag").innerHTML =
      `Tagged “${esc(tag)}” <button id="removeTag">Clear tag</button>`;
  $("#empty").hidden = items.length > 0;
  const searching = !!(query || tag || type !== "all");
  $("#emptyTitle").textContent = searching
    ? "No matches. New possibilities."
    : view === "favorites"
      ? "Your favorites start with a star."
      : "Leave room for a good idea.";
  $("#emptyDescription").textContent = searching
    ? "Try another keyword or give your filters a little room."
    : view === "favorites"
      ? "Star a reference to keep it close at hand."
      : "Save a link, add a thought, and give it a home.";
  $("#emptyAdd").hidden = searching || view === "favorites";
  $("#clearFilters").hidden = !searching;
}
function navigate(nextView = "all", id = null) {
  view = nextView;
  projectId = id;
  tag = "";
  query = "";
  $("#search").value = "";
  type = "all";
  syncFilters();
  render();
  closeNavigation();
}
function syncFilters() {
  $$("[data-type]").forEach((b) => {
    const active = b.dataset.type === type;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", active);
  });
}
function closeNavigation() {
  $("#sidebar").classList.remove("open");
  $("#mobileScrim").hidden = true;
  $("#menuButton").setAttribute("aria-expanded", "false");
}
function openReference(id = null) {
  if (!ready) {
    notify("The database is not connected yet.");
    return;
  }
  if (!state.projects.length) {
    pendingReference = true;
    openProject();
    notify("Create a project to give your first reference a home.");
    return;
  }
  editing = id;
  const r = state.references.find((r) => r.id === id),
    f = $("#referenceForm");
  f.reset();
  $("#referenceHeading").textContent = r
    ? "A second look."
    : "A new reference.";
  $("#referenceError").textContent = "";
  f.elements.projectId.innerHTML = state.projects
    .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
    .join("");
  f.elements.projectId.value =
    r?.projectId || projectId || state.projects[0].id;
  f.elements.type.value = r?.type || "website";
  f.elements.url.value = r?.url || "";
  f.elements.title.value = r?.title || "";
  f.elements.previewUrl.value = r?.previewUrl || "";
  f.elements.notes.value = r?.notes || "";
  f.elements.tags.value = r?.tags.join(", ") || "";
  f.elements.favorite.checked = r?.favorite || false;
  syncType(false);
  $("#referenceDialog").showModal();
  f.elements.url.focus();
}
function syncType(preview = true) {
  const image = $("#referenceForm").elements.type.value === "image";
  $("#previewField").hidden = image;
  $("#urlHint").textContent = image
    ? "A direct image address, not a webpage containing an image."
    : "The original page you want to come back to.";
  if (preview) updatePreview();
  else $("#linkPreview").hidden = true;
}
function updatePreview() {
  const f = $("#referenceForm").elements,
    url = httpUrl(f.type.value === "image" ? f.url.value : f.previewUrl.value);
  $("#linkPreview").hidden = !url;
  $("#linkPreview").classList.remove("failed");
  if (url) $("#linkPreviewImage").src = url;
  else $("#linkPreviewImage").removeAttribute("src");
}
$("#linkPreviewImage").addEventListener("error", () =>
  $("#linkPreview").classList.add("failed"),
);
function openProject(id = null) {
  if (!ready) {
    notify("The database is not connected yet.");
    return;
  }
  editingProject = id;
  const p = projectFor(id),
    f = $("#projectForm");
  f.reset();
  f.elements.name.value = p?.name || "";
  f.elements.description.value = p?.description || "";
  $("#projectHeading").textContent = p
    ? "Make it your own."
    : "Start a project.";
  $("#projectError").textContent = "";
  $("#deleteProject").hidden = !p;
  $("#projectColors").innerHTML = COLORS.map(
    (c, i) =>
      `<label class="color-option" style="--swatch:${c}"><input type="radio" name="color" value="${c}" aria-label="${["Lavender", "Terracotta", "Slate blue", "Sage", "Rose", "Ochre"][i]}" ${c === (p?.color || COLORS[0]) ? "checked" : ""}><span></span></label>`,
  ).join("");
  $("#projectDialog").showModal();
  f.elements.name.focus();
}
function showDetail(id) {
  const r = state.references.find((r) => r.id === id);
  if (!r) return;
  detailId = id;
  $("#detailVisual").innerHTML = coverMarkup(r, true);
  const img = $("#detailVisual img");
  if (img)
    img.onerror = () => {
      $("#detailVisual").innerHTML =
        `<div class="cover-fallback"><span class="cover-host">Image unavailable</span><span class="cover-title">The idea is still here.</span></div>`;
    };
  $("#detailMeta").textContent =
    `${projectFor(r.projectId).name} · ${r.type === "image" ? "Image link" : "Website"}`;
  $("#detailTitle").textContent = r.title;
  $("#detailNotes").textContent =
    r.notes || "No note yet. Add one to remember what caught your eye.";
  $("#detailTags").innerHTML = r.tags
    .map((t) => `<span class="tag">${esc(t)}</span>`)
    .join("");
  $("#detailUrl").textContent = r.url;
  $("#detailUrl").href = r.url;
  $("#openSource").href = r.url;
  $("#detailDialog").showModal();
}
$("#referenceForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements,
    url = httpUrl(f.url.value),
    previewUrl =
      f.type.value === "website" && f.previewUrl.value.trim()
        ? httpUrl(f.previewUrl.value)
        : "";
  if (
    !url ||
    (f.type.value === "website" && f.previewUrl.value.trim() && !previewUrl)
  ) {
    $("#referenceError").textContent =
      "Use a valid http:// or https:// URL without embedded login details.";
    return;
  }
  const title = f.title.value.trim();
  if (!title) {
    $("#referenceError").textContent = "Give your reference a title.";
    return;
  }
  const tags = [
    ...new Set(
      f.tags.value
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (tags.length > 8 || tags.some((t) => t.length > 30)) {
    $("#referenceError").textContent =
      "Use up to 8 tags, with no more than 30 characters each.";
    return;
  }
  const original = state.references.find((r) => r.id === editing);
  const r = {
    id: editing || uid(),
    projectId: f.projectId.value,
    type: f.type.value,
    title,
    url,
    previewUrl,
    notes: f.notes.value.trim(),
    tags,
    favorite: f.favorite.checked,
    createdAt: original?.createdAt || Date.now(),
    updatedAt: Date.now(),
    ...(original?.cover &&
    original.url === url &&
    original.previewUrl === previewUrl &&
    original.type === f.type.value
      ? { cover: original.cover }
      : {}),
  };
  const next = clone(state);
  if (editing)
    next.references = next.references.map((x) => (x.id === editing ? r : x));
  else next.references.unshift(r);
  if (
    await commit(next, editing ? "Reference updated." : "A good find, kept.")
  ) {
    $("#referenceDialog").close();
    if (
      (projectId && projectId !== r.projectId) ||
      (type !== "all" && type !== r.type) ||
      (view === "favorites" && !r.favorite)
    )
      navigate("all", r.projectId);
    else {
      query = "";
      tag = "";
      $("#search").value = "";
      render();
    }
  }
});
$("#projectForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.currentTarget.elements,
    name = f.name.value.trim();
  if (!name) {
    $("#projectError").textContent = "Give your project a name.";
    return;
  }
  const next = clone(state),
    id = editingProject || uid(),
    p = {
      id,
      name,
      description: f.description.value.trim(),
      color: f.color.value,
      createdAt: projectFor(id)?.createdAt || Date.now(),
    };
  if (editingProject)
    next.projects = next.projects.map((x) => (x.id === id ? p : x));
  else next.projects.push(p);
  if (
    await commit(
      next,
      editingProject ? "Project updated." : "A new space to explore.",
    )
  ) {
    $("#projectDialog").close();
    navigate("all", id);
    if (pendingReference) {
      pendingReference = false;
      openReference();
    }
  }
});
async function toggleFavorite(id) {
  const next = clone(state),
    r = next.references.find((r) => r.id === id);
  r.favorite = !r.favorite;
  await commit(
    next,
    r.favorite ? "Added to Favorites." : "Removed from Favorites.",
  );
}
$("#gallery").addEventListener("click", (e) => {
  const fav = e.target.closest("[data-favorite]"),
    detail = e.target.closest("[data-detail]"),
    p = e.target.closest("[data-project]"),
    t = e.target.closest("[data-tag]");
  if (fav) toggleFavorite(fav.dataset.favorite);
  else if (detail) showDetail(detail.dataset.detail);
  else if (p) navigate("all", p.dataset.project);
  else if (t) {
    tag = t.dataset.tag;
    render();
  }
});
$("#projectNav").addEventListener("click", (e) => {
  const b = e.target.closest("[data-project]");
  if (b) navigate("all", b.dataset.project);
});
$$("[data-view]").forEach((b) => (b.onclick = () => navigate(b.dataset.view)));
$("#home").onclick = (e) => {
  e.preventDefault();
  navigate();
};
$$("[data-type]").forEach(
  (b) =>
    (b.onclick = () => {
      type = b.dataset.type;
      syncFilters();
      render();
    }),
);
$("#search").oninput = (e) => {
  query = e.target.value.trim().toLowerCase();
  render();
};
$("#sort").onchange = render;
$("#activeTag").onclick = (e) => {
  if (e.target.closest("button")) {
    tag = "";
    render();
  }
};
$("#clearFilters").onclick = () => {
  query = "";
  tag = "";
  type = "all";
  $("#search").value = "";
  syncFilters();
  render();
};
function setLayout(value) {
  layout = value;
  $("#gridView").classList.toggle("active", value === "grid");
  $("#gridView").setAttribute("aria-pressed", value === "grid");
  $("#listView").classList.toggle("active", value === "list");
  $("#listView").setAttribute("aria-pressed", value === "list");
  render();
}
$("#gridView").onclick = () => setLayout("grid");
$("#listView").onclick = () => setLayout("list");
$("#addReference").onclick = $("#emptyAdd").onclick = () => openReference();
$("#newProject").onclick = $("#newProjectText").onclick = () => {
  pendingReference = false;
  openProject();
};
$("#editProject").onclick = () => openProject(projectId);
$("#editReference").onclick = () => {
  $("#detailDialog").close();
  openReference(detailId);
};
$("#deleteReference").onclick = async () => {
  const next = clone(state);
  next.references = next.references.filter((r) => r.id !== detailId);
  if (await commit(next, "Reference removed.", { undo: true }))
    $("#detailDialog").close();
};
$("#deleteProject").onclick = () => {
  const p = projectFor(editingProject),
    count = state.references.filter((r) => r.projectId === p.id).length;
  $("#confirmTitle").textContent = `Delete “${p.name}”?`;
  $("#confirmDescription").textContent =
    `This removes the project and its ${count} reference${count === 1 ? "" : "s"} from your collection. You can undo immediately afterwards.`;
  $("#confirmDialog").showModal();
};
$("#cancelConfirm").onclick = () => $("#confirmDialog").close();
$("#acceptConfirm").onclick = async () => {
  const next = clone(state);
  next.projects = next.projects.filter((p) => p.id !== editingProject);
  next.references = next.references.filter(
    (r) => r.projectId !== editingProject,
  );
  if (await commit(next, "Project and references removed.", { undo: true })) {
    $("#confirmDialog").close();
    $("#projectDialog").close();
  }
};
$$("[data-close]").forEach(
  (b) => (b.onclick = () => b.closest("dialog").close()),
);
$$("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        d.close();
    }
  }),
);
$("#referenceForm").elements.type.forEach(
  (input) => (input.onchange = () => syncType()),
);
$("#referenceForm").elements.url.onblur = () => {
  const f = $("#referenceForm").elements,
    u = httpUrl(f.url.value);
  if (!editing && /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(u)) {
    f.type.value = "image";
    syncType();
  } else updatePreview();
};
$("#referenceForm").elements.previewUrl.onblur = updatePreview;
$("#backup").onclick = () => {
  $("#backupMessage").textContent = "";
  $("#backupDialog").showModal();
};
$("#about").onclick = $("#helpShortcut").onclick = () =>
  $("#aboutDialog").showModal();
$("#menuButton").onclick = () => {
  $("#sidebar").classList.add("open");
  $("#mobileScrim").hidden = false;
  $("#menuButton").setAttribute("aria-expanded", "true");
};
$("#mobileScrim").onclick = closeNavigation;
$("#undoButton").onclick = async () => {
  const action = undoAction;
  hideToast();
  if (action)
    try {
      await action();
    } catch {
      notify("Could not restore. Check the database connection.");
    }
};
$("#dismissToast").onclick = hideToast;
$("#exportBackup").onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    }),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = `commonplace-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("#backupMessage").textContent = "Backup exported. Keep it somewhere safe.";
};
$("#importBackup").onclick = () => $("#importFile").click();
$("#importFile").onchange = async (e) => {
  const file = e.target.files[0];
  try {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024)
      throw Error("Choose a Commonplace JSON backup smaller than 3 MB.");
    const incoming = validate(JSON.parse(await file.text())),
      next = merge(state, incoming),
      added = next.references.length - state.references.length;
    if (
      await commit(
        next,
        `Imported ${added} new reference${added === 1 ? "" : "s"}.`,
        { undo: true },
      )
    ) {
      $("#backupMessage").textContent =
        `Collection merged: ${added} new references. Existing items were kept.`;
    }
  } catch (error) {
    $("#backupMessage").textContent =
      error instanceof SyntaxError
        ? "This file is not valid JSON. Please choose a Commonplace backup."
        : error.message;
  } finally {
    e.target.value = "";
  }
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeNavigation();
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest("input,textarea,select,[contenteditable]") ||
    $("dialog[open]")
  )
    return;
  if (e.key === "/") {
    e.preventDefault();
    $("#search").focus();
  } else if (e.key.toLowerCase() === "n") {
    e.preventDefault();
    openReference();
  }
});
render();
initialize();
