const { validate } = require("../data.js");
const fault = (message, status = 400) =>
  Object.assign(new Error(message), { status });
async function readBody(req) {
  if (typeof req.text === "function") {
    const text = await req.text();
    if (Buffer.byteLength(text) > 3 * 1024 * 1024)
      throw fault("Collection is too large.", 413);
    try {
      return JSON.parse(text);
    } catch {
      throw fault("Invalid JSON request.");
    }
  }
  let n = 0,
    parts = [];
  for await (const part of req) {
    n += part.length;
    if (n > 3 * 1024 * 1024) throw fault("Collection is too large.", 413);
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString());
  } catch {
    throw fault("Invalid JSON request.");
  }
}
function createDatabase(client, db) {
  const projectDocs = () => db.collection("projects");
  const referenceDocs = () => db.collection("references");
  async function getState(session) {
    const opts = { projection: { _id: 0 }, ...(session ? { session } : {}) };
    const meta = await db
      .collection("workspace")
      .findOne({ _id: "main" }, session ? { session } : {});
    return {
      collection: {
        version: 1,
        projects: await projectDocs().find({}, opts).toArray(),
        references: await referenceDocs().find({}, opts).toArray(),
      },
      revision: meta.revision,
    };
  }
  async function writeState(collection, revision) {
    let next;
    try {
      next = validate(collection);
    } catch (e) {
      throw fault(e.message);
    }
    if (!Number.isSafeInteger(revision) || revision < 0)
      throw fault("Missing workspace revision.");
    const session = client.startSession();
    try {
      await session.withTransaction(
        async () => {
          const lock = await db
            .collection("workspace")
            .updateOne(
              { _id: "main", revision },
              { $inc: { revision: 1 } },
              { session },
            );
          if (lock.matchedCount !== 1)
            throw fault(
              "This collection changed in another tab. Reload before trying again.",
              409,
            );
          for (const [name, records] of [
            ["projects", next.projects],
            ["references", next.references],
          ]) {
            const col = db.collection(name),
              ids = records.map((r) => r.id);
            await col.deleteMany({ id: { $nin: ids } }, { session });
            if (records.length)
              await col.bulkWrite(
                records.map((r) => ({
                  replaceOne: {
                    filter: { id: r.id },
                    replacement: r,
                    upsert: true,
                  },
                })),
                { session },
              );
          }
        },
        { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
      );
      return { collection: next, revision: revision + 1 };
    } finally {
      await session.endSession();
    }
  }
  async function recordRoute(req, url) {
    const match = url.pathname.match(
      /^\/api\/(projects|references)(?:\/([a-zA-Z0-9_-]{1,100}))?$/,
    );
    if (!match) return null;
    const [, kind, id] = match,
      current = await getState();
    if (req.method === "GET") {
      if (!id) return { status: 200, data: current.collection[kind] };
      const item = current.collection[kind].find((r) => r.id === id);
      if (!item) throw fault("Record not found.", 404);
      return { status: 200, data: item };
    }
    const body = req.method === "DELETE" ? {} : await readBody(req);
    const revision =
      req.method === "DELETE"
        ? Number(
            req.headers.get
              ? req.headers.get("x-workspace-revision")
              : req.headers["x-workspace-revision"],
          )
        : body.revision;
    if (!Number.isSafeInteger(revision) || revision !== current.revision)
      throw fault("Collection changed. Reload before saving.", 409);
    let next = structuredClone(current.collection),
      item = body.item;
    if (req.method === "POST" && !id) {
      if (!item || next[kind].some((r) => r.id === item.id))
        throw fault("Duplicate or missing record.");
      next[kind].push(item);
    } else if (req.method === "PUT" && id) {
      if (!next[kind].some((r) => r.id === id))
        throw fault("Record not found.", 404);
      if (item?.id !== id) throw fault("Record id cannot change.");
      next[kind] = next[kind].map((r) => (r.id === id ? item : r));
    } else if (req.method === "DELETE" && id) {
      if (!next[kind].some((r) => r.id === id))
        throw fault("Record not found.", 404);
      next[kind] = next[kind].filter((r) => r.id !== id);
      if (kind === "projects")
        next.references = next.references.filter((r) => r.projectId !== id);
    } else throw fault("Method not allowed.", 405);
    return {
      status: req.method === "POST" ? 201 : 200,
      data: await writeState(next, revision),
    };
  }
  return { getState, writeState, recordRoute };
}
module.exports = { createDatabase, readBody, fault };
