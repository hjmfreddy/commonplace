const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, ".."),
  dest = path.join(root, "dist");
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const file of [
  "index.html",
  "styles.css",
  "app.js",
  "data.js",
  "seed.js",
  "mongo-repository.js",
])
  fs.copyFileSync(path.join(root, file), path.join(dest, file));
fs.cpSync(path.join(root, "assets"), path.join(dest, "assets"), {
  recursive: true,
});
let html = fs.readFileSync(path.join(dest, "index.html"), "utf8");
html = html
  .replace(
    "YOUR PERSONAL CREATIVE ARCHIVE",
    "CLASSROOM DEMO · SHARED WORKSPACE",
  )
  .replace("Personal workspace", "Demo workspace");
html = html
  .replace("The backend runs on this computer.", "The backend runs on Netlify.")
  .replace(
    "Database credentials stay in the local .env file and are never sent to the browser.",
    "Database credentials are stored in server environment variables and are never sent to the browser.",
  );
html = html.replace(
  /Database credentials stay in the\s+local \.env file and are never sent to the browser\./g,
  "Database credentials stay in server environment variables and are never sent to the browser.",
);
fs.writeFileSync(path.join(dest, "index.html"), html);
let app = fs
  .readFileSync(path.join(dest, "app.js"), "utf8")
  .replace(
    "Run npm start after configuring the local .env file.",
    "Please try again shortly. The online database may still be starting.",
  );
fs.writeFileSync(path.join(dest, "app.js"), app);
console.log(
  "Built dist: frontend assets only. No credentials or server files.",
);
