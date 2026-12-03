"""Make a feed cover (1080x1920 JPG) for a story.

Usage:
  python engine/cover.py stories/<slug>.json --out covers/<date>-<slug>.jpg

Layout keeps all text inside the centre 3:4 area (y 240-1680), which is what
Instagram and TikTok show in the profile grid, and above the bottom strip that
the Reels/Shorts UI covers.

Optional keys in the story JSON:
  "cover_scene": index of the scene whose picture is used (default 0)
  "cover_title": [["LAZARUS", "white"], ["DIBANGKITKAN", "accent"]]
  "cover_hook":  one short line under the title (default: the hook headline)
  "cover_bg":    palette override for the cover picture, e.g. "dawn"
  "cover_label": text of the series pill (default "KISAH ALKITAB")
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(__file__))
from draw import H, W, render_background  # noqa: E402
from render import font, wrap  # noqa: E402

WHITE = (255, 255, 255)
ACCENT = (245, 163, 107)


def default_title(title):
    words = title.upper().split()
    if len(words) == 1:
        return [[words[0], "accent"]]
    # first word(s) white, the rest orange: "LAZARUS / DIBANGKITKAN"
    cut = 1 if len(words[0]) >= 5 or len(words) == 2 else 2
    return [[" ".join(words[:cut]), "white"], [" ".join(words[cut:]), "accent"]]


def default_hook(story):
    head = story["scenes"][0].get("headline", [])
    parts = [h["text"] for h in head if h.get("style") in ("hook", "hook_accent")]
    return " ".join(parts)


def make_cover(story, out):
    scene = dict(story["scenes"][story.get("cover_scene", 0)])
    if story.get("cover_bg"):
        scene["bg"] = story["cover_bg"]
    bg = render_background(scene, seed=7, scale=1.0).convert("RGBA")

    # darken the top two thirds so the text reads on any palette
    shade = Image.new("L", (1, H))
    for y in range(H):
        a = 135 if y < 1000 else max(0, int(135 * (1 - (y - 1000) / 300)))
        shade.putpixel((0, y), a)
    dark = Image.new("RGBA", (W, H), (8, 6, 12, 255))
    dark.putalpha(shade.resize((W, H)))
    bg.alpha_composite(dark)

    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # series pill
    pf = font("Bold", 38)
    label = story.get("cover_label", "KISAH ALKITAB")
    tw = d.textlength(label, font=pf)
    px, py, ph = W / 2, 380, 72
    d.rounded_rectangle([px - tw / 2 - 34, py, px + tw / 2 + 34, py + ph], 36, fill=ACCENT + (255,))
    d.text((px, py + ph / 2), label, font=pf, fill=(30, 18, 22, 255), anchor="mm")

    # title: shrink until every line fits in 960 px
    lines = story.get("cover_title") or default_title(story["title"])
    size = 168
    while size > 90:
        f = font("ExtraBold", size)
        if all(d.textlength(t, font=f) <= 960 for t, _ in lines):
            break
        size -= 6
    f = font("ExtraBold", size)
    y = 520
    for text, colour in lines:
        d.text((W / 2, y), text, font=f, fill=(ACCENT if colour == "accent" else WHITE) + (255,), anchor="ma")
        y += int(size * 1.05)

    # hook line
    hook = story.get("cover_hook") or default_hook(story)
    if hook:
        y += 40
        hf = font("Bold", 64)
        lines_h = wrap(hook, hf, 900, d)
        if len(lines_h) == 2:  # balance the two lines instead of leaving one word alone
            w = hook.split()
            best = min(range(1, len(w)), key=lambda k: max(d.textlength(" ".join(w[:k]), font=hf),
                                                          d.textlength(" ".join(w[k:]), font=hf)))
            lines_h = [" ".join(w[:best]), " ".join(w[best:])]
        for l in lines_h:
            d.text((W / 2, y), l, font=hf, fill=WHITE + (255,), anchor="ma")
            y += 80

    # reference
    y += 26
    d.text((W / 2, y), story.get("reference", "").upper(), font=font("SemiBold", 38), fill=(255, 255, 255, 220), anchor="ma")

    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sh.paste((0, 0, 0, 190), mask=layer.split()[3])
    bg.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14)))
    bg.alpha_composite(layer)
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    bg.convert("RGB").save(out, quality=90)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("story")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    make_cover(json.load(open(a.story, encoding="utf-8")), a.out)
    print(a.out)


if __name__ == "__main__":
    main()
