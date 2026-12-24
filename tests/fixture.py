"""Build a tiny synthetic Assets.zip for CI and local smoke tests.

The archive uses the same paths as a real Hytale install, but every file is
original fixture data. It is safe to generate in GitHub Actions because it
contains no Hypixel assets.
"""
from __future__ import annotations

import json
import struct
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path

# Used when ffmpeg is unavailable. Browsers will list the sound but not decode it.
OGG_STUB = b"OggS" + bytes(23)


def _json(data) -> bytes:
    return json.dumps(data, separators=(",", ":")).encode("utf-8")


def png_rgba(width: int, height: int, rgba: tuple[int, int, int, int]) -> bytes:
    """Write a solid-colour PNG without third-party imaging libraries."""
    raw = b"".join(b"\x00" + (bytes(rgba) * width) for _ in range(height))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def ogg_tone() -> bytes:
    try:
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "click.ogg"
            subprocess.run(
                [
                    "ffmpeg",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=880:duration=0.25",
                    "-c:a",
                    "libvorbis",
                    str(path),
                ],
                check=True,
            )
            return path.read_bytes()
    except (FileNotFoundError, subprocess.CalledProcessError):
        return OGG_STUB


def fixture_entries() -> dict[str, bytes]:
    cube_faces = {
        face: {"offset": {"x": 0, "y": 0}}
        for face in ("front", "back", "left", "right", "top", "bottom")
    }
    spark = png_rgba(32, 32, (255, 170, 40, 255))
    cube = png_rgba(32, 32, (70, 190, 210, 255))
    fire = png_rgba(32, 32, (220, 70, 30, 180))
    return {
        "Server/Particles/Fixture/Spark.particlesystem": _json(
            {
                "Spawners": [{"SpawnerId": "Spark"}],
            }
        ),
        "Server/Particles/Fixture/Spark.particlespawner": _json(
            {
                "Particle": {
                    "Texture": "Particles/Textures/spark.png",
                    "InitialAnimationFrame": {"Scale": {"X": 0.35, "Y": 0.35}, "Color": "#ffaa28"},
                },
                "SpawnRate": {"Min": 12, "Max": 12},
                "TotalParticles": {"Min": 48, "Max": 48},
                "ParticleLifeSpan": {"Min": 1.2, "Max": 1.2},
                "InitialVelocity": {"Speed": {"Min": 0.4, "Max": 0.8}, "Pitch": {"Min": 40, "Max": 80}},
            }
        ),
        "Common/Particles/Textures/spark.png": spark,
        "Server/Audio/SoundEvents/Fixture/Click.json": _json(
            {
                "Layers": [{"Files": ["Sounds/click.ogg"]}],
            }
        ),
        "Common/Sounds/click.ogg": ogg_tone(),
        "Server/Camera/CameraShake/Bump.json": _json(
            {
                "FirstPerson": {
                    "Duration": 1.2,
                    "Offset": {"Y": [{"Type": "Sin", "Frequency": 14, "Amplitude": 0.18}]},
                    "Rotation": {"Pitch": [{"Type": "Sin", "Frequency": 11, "Amplitude": 0.08}]},
                },
            }
        ),
        "Common/ScreenEffects/Fire.png": fire,
        "Common/Models/Fixture/Cube.blockymodel": _json(
            {
                "nodes": [
                    {
                        "name": "Cube",
                        "shape": {
                            "type": "box",
                            "settings": {"size": {"x": 32, "y": 32, "z": 32}},
                            "textureLayout": cube_faces,
                        },
                    }
                ]
            }
        ),
        "Common/Models/Fixture/Cube.png": cube,
        "Server/Models/Fixture_Cube.json": _json(
            {
                "Model": "Models/Fixture/Cube.blockymodel",
                "Texture": "Models/Fixture/Cube.png",
            }
        ),
        "Server/Item/Items/Fixture_Block.json": _json(
            {
                "Icon": "Models/Fixture/Cube.png",
                "BlockType": {
                    "DrawType": "Cube",
                    "Textures": [{"All": "Models/Fixture/Cube.png"}],
                },
            }
        ),
        "Server/Prefabs/Fixture/Pad.prefab.json": _json(
            {
                "blocks": [
                    {"name": "Fixture_Block", "x": 0, "y": 0, "z": 0},
                    {"name": "Fixture_Block", "x": 1, "y": 0, "z": 0},
                    {"name": "Fixture_Block", "x": 0, "y": 0, "z": 1},
                    {"name": "Empty", "x": 1, "y": 0, "z": 1},
                ]
            }
        ),
    }


def write_fixture_zip(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as archive:
        for name, data in fixture_entries().items():
            archive.writestr(name, data)
    return path


if __name__ == "__main__":
    target = Path(__file__).resolve().parent / "fixture-assets.zip"
    write_fixture_zip(target)
    print(target)
