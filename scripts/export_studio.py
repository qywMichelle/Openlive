"""Write the standalone Studio page to standard output without runtime credentials."""

import base64
import sys
from pathlib import Path

STUDIO = Path(__file__).resolve().parents[1] / "prototypes" / "studio"


def standalone():
    page = (STUDIO / "index.html").read_text(encoding="utf-8")
    css = (STUDIO / "studio.css").read_text(encoding="utf-8")
    image = base64.b64encode((STUDIO / "room.svg").read_bytes()).decode("ascii")
    page = page.replace('<link rel="stylesheet" href="studio.css">', f"<style>{css}</style>")
    page = page.replace('src="room.svg"', f'src="data:image/svg+xml;base64,{image}"')
    for name in ("simulation", "library", "desk", "helper", "agent", "app"):
        script = (STUDIO / f"{name}.js").read_text(encoding="utf-8")
        tag = f'<script src="{name}.js"></script>'
        if page.count(tag) != 1 or "</script>" in script.lower():
            raise ValueError(f"Unexpected script tag for {name}")
        page = page.replace(tag, f"<script>{script}</script>")
    if "<script src=" in page or 'href="studio.css"' in page or 'src="room.svg"' in page:
        raise ValueError("Unexpected external asset")
    return page


if __name__ == "__main__":
    sys.stdout.buffer.write(standalone().encode("utf-8"))
