# Put Kanoon Code on GitHub Pages

This folder is the whole site: `index.html`, `app.js`, `.nojekyll` and `data/` (about 115 MB, 63 files, the largest 4.2 MB).
That is well inside the GitHub Pages limits of 1 GB per site and 100 MB per file.

## Steps
1. Copy everything in this folder, including the hidden `.nojekyll` file, into the root of your `kanooncode` repo.
   You can also put it in a `docs/` folder instead.
2. Commit and push:
   ```
   git add -A
   git commit -m "Add Kanoon Code site"
   git push
   ```
3. On GitHub, open the repo, then go to Settings, then Pages. Under "Build and deployment" choose
   "Deploy from a branch", pick `main` and `/ (root)` (or `/docs`), and save.
4. The site appears at https://<your-github-username>.github.io/kanooncode/ after a minute or two.

## Good to know
- Your repo is private. GitHub Pages on a private repo needs a paid plan (GitHub Pro or higher).
  On a free plan, make the repo public first. The data is all public government text.
- The data files are gzipped JSON (`.json.gz`). The page unzips them in the browser, so no build step or server is needed.
- To refresh the data, rerun the scripts in `kanooncode-dataset/v1/scripts/` (`harvest2.py`, `harvest_bundles.py`,
  `harvest_text.py`, `build_all.py`), then gzip the JSON files in the web data folder into `data/`.
