# AGENTS.md

Static Hytale reference viewer. Python `build_site.py` extracts a local `Assets.zip` into gitignored `site/data` and `site/assets`. The browser UI is plain HTML/JS/WebGL under `site/`.

## Commands

```bash
bash scripts/ci.sh                 # syntax, unit tests, fixture build, HTTP smoke
python3 build_site.py              # needs a local Hytale Assets.zip
bash scripts/serve-fixture.sh      # viewer with synthetic fixture data
python3 -m http.server -d site 8000
```

## Rules

- Do not commit `site/data/`, `site/assets/`, or any Hypixel/Hytale game assets.
- Cloud CI cannot read a local `Assets.zip`. Keep tests on the synthetic fixture in `tests/fixture.py`.
- GitHub Actions live in `.github/workflows/ci.yml` and run on pull requests and `main`.
- Do not publish generated assets to GitHub Pages or any public host.
