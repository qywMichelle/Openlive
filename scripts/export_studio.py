"""Write the standalone Studio page to standard output without runtime credentials."""

import argparse
import base64
import sys
from pathlib import Path

STUDIO = Path(__file__).resolve().parents[1] / "prototypes" / "studio"


def standalone(*, coffee=False):
    page = (STUDIO / "index.html").read_text(encoding="utf-8")
    if coffee:
        page = page.replace("<body>", '<body data-program="coffee">')
    css = (STUDIO / "studio.css").read_text(encoding="utf-8")
    image = base64.b64encode((STUDIO / "room.svg").read_bytes()).decode("ascii")
    page = page.replace('<link rel="stylesheet" href="studio.css">', f"<style>{css}</style>")
    page = page.replace('src="room.svg"', f'src="data:image/svg+xml;base64,{image}"')
    scripts = (
        "simulation",
        "library",
        "desk",
        "helper",
        "program",
        "shots",
        "rundown",
        "editor",
        "vision",
        "quickstart",
        "agent",
        "app",
    )
    for name in scripts:
        script = (STUDIO / f"{name}.js").read_text(encoding="utf-8")
        tag = f'<script src="{name}.js"></script>'
        if page.count(tag) != 1 or "</script>" in script.lower():
            raise ValueError(f"Unexpected script tag for {name}")
        page = page.replace(tag, f"<script>{script}</script>")
    if "<script src=" in page or 'href="studio.css"' in page or 'src="room.svg"' in page:
        raise ValueError("Unexpected external asset")
    return page


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--coffee", action="store_true", help="Open the coffee rundown on launch")
    sys.stdout.buffer.write(standalone(coffee=parser.parse_args().coffee).encode("utf-8"))
