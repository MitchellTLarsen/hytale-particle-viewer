"""CI-safe tests for the viewer build. These never read a real Hytale install."""
from __future__ import annotations

import hashlib
import json
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT / "scripts"))

from fixture import write_fixture_zip  # noqa: E402
from pack_viewer import pack_bundle, pack_pages  # noqa: E402


class BuildSiteFixtureTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.assets = write_fixture_zip(self.work / "Assets.zip")
        self.site = self.work / "site"
        self.site.mkdir()

    def build(self, *extra):
        result = subprocess.run(
            [
                sys.executable,
                str(ROOT / "build_site.py"),
                "--assets",
                str(self.assets),
                "--out",
                str(self.site),
                *extra,
            ],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result

    def read_json(self, name):
        return json.loads((self.site / "data" / name).read_text())

    def test_fixture_build_writes_every_tab_index(self):
        result = self.build()
        self.assertIn("1 systems, 1 spawners, 1 sound events", result.stdout)

        particles = self.read_json("particles.json")
        self.assertEqual(particles["systems"][0]["id"], "Spark")
        self.assertEqual(particles["spawners"][0]["id"], "Spark")
        self.assertEqual(particles["problems"], [])

        self.assertEqual(self.read_json("sounds.json")["sounds"][0]["id"], "Click")
        screen = self.read_json("screen.json")
        self.assertEqual(screen["camera"][0]["id"], "Bump")
        self.assertEqual(screen["overlays"][0]["id"], "Fire")
        self.assertEqual(self.read_json("models.json")["models"][0]["path"], "Models/Fixture/Cube")
        self.assertEqual(self.read_json("prefabs.json")["prefabs"][0]["path"], "Fixture/Pad")
        self.assertTrue((self.site / "data" / "prefabs" / "Fixture" / "Pad.json").is_file())
        self.assertTrue((self.site / "assets" / "Particles" / "Textures" / "spark.png").is_file())
        self.assertTrue((self.site / "assets" / "Sounds" / "click.ogg").is_file())
        self.assertTrue((self.site / "data" / "json" / "Server" / "Item" / "Items" / "Fixture_Block.json").is_file())

        assets = self.read_json("assets.json")
        self.assertIn("Server/Item/Items/Fixture_Block.json", assets["assets"])
        self.assertEqual(assets["icons"]["Server/Item/Items/Fixture_Block.json"], "Models/Fixture/Cube.png")

        search = self.read_json("search.json")
        self.assertTrue(any("Models/Fixture/Cube.png" in entry[1] for entry in search["entries"]))

    def test_no_sounds_and_no_prefabs_skip_heavy_output(self):
        self.build("--game-version", "1.0")
        self.assertEqual(self.read_json("build.json")["sha256"], hashlib.sha256(self.assets.read_bytes()).hexdigest())
        self.build("--no-sounds", "--no-prefabs")
        report = self.read_json("build.json")
        self.assertEqual(report["previous"]["version"], "1.0")
        self.assertEqual(report["delta"]["prefabs"], -1)
        self.assertFalse(report["soundsCopied"])
        self.assertFalse((self.site / "data/prefabs/Fixture/Pad.json").exists())
        self.assertFalse((self.site / "assets" / "Sounds" / "click.ogg").exists())
        self.assertEqual(self.read_json("prefabs.json")["prefabs"], [])
        self.assertEqual(self.read_json("sounds.json")["sounds"][0]["id"], "Click")

    def test_unnamed_volumes_have_distinct_paths(self):
        path = "Server/Instances/Fixture/resources/TriggerVolumeData.json"
        with zipfile.ZipFile(self.assets, "a") as archive:
            archive.writestr(path, json.dumps({"Volumes": {"first": {}, "second": {}, "third": {"Name": "Exit"}}}))
        self.build()
        paths = self.read_json("assets.json")["assets"]
        self.assertEqual([p for p in paths if p.startswith(path)], [f"{path}#first", f"{path}#second", f"{path}#Exit"])

    def test_release_markers_survive_patches_and_reset_at_major_update(self):
        self.build("--game-version", "0.8.1")
        self.assertEqual(self.read_json("releases.json")["added"], {})
        with zipfile.ZipFile(self.assets, "a") as archive:
            archive.writestr("Server/Particles/Fixture/Flame.particlesystem", "{}")
            archive.writestr("Server/Prefabs/Fixture/Tower.prefab.json", "{}")
        self.build("--game-version", "0.8.2")
        self.build("--game-version", "0.8.2", "--no-prefabs")
        with zipfile.ZipFile(self.assets, "a") as archive:
            archive.writestr("Server/Audio/SoundEvents/Fixture/Ring.json", "{}")
        self.build("--game-version", "0.8.3")
        self.assertEqual(self.read_json("releases.json")["added"], {
            "particles": {"Fixture/Flame": "0.8.2"},
            "prefabs": {"Fixture/Tower": "0.8.2"},
            "sounds": {"Fixture/Ring": "0.8.3"},
            "assets": {"Server/Audio/SoundEvents/Fixture/Ring.json": "0.8.3"},
        })
        with zipfile.ZipFile(self.assets, "a") as archive:
            archive.writestr("Server/Item/Items/New.json", "{}")
        self.build("--game-version", "0.9.0")
        self.assertEqual(self.read_json("releases.json")["added"], {
            "assets": {"Server/Item/Items/New.json": "0.9.0"},
        })

    def test_unknown_spawner_is_reported(self):
        broken = self.work / "broken.zip"
        with zipfile.ZipFile(self.assets) as source, zipfile.ZipFile(broken, "w") as dest:
            for info in source.infolist():
                data = source.read(info.filename)
                if info.filename.endswith(".particlesystem"):
                    data = json.dumps({"Spawners": [{"SpawnerId": "Missing"}]}).encode()
                dest.writestr(info.filename, data)
        self.assets = broken
        result = self.build()
        self.assertIn("unknown SpawnerId", result.stdout)
        self.assertTrue(self.read_json("particles.json")["problems"])

    def test_bundle_has_exact_file_ranges(self):
        self.build()
        bundle = self.work / "local.htviewer"
        pack_bundle(self.site, bundle)
        with bundle.open("rb") as stream:
            magic, length = struct.unpack("<4sI", stream.read(8))
            self.assertEqual(magic, b"HTV1")
            entries = json.loads(stream.read(length))
            self.assertIn("data/build.json", [name for name, _ in entries])
            for name, size in entries:
                self.assertEqual(stream.read(size), (self.site / name).read_bytes())
            self.assertEqual(stream.read(), b"")

    def test_browser_import_matches_fixture_indexes(self):
        self.build()
        archive = self.work / "compressed.zip"
        with zipfile.ZipFile(self.assets) as original, zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as dest:
            for name in original.namelist():
                dest.writestr(name, original.read(name))
        script = """
            import assert from 'node:assert/strict';
            import { openAsBlob, readFileSync } from 'node:fs';
            import { readDirectory, readMember } from './site/archive.js';
            import { buildIndexes, convertPrefab } from './site/archive-index.js';
            import { releaseHistory } from './site/folder.js';
            const [archive, data] = process.argv.slice(1);
            const file = await openAsBlob(archive);
            const { entries } = await readDirectory(file);
            const indexes = await buildIndexes(file, entries);
            const read = name => JSON.parse(readFileSync(data + '/' + name + '.json'));
            for (const name of ['particles', 'sounds', 'screen', 'models', 'assets', 'references', 'search']) {
                assert.deepEqual(JSON.parse(JSON.stringify(indexes[name])), read(name));
            }
            assert.deepEqual(JSON.parse(JSON.stringify(indexes.prefabs.blocks)), read('prefabs').blocks);
            const prefab = await readMember(file, entries.get('Server/Prefabs/Fixture/Pad.prefab.json'));
            assert.deepEqual(convertPrefab(JSON.parse(await prefab.text())), read('prefabs/Fixture/Pad'));
            const baseline = releaseHistory(indexes, '0.8.1');
            indexes.particles.systems.push({path: 'Ember'});
            const patch = releaseHistory(indexes, '0.8.2', baseline);
            assert.equal(patch.added.particles.Ember, '0.8.2');
            assert.deepEqual(releaseHistory(indexes, '0.8.3', patch).added, patch.added);
            assert.deepEqual(releaseHistory(indexes, '0.9.0', patch).added, {});
            await assert.rejects(readDirectory(file.slice(0, 10)));
        """
        subprocess.run(["node", "--experimental-default-type=module", "--input-type=module",
                        "-e", script, str(archive), str(self.site / "data")], cwd=ROOT, check=True)

    def test_pages_archive_contains_only_frontend(self):
        archive = self.work / "pages.zip"
        pack_pages(archive)
        with zipfile.ZipFile(archive) as pages:
            self.assertEqual(set(pages.namelist()), {
                ".nojekyll", "index.html", "style.css", *(path.name for path in (ROOT / "site").glob("*.js"))
            })
            html = pages.read("index.html").decode()
            self.assertIn('data-source="bundle"', html)
            self.assertIn("connect-src 'none'", html)
            version = html.split('src="app.js?v=')[1].split('"')[0]
            self.assertIn(f"style.css?v={version}", html)
            self.assertIn(f"./importer.js?v={version}", pages.read("app.js").decode())
            self.assertIn(f"./index-worker.js?v={version}", pages.read("resources.js").decode())
            self.assertIn(f"./archive-index.js?v={version}", pages.read("index-worker.js").decode())

    def test_unsafe_copied_paths_are_skipped(self):
        unsafe = self.work / "unsafe.zip"
        with zipfile.ZipFile(self.assets) as source, zipfile.ZipFile(unsafe, "w") as dest:
            for info in source.infolist():
                dest.writestr(info.filename, source.read(info.filename))
            dest.writestr(
                "Server/Particles/Fixture/Bad.particlespawner",
                json.dumps({"Particle": {"Texture": "../escape.png"}}),
            )
        self.assets = unsafe
        result = self.build()
        self.assertIn("unsafe path", result.stdout)
        self.assertFalse((self.work / "escape.png").exists())


class SourceSyntaxTest(unittest.TestCase):
    def test_python_sources_compile(self):
        for path in [ROOT / "build_site.py", *sorted((ROOT / "tests").glob("*.py"))]:
            subprocess.run([sys.executable, "-m", "py_compile", str(path)], check=True)

    def test_javascript_modules_parse(self):
        for path in sorted((ROOT / "site").glob("*.js")):
            result = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, f"{path.name}: {result.stderr}")


if __name__ == "__main__":
    unittest.main()
