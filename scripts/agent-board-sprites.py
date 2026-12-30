#!/usr/bin/env python3
"""Cuts the agent board's painted sheets into the pictures the mod draws (mods/agent-board/art/*.webp) and prints
their measurements as JSON (what mods/agent-board/cast.js holds).

    python3 -m venv /tmp/v && /tmp/v/bin/pip install pillow numpy scipy
    /tmp/v/bin/python scripts/agent-board-sprites.py <sheets> mods/agent-board/art > measurements.json
    /tmp/v/bin/python scripts/agent-board-sprites.py <pixel sheets> mods/agent-board/art8 pixel > measurements8.json

<sheets> holds image-model output on a pure white background:
  c01.png, c02.png, ...  one character each as a 2x2 sheet: typing (top left), an arm raised for help (top right),
                         cheering (bottom left), asleep on the desk (bottom right); always behind a small wooden
                         desk with a laptop seen from behind, from the front, with a white margin around each pose.
  r01.png, r02.png, ...  the same characters off duty, one picture each: sitting on a floor cushion with a cup of
                         tea, no desk (made by giving the model cNN.png as the character to repeat).
  helper.png             the little sprite that stands for a sub-agent, typing on a tiny laptop.
  propsA.png             2x2: a bookshelf, a tall houseplant, a pot-belly stove with a kettle, a tea cabinet.
  propsB.png             one group: a sofa with a sleeping cat, a coffee table, a rug.
  propsC.png             2x2: a window by day, the same window at night, a cork board, a framed painting.

The style line every sheet was asked for: "Soft hand-painted watercolor and gouache illustration in a gentle
Ghibli-inspired storybook style: warm brown pencil outlines, muted natural colors, simple kind faces with small dark
eyes and rosy cheeks, visible paper grain." The characters are original; none is taken from a film.

The 8-bit set (art8/) is the same sheets redrawn by the model, each one given as the picture to repeat: "Redraw this
exact image as retro 8-bit pixel art, like a sprite sheet from a late-1980s console game: big chunky square pixels, a
small limited palette of flat bright colors, a dark one-pixel outline around every shape, no gradients, no
anti-aliasing, no dithering, no soft shading, no paper texture. Keep everything else the same ... Pure flat white
background everywhere." With `pixel` as the third argument they are cut with hard edges: no soft rim, no smoothing
when resized, each picture brought down to 32 colors and saved without loss.

The 8-bit set is an office, so it differs in what it holds:
  w01.png, w02.png, ...  instead of rNN.png: the character walking, two steps side by side, whole body from the front
                         (the model given the 8-bit cNN.png as the character to repeat).
  officeA.png            2x2, drawn as pixel art from the start: a water cooler, a photocopier, a vending machine, a
                         counter with a coffee machine.
  officeB.png            2x2: an office window on a city by day, the same at night, a whiteboard, a shelf of binders.
  propsA/propsB/propsC   only the houseplant, the sofa and the framed painting are taken from the redrawn sheets.
It also gets floor.webp, the carpet tiles, which this script draws itself.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

STATES = ["working", "blocked", "done", "idle"]  # top left, top right, bottom left, bottom right
PROPS = {"propsA": ["shelf", "plant", "stove", "cabinet"], "propsB": ["lounge"], "propsC": ["window-day", "window-night", "board", "picture"]}
# The 8-bit set: None is a drawing on the sheet that is not used.
PROPS8 = {"propsA": [None, "plant", None, None], "propsB": ["lounge"], "propsC": [None, None, None, "picture"],
          "officeA": ["cooler", "copier", "vending", "counter"], "officeB": ["window-day", "window-night", "board", "shelf"]}
SPRITE = 512  # a character's square, its desk on the bottom edge
PROP = 640  # a prop's longer side
PIXEL = False  # the 8-bit set: hard edges


def resized(img, size):
    return img.resize(size, Image.NEAREST if PIXEL else Image.LANCZOS)


def cut_out(path, holes=False):
    """The sheet as RGBA with the white around the painting made clear. White inside it (a collar, paper) stays:
    only what reaches the sheet's edge goes, and the soft rim left behind is un-mixed from the white it was painted
    on. A sheet the model already made transparent is laid on white first, so both kinds are cut the same way.
    `holes`: also clear large patches of untouched white that the painting encloses (between a picture's frame and
    the string it hangs by); not for characters, whose white clothes could be taken for one."""
    sheet = Image.open(path).convert("RGBA")
    c = np.asarray(Image.alpha_composite(Image.new("RGBA", sheet.size, "white"), sheet).convert("RGB")).astype(np.float32)
    low = c.min(axis=2)
    labels, _ = ndi.label(low >= 238)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    background = np.isin(labels, edge[edge > 0])
    if holes:
        inner, _ = ndi.label((low >= 251) & ~background)
        sizes = np.bincount(inner.ravel())
        background |= np.isin(inner, [i for i in range(1, len(sizes)) if sizes[i] >= low.size * 0.0003])
    alpha = np.where(background, 0.0, 1.0).astype(np.float32)
    rim = ~background & (ndi.distance_transform_edt(~background) <= 2.5)
    alpha[rim] = np.clip((255.0 - low[rim]) / 48.0, 0.0, 1.0)
    a = np.maximum(alpha, 0.05)[..., None]
    c = np.where(rim[..., None], np.clip((c - 255.0 * (1.0 - a)) / a, 0, 255), c)
    if PIXEL:
        alpha = (alpha >= 0.5).astype(np.float32)
    return np.dstack([c, alpha * 255.0]).astype(np.uint8)


def pieces(rgba, cells):
    """The sheet's drawings by grid cell: a connected drawing goes whole to the cell nearly all of it is in, so a
    hand reaching over a cell's edge stays with its owner; two drawings that touch are cut at the cell's edge.
    Specks are dropped."""
    h, w = rgba.shape[:2]
    rows, cols = cells
    cell = (np.arange(h) * rows // h)[:, None] * cols + (np.arange(w) * cols // w)[None, :]
    labels, n = ndi.label(ndi.binary_dilation(rgba[..., 3] > 0, iterations=2))
    out = [np.zeros((h, w), bool) for _ in range(rows * cols)]
    for i, where in enumerate(ndi.find_objects(labels), start=1):
        part = labels[where] == i
        if part.sum() < h * w * 0.0002:
            continue
        share = np.bincount(cell[where][part], minlength=rows * cols) / part.sum()
        for c in range(rows * cols):
            if share.max() >= 0.9:
                if c == share.argmax():
                    out[c][where] |= part
            else:
                out[c][where] |= part & (cell[where] == c)
    return [np.where(m[..., None], rgba, 0) for m in out]


def box(rgba):
    ys, xs = np.nonzero(rgba[..., 3] > 8)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def save(img, path):
    if PIXEL:
        flat = img.convert("RGB").quantize(32, dither=Image.Dither.NONE).convert("RGBA")
        flat.putalpha(img.getchannel("A"))
        flat.save(path, "WEBP", lossless=True, method=6)
    else:
        img.save(path, "WEBP", quality=86, method=6)


def unstrung(rgba):
    """A hung piece of the 8-bit set without the white between its frame and the string it hangs by: white patches
    in its top fifth. (The painted set clears every enclosed white patch instead, which here would take the clouds
    out of the window.)"""
    out = rgba.copy()
    labels, n = ndi.label((rgba[..., 3] > 0) & (rgba[..., :3].min(axis=2) >= 251))
    for i, where in enumerate(ndi.find_objects(labels), start=1):
        part = labels[where] == i
        if part.sum() >= rgba.shape[0] * rgba.shape[1] * 0.002 and (where[0].start + where[0].stop) / 2 < rgba.shape[0] * 0.2:
            out[where][part] = 0
    return out


def alone(path, size):
    """A sheet with one drawing → that drawing on a square of `size`, as large as fits, standing on the bottom edge."""
    rgba = cut_out(path)
    x0, y0, x1, y1 = box(rgba)
    img = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
    k = size / max(img.size)
    img = resized(img, (max(1, round(img.width * k)), max(1, round(img.height * k))))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(img, ((size - img.width) // 2, size - img.height))
    return canvas


def floor(path, tile=64, across=30, down=17):
    """The 8-bit office's carpet: square tiles in two tones with a darker seam."""
    a = np.zeros((down * tile, across * tile, 3), np.uint8)
    ys, xs = np.mgrid[0:down * tile, 0:across * tile]
    a[:] = np.where((((ys // tile) + (xs // tile)) % 2 == 0)[..., None], (214, 207, 191), (203, 195, 178))
    a[(ys % tile < 2) | (xs % tile < 2)] = (184, 175, 157)
    Image.fromarray(a, "RGB").save(path, "WEBP", lossless=True, method=6)


def main(src, dst, style="paint"):
    global PIXEL
    PIXEL = style == "pixel"
    src, dst = Path(src), Path(dst)
    dst.mkdir(parents=True, exist_ok=True)
    cast, props = {}, {}
    for sheet in sorted(src.glob("c[0-9][0-9].png")):
        poses = pieces(cut_out(sheet), (2, 2))
        boxes = [box(p) for p in poses]
        # One scale for the four poses, so the character is the same size in each.
        scale = SPRITE / max(max(x1 - x0, y1 - y0) for x0, y0, x1, y1 in boxes)
        tops = {}
        for state, pose, (x0, y0, x1, y1) in zip(STATES, poses, boxes):
            img = Image.fromarray(pose[y0:y1, x0:x1], "RGBA")
            img = resized(img, (max(1, round(img.width * scale)), max(1, round(img.height * scale))))
            # Centered on the desk (the bottom rows), standing on the bottom edge.
            desk = np.nonzero(np.asarray(img)[int(img.height * 0.86):, :, 3].max(axis=0) > 8)[0]
            center = (desk.min() + desk.max() + 1) / 2 if len(desk) else img.width / 2
            left = int(round(min(max(SPRITE / 2 - center, 0), SPRITE - img.width)))
            canvas = Image.new("RGBA", (SPRITE, SPRITE), (0, 0, 0, 0))
            canvas.paste(img, (left, SPRITE - img.height))
            save(canvas, dst / f"{sheet.stem}-{state}.webp")
            tops[state] = round(1 - img.height / SPRITE, 3)
        cast[sheet.stem] = tops
    for sheet in [] if PIXEL else sorted(src.glob("r[0-9][0-9].png")):
        save(alone(sheet, SPRITE), dst / f"c{sheet.stem[1:]}-rest.webp")
    for sheet in sorted(src.glob("w[0-9][0-9].png")) if PIXEL else []:
        steps = pieces(cut_out(sheet), (1, 2))
        boxes = [box(p) for p in steps]
        scale = SPRITE / max(max(x1 - x0, y1 - y0) for x0, y0, x1, y1 in boxes)  # one scale for the two steps
        for n, (step, (x0, y0, x1, y1)) in enumerate(zip(steps, boxes), start=1):
            img = Image.fromarray(step[y0:y1, x0:x1], "RGBA")
            img = resized(img, (max(1, round(img.width * scale)), max(1, round(img.height * scale))))
            canvas = Image.new("RGBA", (SPRITE, SPRITE), (0, 0, 0, 0))
            canvas.paste(img, ((SPRITE - img.width) // 2, SPRITE - img.height))
            save(canvas, dst / f"c{sheet.stem[1:]}-walk{n}.webp")
    if PIXEL:
        floor(dst / "floor.webp")
    if (src / "helper.png").exists():
        save(alone(src / "helper.png", 256), dst / "helper.webp")
    for name, names in (PROPS8 if PIXEL else PROPS).items():
        sheet = src / f"{name}.png"
        if not sheet.exists():
            continue
        grid = (2, 2) if len(names) == 4 else (1, 1)
        for prop, piece in zip(names, pieces(cut_out(sheet, holes=not PIXEL), grid)):
            if prop is None:
                continue
            x0, y0, x1, y1 = box(piece)
            piece = piece[y0:y1, x0:x1]
            img = Image.fromarray(unstrung(piece) if PIXEL and name == "propsC" else piece, "RGBA")
            k = PROP / max(img.size)
            img = resized(img, (round(img.width * k), round(img.height * k)))
            save(img, dst / f"{prop}.webp")
            props[prop] = round(img.width / img.height, 3)
    json.dump({"cast": cast, "props": props}, sys.stdout, indent=1)


if __name__ == "__main__":
    main(*sys.argv[1:4])
