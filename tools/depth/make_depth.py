"""Make a depth map (white = near) for every scene picture that has none yet.

Model: Depth Anything V2 Small (Apache-2.0), ONNX file in tools/depth/model/model.onnx
(https://huggingface.co/onnx-community/depth-anything-v2-small). Only the small grey maps are shipped.

Run:  tools/depth/.venv/Scripts/python.exe -I tools/depth/make_depth.py [--all]
"""
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SCENES = ROOT / "assets" / "scenes"
OUT = SCENES / "depth"
MODEL = Path(__file__).resolve().parent / "model" / "model.onnx"
H, W = 518, 924  # multiples of 14, close to 16:9
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def main():
    redo = "--all" in sys.argv
    OUT.mkdir(exist_ok=True)
    todo = [p for p in sorted(SCENES.glob("*.jpg")) if redo or not (OUT / p.name).exists()]
    print(f"{len(todo)} pictures to do", flush=True)
    if not todo:
        return
    sess = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
    name = sess.get_inputs()[0].name
    for i, p in enumerate(todo, 1):
        img = Image.open(p).convert("RGB").resize((W, H), Image.BICUBIC)
        x = (np.asarray(img, dtype=np.float32) / 255.0 - MEAN) / STD
        d = sess.run(None, {name: x.transpose(2, 0, 1)[None]})[0].squeeze()
        lo, hi = np.percentile(d, 1), np.percentile(d, 99)
        d = np.clip((d - lo) / max(hi - lo, 1e-6), 0, 1)
        out = Image.fromarray((d * 255).astype(np.uint8), "L").resize((640, 360), Image.BICUBIC)
        out = out.filter(ImageFilter.GaussianBlur(1.5))  # soft edges: no tearing where near meets far
        out.save(OUT / p.name, "JPEG", quality=85)
        print(f"{i}/{len(todo)} {p.name}", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
