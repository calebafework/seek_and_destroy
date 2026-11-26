"""Load every .md file in docs/ into the vector store. Re-run after changing docs."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app import DB_PATH, embed  # noqa: E402
from vectorstore import VectorStore  # noqa: E402

DOCS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "docs")


def chunks(text: str, size: int = 800):
    paras, buf = text.split("\n\n"), ""
    for p in paras:
        if len(buf) + len(p) > size and buf:
            yield buf.strip()
            buf = ""
        buf += p + "\n\n"
    if buf.strip():
        yield buf.strip()


def main():
    store = VectorStore(DB_PATH)
    store.reset()
    for name in sorted(os.listdir(DOCS_DIR)):
        if not name.endswith(".md"):
            continue
        with open(os.path.join(DOCS_DIR, name), encoding="utf-8") as f:
            for i, c in enumerate(chunks(f.read())):
                store.add(f"{name}-{i}", c, embed(c), source=name)
        print(f"ingested {name}", flush=True)
    store.save()
    print(f"done: {store.count()} chunks", flush=True)


if __name__ == "__main__":
    main()
