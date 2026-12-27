"""Generate SpendSay PWA icons with Pillow (no external assets)."""
from __future__ import annotations

import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "icons")
os.makedirs(OUT, exist_ok=True)

BG = (246, 238, 220, 255)
INK = (58, 31, 77, 255)
MIC = (255, 107, 61, 255)
CONFIRMED = (197, 221, 139, 255)
FORGOT = (231, 166, 217, 255)
PAPER = (255, 249, 237, 255)
TEAL = (14, 124, 123, 255)


def blob_points(cx: float, cy: float, rx: float, ry: float, n: int = 180):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        wobble = 1 + 0.055 * math.sin(3 * t + 0.55) + 0.035 * math.cos(2 * t - 0.4)
        pts.append((cx + math.cos(t) * rx * wobble, cy + math.sin(t) * ry * wobble))
    return pts


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    ss = 3
    S = size * ss
    img = Image.new("RGBA", (S, S), BG)
    d = ImageDraw.Draw(img)

    # Paper dots.
    step = S * 0.125
    r_dot = max(1, int(S * 0.006))
    y = step * 0.5
    row = 0
    while y < S:
        x = step * (0.5 if row % 2 == 0 else 0.85)
        while x < S:
            d.ellipse([x - r_dot, y - r_dot, x + r_dot, y + r_dot], fill=(58, 31, 77, 20))
            x += step
        y += step * 0.86
        row += 1

    # Keep the mark inside the maskable safe zone.
    k = 0.82 if maskable else 1.0
    def P(x, y):
        return (S * (0.5 + (x - 0.5) * k), S * (0.5 + (y - 0.5) * k))

    def L(v):
        return v * S * k

    # Green leaf behind the top-right of the blob.
    leaf = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(leaf)
    lx, ly = P(0.67, 0.295)
    lw, lh = L(0.115), L(0.068)
    ld.ellipse([lx - lw / 2, ly - lh / 2, lx + lw / 2, ly + lh / 2], fill=CONFIRMED, outline=INK, width=max(2, int(L(0.016))))
    leaf = leaf.rotate(-28, resample=Image.BICUBIC, center=(lx, ly))
    img.alpha_composite(leaf)
    d = ImageDraw.Draw(img)

    # Main orange blob.
    blob = [P(*pt) for pt in blob_points(0.5, 0.5, 0.31, 0.29)]
    d.polygon(blob, fill=MIC)
    d.line(blob + [blob[0]], fill=INK, width=max(3, int(L(0.018))), joint="curve")

    # Pink pebble and little teal spark.
    px, py = P(0.255, 0.7)
    pr = L(0.05)
    d.ellipse([px - pr, py - pr, px + pr, py + pr], fill=FORGOT, outline=INK, width=max(2, int(L(0.013))))
    sx, sy = P(0.755, 0.69)
    sr = L(0.03)
    d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=TEAL)

    # Microphone capsule.
    ink_w = max(3, int(L(0.022)))
    m_left, m_top, m_right, m_bottom = P(0.5, 0.5)[0] - L(0.058), P(0.5, 0.5)[1] - L(0.16), P(0.5, 0.5)[0] + L(0.058), P(0.5, 0.5)[1] + L(0.06)
    d.rounded_rectangle([m_left, m_top, m_right, m_bottom], radius=L(0.06), fill=PAPER, outline=INK, width=ink_w)

    cx, cy = P(0.5, 0.5)
    # U-shaped mic cradle.
    cradle = [cx - L(0.105), cy - L(0.07), cx + L(0.105), cy + L(0.12)]
    d.arc(cradle, start=0, end=180, fill=INK, width=ink_w)
    # Stem + base.
    d.line([(cx, cy + L(0.12)), (cx, cy + L(0.175))], fill=INK, width=ink_w)
    d.line([(cx - L(0.06), cy + L(0.175)), (cx + L(0.06), cy + L(0.175))], fill=INK, width=ink_w)
    # Small sound tick.
    d.arc([cx - L(0.165), cy - L(0.13), cx + L(0.165), cy + L(0.13)], start=200, end=250, fill=INK, width=max(2, int(L(0.014))))
    d.arc([cx - L(0.165), cy - L(0.13), cx + L(0.165), cy + L(0.13)], start=290, end=340, fill=INK, width=max(2, int(L(0.014))))

    return img.resize((size, size), Image.LANCZOS).convert("RGBA")


def main():
    sizes = [("icon-192.png", 192, False), ("icon-512.png", 512, False), ("icon-maskable-512.png", 512, True), ("apple-touch-icon.png", 180, False), ("favicon-64.png", 64, False)]
    for name, size, maskable in sizes:
        icon = draw_icon(size, maskable)
        icon.save(os.path.join(OUT, name), "PNG", optimize=True)
        print("wrote", name, size)

    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="15" fill="#F6EEDC"/>
  <ellipse cx="43" cy="18" rx="7" ry="4" fill="#C5DD8B" stroke="#3A1F4D" stroke-width="2" transform="rotate(-28 43 18)"/>
  <path d="M32 12c11-1 21 8 21 20 0 12-9 21-21 21S11 44 11 32c0-11 8-19 21-20Z" fill="#FF6B3D" stroke="#3A1F4D" stroke-width="2.6"/>
  <circle cx="17" cy="45" r="4.5" fill="#E7A6D9" stroke="#3A1F4D" stroke-width="1.8"/>
  <rect x="27" y="20" width="10" height="19" rx="5" fill="#FFF9ED" stroke="#3A1F4D" stroke-width="2.6"/>
  <path d="M23 31c0 6 4 10 9 10s9-4 9-10M32 41v5M27 46h10" fill="none" stroke="#3A1F4D" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
"""
    with open(os.path.join(OUT, "favicon.svg"), "w", encoding="utf-8") as f:
        f.write(svg)
    print("wrote favicon.svg")


if __name__ == "__main__":
    main()
