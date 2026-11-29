# Commonplace

Commonplace is a reference library for design projects. Save website and image links with notes and tags so you can find the original sources later.

**[Open the classroom demo](https://shiling-inspiration-studio.netlify.app/)**

## Organize a project

1. Choose **Create a project** and give it a name.
2. Select **Add a reference**, paste a source URL, and enter a title.
3. Choose the project and add a note, tags, or an optional cover image URL.
4. Browse by project, search the collection, or mark a reference as a favorite.

Use the controls on each card to edit, move, or delete a reference. **Backup & import** lets you export and restore your library as JSON.

The classroom demo is a shared workspace. Use sample references for anything you want to try on the live site. Commonplace saves links and notes, and image previews load from their original URLs.

## Run locally

You need Node.js and a MongoDB Atlas database. Copy `.env.example` to `.env`, then enter your own database connection settings. Run `npm ci` and `npm start`, and open [localhost:5174](http://localhost:5174). The frontend uses a Node.js API to read and write records in MongoDB Atlas.
