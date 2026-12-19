import tempfile
import unittest
from pathlib import Path

from base_donnees import BaseDonnees


class QuizDatabaseTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "edusira-test.db"
        self.db = BaseDonnees(self.db_path)
        self.teacher_id = self.db.inscrire(
            "Professeur Test", "professeur@example.ci", "secret123",
            "enseignant", niveaux=["CM2"]
        )
        self.student_id = self.db.inscrire(
            "Eleve Test", "eleve@example.ci", "secret123",
            "eleve", niveau_etude="CM2"
        )
        code = self.db.code_rattachement_enseignant(self.teacher_id)
        self.db.associer_eleve(self.student_id, code)

    def tearDown(self):
        self.db.conn.close()
        self.temp_dir.cleanup()

    def test_global_quizzes_are_seeded_and_answers_are_hidden(self):
        quizzes = self.db.lister_quiz_eleve(self.student_id)
        self.assertGreaterEqual(len(quizzes), 3)
        quiz = self.db.obtenir_quiz_eleve(quizzes[0]["id"], self.student_id)
        self.assertTrue(quiz["questions"])
        for question in quiz["questions"]:
            self.assertEqual(len(question["options"]), 4)
            self.assertNotIn("bonne_reponse", question)
            self.assertNotIn("answer", question)

    def test_teacher_can_publish_quiz_and_student_can_submit_result(self):
        created = self.db.creer_quiz(
            self.teacher_id,
            "Révision des fractions",
            "Mathématiques",
            "CM2",
            "Petit exercice de révision.",
            [
                {"q": "Combien font 5 + 3 ?", "options": ["6", "7", "8", "9"], "answer": 2,
                 "explication": "5 unités et 3 unités font 8."},
                {"q": "Combien font 4 × 2 ?", "options": ["6", "8", "10", "12"], "answer": 1,
                 "explication": "Quatre groupes de deux font huit."},
            ],
            "draft",
        )
        self.assertEqual(created["statut"], "draft")
        self.assertFalse(any(q["id"] == created["id"] for q in self.db.lister_quiz_eleve(self.student_id)))
        self.assertTrue(self.db.changer_statut_quiz(created["id"], self.teacher_id, "published"))
        quiz = self.db.obtenir_quiz_eleve(created["id"], self.student_id)
        self.assertEqual(len(quiz["questions"]), 2)
        answer_map = {
            str(row["id"]): row["bonne_reponse"]
            for row in self.db.conn.execute(
                "SELECT id,bonne_reponse FROM quiz_questions WHERE quiz_id=?",
                (created["id"],)
            ).fetchall()
        }
        result = self.db.enregistrer_tentative_quiz(created["id"], self.student_id, answer_map)
        self.assertEqual(result["score"], 2)
        self.assertEqual(result["total"], 2)
        self.assertEqual(result["pourcentage"], 100.0)
        self.assertEqual(self.db.compter_quiz_eleve(self.student_id), 1)
        self.assertEqual(len(self.db.lister_tentatives_quiz_eleve(self.student_id)), 1)

    def test_quiz_requires_all_answers_and_preserves_result_history(self):
        quizzes = self.db.lister_quiz_eleve(self.student_id)
        quiz = self.db.obtenir_quiz_eleve(quizzes[0]["id"], self.student_id)
        with self.assertRaises(ValueError):
            self.db.enregistrer_tentative_quiz(quiz["id"], self.student_id, {})
        self.assertEqual(self.db.compter_quiz_eleve(self.student_id), 0)


if __name__ == "__main__":
    unittest.main()
