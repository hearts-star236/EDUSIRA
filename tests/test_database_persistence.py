"""Vérifie la copie sûre d'une base SQLite vers le disque persistant."""
import sqlite3
import tempfile
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from base_donnees import _copier_base_sqlite


def test_copie_sqlite_preserve_les_donnees():
    with tempfile.TemporaryDirectory() as dossier:
        source = Path(dossier) / "source.db"
        destination = Path(dossier) / "persistant" / "edusira.db"

        connexion = sqlite3.connect(source)
        connexion.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT)")
        connexion.execute("INSERT INTO users(email) VALUES (?)", ("test@example.com",))
        connexion.commit()

        assert _copier_base_sqlite(source, destination) is True
        assert _copier_base_sqlite(source, destination) is False

        resultat = sqlite3.connect(destination)
        lignes = resultat.execute("SELECT email FROM users").fetchall()
        resultat.close()
        connexion.close()

        assert lignes == [("test@example.com",)]


if __name__ == "__main__":
    test_copie_sqlite_preserve_les_donnees()
    print("Copie SQLite vers le disque persistant : OK")
