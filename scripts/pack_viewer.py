"""Prepare a local viewer bundle or a code-only Pages archive."""
import argparse
import hashlib
import json
import shutil
import struct
import tempfile
import zipfile
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"


def pack_bundle(site, output):
    """Write a small directory of paths and lengths, followed by the uncompressed files."""
    files = sorted(
        path for folder in ("data", "assets") for path in (site / folder).rglob("*")
        if path.is_file() and not path.is_symlink() and not path.name.startswith(".")
    )
    if not (site / "data/build.json").is_file():
        raise ValueError("Run build_site.py first.")
    entries = [(path.relative_to(site).as_posix(), path.stat().st_size) for path in files]
    index = json.dumps(entries, separators=(",", ":")).encode()
    with tempfile.TemporaryDirectory(dir=output.parent) as work:
        temp = Path(work) / "bundle"
        with temp.open("wb") as stream:
            stream.write(struct.pack("<4sI", b"HTV1", len(index)))
            stream.write(index)
            for path, (_, size) in zip(files, entries):
                start = stream.tell()
                with path.open("rb") as source:
                    shutil.copyfileobj(source, stream)
                if stream.tell() - start != size:
                    raise ValueError(f"File changed during packaging: {path}")
        temp.replace(output)


def pack_pages(output):
    """Only ship the frontend. Enforce browser-local resources even on a shared origin."""
    policy = (
        "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src blob: data:; media-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"
    )
    html = (SITE / "index.html").read_text()
    html = html.replace("<head>", f'<head>\n    <meta http-equiv="Content-Security-Policy" content="{policy}" />')
    html = html.replace("<body>", '<body data-source="bundle">')
    # Pages can cache HTML and modules independently. Keep the picker and its handlers
    # on the same release, including the worker and its imports.
    files = sorted([SITE / "style.css", *SITE.glob("*.js")])
    digest = hashlib.sha256()
    for path in files:
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    version = "?v=" + digest.hexdigest()[:12]
    html = html.replace('src="app.js"', f'src="app.js{version}"')
    html = html.replace('href="style.css"', f'href="style.css{version}"')
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("index.html", html)
        archive.writestr(".nojekyll", "")
        for path in files:
            if path.suffix == ".css":
                archive.write(path, path.name)
                continue
            source = path.read_text(encoding="utf-8")
            for module in files:
                if module.suffix == ".js":
                    source = source.replace(f"'./{module.name}'", f"'./{module.name}{version}'")
            archive.writestr(path.name, source)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["bundle", "pages"])
    parser.add_argument("output", type=Path)
    parser.add_argument("--site", type=Path, default=SITE, help="generated site for bundle mode")
    args = parser.parse_args()
    if args.mode == "bundle":
        if args.site.resolve() in args.output.resolve().parents:
            parser.error("Keep the local bundle outside the site directory.")
        pack_bundle(args.site, args.output)
    else:
        pack_pages(args.output)
    print(f"{args.output} ({args.output.stat().st_size:,} bytes)")
