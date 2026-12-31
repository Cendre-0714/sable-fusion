#!/usr/bin/env python3
"""从仓库 src/assets/xuanyao-icon.ts 的 data URI 生成 mipmap 图标（仓内不存二进制）。"""
import base64
import io
import os
import re
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("需要 Pillow: pip install pillow")

here = os.path.dirname(os.path.abspath(__file__))
candidates = [
    os.path.join(here, "..", "src", "assets", "xuanyao-icon.ts"),
    os.path.join(here, "..", "sable-real", "src", "assets", "xuanyao-icon.ts"),
]
src = next((p for p in candidates if os.path.exists(p)), None)
if not src:
    sys.exit("找不到 xuanyao-icon.ts")
text = open(src).read()
m = re.search(r"data:image/png;base64,([A-Za-z0-9+/=]+)", text)
img = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert("RGBA")
sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for density, px in sizes.items():
    out_dir = os.path.join(here, "app/src/main/res", f"mipmap-{density}")
    os.makedirs(out_dir, exist_ok=True)
    resized = img.resize((px, px), Image.LANCZOS)
    for name in ("ic_launcher.png", "ic_launcher_round.png"):
        resized.save(os.path.join(out_dir, name))
print("icons generated")
