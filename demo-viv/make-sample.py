"""Cuts the sample region the public demo ships with. Needs zarr>=3 and `npm run dev:slide` running.

Changes from the source: cropped, two of four channels, image reduced from 16 bits to 32 brightness
steps (most of the size is camera noise), new pyramid.
"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import zarr
from numcodecs import Zstd
from zarr.codecs import ZstdCodec

SOURCE = "http://localhost:5189/slide"
OUT = Path(__file__).parent / "public" / "sample.zarr"
TILE = 4096  # chunk size of the source
ROWS, COLS = range(2, 3), range(4, 6)
LEVELS = 4
STEP = 8  # of 255
CHUNK = 1024
WINDOWS = [(100, 6000), (50, 3000)]  # shown range of DAPI and the boundary stain


def fetch(path, dtype):
    with urllib.request.urlopen(f"{SOURCE}/{path}", timeout=120) as response:
        return np.frombuffer(Zstd().decode(response.read()), dtype).reshape(TILE, TILE)


def region(prefix, dtype):
    with ThreadPoolExecutor(4) as pool:
        rows = [[pool.submit(fetch, f"{prefix}/{r}/{c}", dtype) for c in COLS] for r in ROWS]
        return np.block([[tile.result() for tile in row] for row in rows])


def half(a):
    """Mean of each 2 x 2 block."""
    return ((a[..., ::2, ::2].astype("u2") + a[..., 1::2, ::2] + a[..., ::2, 1::2] + a[..., 1::2, 1::2] + 2) // 4).astype("u1")


def write(group, levels, axes, extra=None):
    for i, data in enumerate(levels):
        chunks = (1,) * (data.ndim - 2) + (CHUNK, CHUNK)
        names = [axis["name"] for axis in axes]
        group.create_array(f"s{i}", data=data, chunks=chunks, compressors=ZstdCodec(level=19), dimension_names=names)
    datasets = [
        {"path": f"s{i}", "coordinateTransformations": [{"type": "scale", "scale": [1.0] * (len(axes) - 2) + [2.0**i] * 2}]}
        for i in range(len(levels))
    ]
    group.attrs["ome"] = {"version": "0.5", "multiscales": [{"axes": axes, "datasets": datasets}], **(extra or {})}


image = []
for c, (low, high) in enumerate(WINDOWS):
    raw = region(f"images/morphology_focus/s0/c/{c}", "<u2").astype("f4")
    image.append((np.clip((raw - low) / (high - low), 0, 1) * 255).round().astype("u1"))
image = [np.stack(image)]
cells = [region("labels/cell_labels/s0/c", "<u4")]
for _ in range(LEVELS - 1):
    image.append(half(image[-1]))
    cells.append(cells[-1][::2, ::2])

image = [np.minimum((a.astype("u2") + STEP // 2) // STEP * STEP, 255).astype("u1") for a in image]

yx = [{"name": "y", "type": "space"}, {"name": "x", "type": "space"}]
root = zarr.create_group(OUT, overwrite=True)
channels = [
    {"label": name, "color": color, "active": True, "window": {"min": 0, "max": 255, "start": 0, "end": 255}}
    for name, color in [("DAPI", "3C78FF"), ("Boundary stain", "FF3CA0")]
]
write(root.create_group("image"), image, [{"name": "c", "type": "channel"}, *yx], {"omero": {"channels": channels}})
write(root.create_group("cells"), cells, yx, {"image-label": {}})

files = [f for f in OUT.rglob("*") if f.is_file()]
json.dump({"cells": len(np.unique(cells[0])) - 1, "files": len(files), "MB": sum(f.stat().st_size for f in files) / 1e6}, sys.stdout)
