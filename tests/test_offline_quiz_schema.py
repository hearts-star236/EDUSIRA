"""Vérifie que la base prend en charge la synchronisation hors ligne des quiz."""
import tempfile
from pathlib import Path
from base_donnees import BaseDonnees


def test_migration_quiz_hors_ligne():
    with tempfile.TemporaryDirectory() as folder:
        db = BaseDonnees(Path(folder) / "edusira-test.db")
        colonnes = {ligne[1] for ligne in db.conn.execute("PRAGMA table_info(quiz_tentatives)")}
        index = {ligne[1] for ligne in db.conn.execute("PRAGMA index_list(quiz_tentatives)")}
        assert "client_id" in colonnes
        assert "idx_quiz_tentatives_client" in index
        db.fermer()


if __name__ == "__main__":
    test_migration_quiz_hors_ligne()
    print("Migration SQLite hors connexion : OK")