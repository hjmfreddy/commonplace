import { MongoClient } from "mongodb";
import databaseHelpers from "../../lib/database.cjs";
const { createDatabase, readBody, fault } = databaseHelpers;
const env = (key) => globalThis.Netlify?.env?.get(key) ?? process.env[key];
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
let connection;
async function connect() {
  if (connection) return connection;
  connection = (async () => {
    for (const key of [
      "MONGODB_URI",
      "MONGODB_USERNAME",
      "MONGODB_PASSWORD",
      "MONGODB_DB",
    ])
      if (!env(key)) throw fault("Database setup is incomplete.", 503);
    const client = new MongoClient(env("MONGODB_URI"), {
      auth: {
        username: env("MONGODB_USERNAME"),
        password: env("MONGODB_PASSWORD"),
      },
      authSource: "admin",
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 3,
    });
    try {
      await client.connect();
      const context = env("CONTEXT");
      const databaseName =
        context && context !== "production"
          ? env("MONGODB_DB") + "_preview"
          : env("MONGODB_DB");
      const db = client.db(databaseName);
      await db.collection("projects").createIndex({ id: 1 }, { unique: true });
      await db
        .collection("references")
        .createIndex({ id: 1 }, { unique: true });
      await db.collection("references").createIndex({ projectId: 1 });
      await db
        .collection("workspace")
        .updateOne(
          { _id: "main" },
          { $setOnInsert: { revision: 0 } },
          { upsert: true },
        );
      return { client, db, operations: createDatabase(client, db) };
    } catch (e) {
      await client.close().catch(() => {});
      throw e;
    }
  })().catch((e) => {
    connection = null;
    throw e;
  });
  return connection;
}
export default async function handler(request) {
  try {
    const url = new URL(request.url),
      method = request.method;
    if (method !== "GET" && method !== "HEAD") {
      if (request.headers.get("X-Commonplace-Client") !== "1")
        throw fault("Request verification failed.", 403);
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin)
        throw fault("Cross-site request rejected.", 403);
    }
    const { db, operations } = await connect();
    if (url.pathname === "/api/health") {
      await db.command({ ping: 1 });
      return json({ storage: "mongodb", database: db.databaseName });
    }
    if (url.pathname === "/api/collection") {
      if (method === "GET") return json(await operations.getState());
      if (method === "PUT") {
        const body = await readBody(request);
        return json(
          await operations.writeState(body.collection, body.revision),
        );
      }
      throw fault("Method not allowed.", 405);
    }
    const result = await operations.recordRoute(request, url);
    if (result) return json(result.data, result.status);
    throw fault("API route not found.", 404);
  } catch (error) {
    console.error(
      "API request failed:",
      error.status || error.code || error.name,
    );
    return json(
      {
        error: error.status
          ? error.message
          : "The database is temporarily unavailable. Please try again.",
      },
      error.status || 503,
    );
  }
}
export const config = { path: "/api/*" };
