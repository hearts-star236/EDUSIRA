"""Teste l'enregistrement idempotent des quiz terminés hors connexion."""
import json
import tempfile
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from base_donnees import BaseDonnees


def test_synchronisation_sans_doublon():
    with tempfile.TemporaryDirectory() as folder:
        db = BaseDonnees(Path(folder) / "edusira-test.db")
        with db.conn:
            enseignant = db.conn.execute(
                "INSERT INTO users(nom,email,mdp,role) VALUES(?,?,?,?)",
                ("Prof Test", "prof@example.test", "hash", "enseignant"),
            ).lastrowid
            eleve = db.conn.execute(
                "INSERT INTO users(nom,email,mdp,role,niveau_etude) VALUES(?,?,?,?,?)",
                ("Élève Test", "eleve@example.test", "hash", "eleve", "CM1"),
            ).lastrowid
            db.conn.execute(
                "INSERT INTO eleves_enseignants(eleve_id,enseignant_id) VALUES(?,?)",
                (eleve, enseignant),
            )
            quiz = db.conn.execute(
                "INSERT INTO quiz(titre,matiere,slug,enseignant_id,est_publie) VALUES(?,?,?,?,1)",
                ("Quiz test hors ligne", "Mathématiques", "quiz-test-offline", enseignant),
            ).lastrowid
            question = db.conn.execute(
                "INSERT INTO quiz_questions(quiz_id,position,enonce,options_json,bonne_reponse) VALUES(?,?,?,?,?)",
                (quiz, 1, "Combien font 2 + 2 ?", json.dumps(["3", "4"]), 1),
            ).lastrowid

        reponses = {str(question): 1}
        premier = db.enregistrer_tentative_quiz(quiz, eleve, reponses, client_id="offline-test-unique")
        second = db.enregistrer_tentative_quiz(quiz, eleve, reponses, client_id="offline-test-unique")
        nombre = db.conn.execute(
            "SELECT COUNT(*) FROM quiz_tentatives WHERE eleve_id=? AND client_id=?",
            (eleve, "offline-test-unique"),
        ).fetchone()[0]
        assert premier["tentative_id"] == second["tentative_id"]
        assert nombre == 1
        assert premier["score"] == 1
        try:
            db.enregistrer_tentative_quiz(quiz, eleve, {str(question): 9}, client_id="offline-test-invalid")
        except ValueError:
            pass
        else:
            raise AssertionError("Une option hors limites a été acceptée.")
        db.fermer()


if __name__ == "__main__":
    test_synchronisation_sans_doublon()
    print("Synchronisation idempotente des quiz : OK")