require("dotenv").config({
  path: require("node:path").join(__dirname, ".env"),
  quiet: true,
});
const http = require("node:http"),
  fs = require("node:fs/promises"),
  path = require("node:path");
const { MongoClient } = require("mongodb");
const { validate, merge } = require("./data.js");
const port = Number(process.env.PORT) || 5174;
let client, db;
const empty = () => ({ version: 1, projects: [], references: [] });
const reply = (res, status, data) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
};
const fault = (message, status = 400) =>
  Object.assign(new Error(message), { status });
async function readBody(req) {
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
const projectDocs = () => db.collection("projects");
const referenceDocs = () => db.collection("references");
const { createDatabase } = require("./lib/database.cjs");
let operations;
const getState = (...args) => operations.getState(...args);
const writeState = (...args) => operations.writeState(...args);
const recordRoute = (...args) => operations.recordRoute(...args);

const allowed = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "data.js",
  "seed.js",
  "mongo-repository.js",
]);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};
const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host;
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(host))
      throw fault("Host not allowed.", 403);
    const url = new URL(req.url, `http://${host}`);
    if (url.pathname.startsWith("/api/")) {
      if (req.method !== "GET" && req.method !== "HEAD") {
        if (req.headers["x-commonplace-client"] !== "1")
          throw fault("Request verification failed.", 403);
        const origin = req.headers.origin;
        if (origin && origin !== `http://${host}`)
          throw fault("Cross-site request rejected.", 403);
      }
      if (url.pathname === "/api/health") {
        await db.command({ ping: 1 });
        return reply(res, 200, {
          storage: "mongodb",
          database: process.env.MONGODB_DB || "commonplace",
        });
      }
      if (url.pathname === "/api/collection") {
        if (req.method === "GET") return reply(res, 200, await getState());
        if (req.method === "PUT") {
          const body = await readBody(req);
          return reply(
            res,
            200,
            await writeState(body.collection, body.revision),
          );
        }
        throw fault("Method not allowed.", 405);
      }
      const record = await recordRoute(req, url);
      if (record) return reply(res, record.status, record.data);
      throw fault("API route not found.", 404);
    }
    if (!["GET", "HEAD"].includes(req.method))
      throw fault("Method not allowed.", 405);
    let name;
    try {
      name =
        decodeURIComponent(url.pathname).replace(/^\//, "") || "index.html";
    } catch {
      throw fault("Invalid path.");
    }
    if (!allowed.has(name) && !/^assets\/[a-z0-9-]+\.svg$/.test(name))
      throw fault("File not found.", 404);
    let file;
    try {
      file = await fs.readFile(path.join(__dirname, name));
    } catch {
      throw fault("File not found.", 404);
    }
    res.writeHead(200, {
      "Content-Type": mime[path.extname(name)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : file);
  } catch (e) {
    if (!e.status) console.error("Request failed:", e.code || e.name);
    reply(res, e.status || 503, {
      error: e.status
        ? e.message
        : "Database request failed. Please retry or check the server.",
    });
  }
});
async function start() {
  if (!process.env.MONGODB_PASSWORD)
    throw fault(
      "Add MONGODB_PASSWORD to the local .env file, save, and restart.",
    );
  client = new MongoClient(process.env.MONGODB_URI, {
    auth: {
      username: process.env.MONGODB_USERNAME,
      password: process.env.MONGODB_PASSWORD,
    },
    authSource: "admin",
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 5,
  });
  await client.connect();
  db = client.db(process.env.MONGODB_DB || "commonplace");
  operations = createDatabase(client, db);
  await db.command({ ping: 1 });
  await projectDocs().createIndex({ id: 1 }, { unique: true });
  await referenceDocs().createIndex({ id: 1 }, { unique: true });
  await referenceDocs().createIndex({ projectId: 1 });
  await db
    .collection("workspace")
    .updateOne(
      { _id: "main" },
      { $setOnInsert: { revision: 0 } },
      { upsert: true },
    );
  server.listen(port, "127.0.0.1", () =>
    console.log(`MongoDB connected. Commonplace: http://localhost:${port}`),
  );
}
server.on("error", () => {
  console.error(
    "Could not start the local server. Check that the port is available.",
  );
  process.exitCode = 1;
});
start().catch(async (e) => {
  console.error(
    e.status
      ? e.message
      : "MongoDB connection failed. Check credentials and Atlas network access.",
  );
  await client?.close().catch(() => {});
  process.exitCode = 1;
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      await client?.close();
      process.exit(0);
    }),
  );
