# Put Kanoon Code on GitHub Pages

This folder is the whole site: `index.html`, `app.js`, `chat.js`, `.nojekyll` and `data/` (about 205 MB; the largest file is the 19 MB search index shard).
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

## Ask AI
- `data/vec/` holds the search index: one 384-number fingerprint per section from the open `bge-small-en-v1.5` model, stored as int8 (`vec-*.bin`), plus `meta.json` that maps each fingerprint to its law and section.
- No AI model is stored in this repo. The search model (`Xenova/bge-small-en-v1.5`) and the chat models (WebLLM: Qwen, Llama, Gemma) download from Hugging Face in the visitor's browser on first use and are cached there. Chrome's built-in model is also offered.
- Rebuild the index after a data refresh with `scripts/embed.py` (about 70 minutes on 4 CPU cores).

## Bills (sansad.in)
- `data/bills.json.gz` lists every bill introduced in Parliament since 1952, from the Lok Sabha and Rajya Sabha bill lists on sansad.in (Government).
- Refresh: `scripts/harvest_bills.py` (saves the raw JSON pages to `raw/bills/`; delete them first to fetch fresh), then `scripts/bills_build.py`, then `scripts/citations_build.py`. Run them after `past_laws_build.py`.
- The raw pages from each harvest are kept in `history/raw_sansad_bills_<date>.tar.gz`.
- State legislature bills are not included yet: the state e-Vidhan (NeVA) bill pages redirect automated visitors to the NeVA home page.

## Old law to new law
- `mapsearch.js` holds the search rules, including the list of everyday words (`TOPICS`) and the sections they point to. Test with `node --test scripts/mapsearch.test.mjs`.
- `data/mapping.json.gz` is built from the three BPR&D PDFs: `scripts/parse_mapping.py <pdf folder> data/mapping.json.gz`, then `scripts/mapping_dropped.py data/mapping.json.gz data/text/central-old.json.gz`.
