(function (root) {
  "use strict";
  const KEY = "commonplace.collection.v1";
  const COLORS = [
    "#8c78ba",
    "#c88667",
    "#6f8d9c",
    "#7b976f",
    "#be7e91",
    "#c0a351",
  ];
  const COVERS = [
    "type-study",
    "color-study",
    "objects",
    "editorial",
    "identity",
    "web-layout",
    "image-study",
    "archive",
  ];
  function httpUrl(value) {
    try {
      const u = new URL(value);
      return ["https:", "http:"].includes(u.protocol) &&
        !u.username &&
        !u.password
        ? u.href
        : "";
    } catch {
      return "";
    }
  }
  function cleanText(value, max, required = false) {
    if (
      typeof value !== "string" ||
      value.length > max ||
      (required && !value.trim())
    )
      throw Error("Please check the text fields in this collection.");
    return value.trim();
  }
  function validate(input) {
    if (
      !input ||
      input.version !== 1 ||
      !Array.isArray(input.projects) ||
      !Array.isArray(input.references) ||
      input.projects.length > 200 ||
      input.references.length > 2000
    )
      throw Error("This is not a supported Commonplace backup.");
    const ids = new Set(),
      rids = new Set();
    const validId = (id) =>
      typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
    const projects = input.projects.map((p) => {
      if (
        !validId(p.id) ||
        ids.has(p.id) ||
        !COLORS.includes(p.color) ||
        !Number.isFinite(p.createdAt)
      )
        throw Error("The backup contains an invalid project.");
      ids.add(p.id);
      return {
        id: p.id,
        name: cleanText(p.name, 60, true),
        description: cleanText(p.description, 300),
        color: p.color,
        createdAt: p.createdAt,
      };
    });
    const references = input.references.map((r) => {
      if (
        !validId(r.id) ||
        rids.has(r.id) ||
        !ids.has(r.projectId) ||
        !["website", "image"].includes(r.type) ||
        !httpUrl(r.url) ||
        (r.previewUrl && !httpUrl(r.previewUrl)) ||
        !Array.isArray(r.tags) ||
        r.tags.length > 8 ||
        !Number.isFinite(r.createdAt) ||
        typeof r.favorite !== "boolean"
      )
        throw Error("The backup contains an invalid reference.");
      rids.add(r.id);
      return {
        id: r.id,
        projectId: r.projectId,
        type: r.type,
        title: cleanText(r.title, 120, true),
        url: httpUrl(r.url),
        previewUrl: r.previewUrl ? httpUrl(r.previewUrl) : "",
        notes: cleanText(r.notes, 2000),
        tags: r.tags.map((t) => cleanText(t, 30, true)),
        favorite: r.favorite,
        createdAt: r.createdAt,
        updatedAt: Number.isFinite(r.updatedAt) ? r.updatedAt : r.createdAt,
        ...(COVERS.includes(r.cover) ? { cover: r.cover } : {}),
      };
    });
    return { version: 1, projects, references };
  }
  function merge(current, incoming) {
    const result = structuredClone(current);
    const pids = new Set(result.projects.map((p) => p.id));
    const rids = new Set(result.references.map((r) => r.id));
    for (const p of incoming.projects)
      if (!pids.has(p.id)) {
        result.projects.push(p);
        pids.add(p.id);
      }
    for (const r of incoming.references)
      if (!rids.has(r.id)) {
        result.references.push(r);
        rids.add(r.id);
      }
    return validate(result);
  }
  class Repository {
    constructor(storage) {
      this.storage = storage;
    }
    load(seed) {
      const raw = this.storage.getItem(KEY);
      if (raw === null) {
        const fresh = validate(structuredClone(seed));
        this.save(fresh);
        return fresh;
      }
      return validate(JSON.parse(raw));
    }
    save(state) {
      const valid = validate(state);
      this.storage.setItem(KEY, JSON.stringify(valid));
      return valid;
    }
  }
  const api = { KEY, COLORS, COVERS, httpUrl, validate, merge, Repository };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CommonplaceData = api;
})(typeof window !== "undefined" ? window : globalThis);
