"""Vérifie les règles de cache des pages et l'exclusion des API."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
worker = (ROOT / "service-worker.js").read_text(encoding="utf-8")
assert 'url.pathname.startsWith("/api/")' in worker
assert '"/mes-cours-eleve.html"' in worker
assert '"/quiz-eleve.html"' in worker
assert 'CLEAR_PRIVATE_CACHE' in worker
print("Règles de cache PWA : OK")