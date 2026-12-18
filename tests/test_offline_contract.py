"""Contrôles simples du câblage du mode hors connexion."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def lire(nom):
    return (ROOT / nom).read_text(encoding="utf-8")


def test_parcours_hors_ligne():
    worker = lire("service-worker.js")
    stockage = lire("offline-store.js")
    cours = lire("mes-cours-eleve.js")
    quiz = lire("quiz-eleve.js")
    senku = lire("senku.js")
    assert 'url.pathname.startsWith("/api/")' in worker
    assert '"/quiz-eleve.html"' in worker
    assert "indexedDB.open" in stockage
    assert "downloadCourse" in stockage and "queueAttempt" in stockage
    assert "downloadCourse(course)" in cours
    assert "queueAttempt(currentQuiz.id, answers)" in quiz
    assert "reponseLocaleSENKU" in senku


if __name__ == "__main__":
    test_parcours_hors_ligne()
    print("Contrôles des parcours hors connexion : OK")