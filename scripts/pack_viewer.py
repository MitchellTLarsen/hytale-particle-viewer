"""Prepare a local viewer bundle or a code-only Pages archive."""
import argparse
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
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("index.html", html)
        archive.writestr(".nojekyll", "")
        for path in sorted([SITE / "style.css", *SITE.glob("*.js")]):
            archive.write(path, path.name)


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
