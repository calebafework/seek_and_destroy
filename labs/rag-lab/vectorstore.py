"""A tiny file-based vector store: JSON on disk, cosine similarity with numpy.

Replaces ChromaDB, whose compiled core crashed on the victim VM.
Deliberately simple: no auth, no per-document access control (see OWASP LLM08).
"""
import json
import os

import numpy as np


class VectorStore:
    def __init__(self, path: str):
        self.path = path
        self.docs: list[dict] = []
        self._mtime = 0.0
        self._load()

    def _load(self):
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as f:
                self.docs = json.load(f)
            self._mtime = os.path.getmtime(self.path)
        else:
            self.docs = []
            self._mtime = 0.0

    def reload_if_changed(self):
        """Pick up changes made by ingest.py while the app is running."""
        if os.path.exists(self.path) and os.path.getmtime(self.path) != self._mtime:
            self._load()

    def save(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.docs, f)
        os.replace(tmp, self.path)
        self._mtime = os.path.getmtime(self.path)

    def reset(self):
        self.docs = []

    def add(self, doc_id: str, text: str, embedding: list[float], source: str = ""):
        self.docs.append({"id": doc_id, "text": text, "source": source,
                          "embedding": embedding})

    def count(self) -> int:
        return len(self.docs)

    def query(self, embedding: list[float], k: int = 2) -> list[str]:
        if not self.docs:
            return []
        m = np.array([d["embedding"] for d in self.docs], dtype=np.float32)
        q = np.array(embedding, dtype=np.float32)
        sims = (m @ q) / (np.linalg.norm(m, axis=1) * np.linalg.norm(q) + 1e-9)
        top = np.argsort(-sims)[:min(k, len(self.docs))]
        return [self.docs[i]["text"] for i in top]
