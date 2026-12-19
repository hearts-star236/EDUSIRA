"""Accès SQLite d'EDUSIRA : comptes, niveaux enseignés et suivi des élèves."""
from __future__ import annotations

import hashlib
import json
import hmac
import os
import re
import shutil
import sqlite3
import secrets
from collections import Counter
from pathlib import Path

DOSSIER = Path(__file__).resolve().parent
ANCIENNE_DB = DOSSIER / "nawoki.db"
SCHEMA = DOSSIER / "schema.sql"


def _copier_base_sqlite(source: str | Path, destination: str | Path) -> bool:
    """Copie une base SQLite de façon cohérente, y compris si elle utilise WAL.

    Une base déjà présente à destination n'est jamais remplacée.
    """
    source = Path(source)
    destination = Path(destination)
    if destination.exists() or not source.is_file():
        return False

    destination.parent.mkdir(parents=True, exist_ok=True)
    connexion_source = sqlite3.connect(f"{source.resolve().as_uri()}?mode=ro", uri=True)
    connexion_destination = sqlite3.connect(str(destination))
    try:
        connexion_source.backup(connexion_destination)
        connexion_destination.commit()
    except Exception:
        connexion_destination.close()
        connexion_source.close()
        try:
            destination.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    else:
        connexion_destination.close()
        connexion_source.close()
    return True


def _resoudre_chemin_base_donnees() -> Path:
    """Privilégie le disque Render /var/data et migre l'ancienne base sans l'écraser."""
    chemin_configure = os.environ.get("EDUSIRA_DB_PATH", "").strip()
    if chemin_configure:
        destination = Path(chemin_configure)
        if not destination.exists():
            for source in (DOSSIER / "edusira.db", ANCIENNE_DB):
                if source.resolve() != destination.resolve() and source.is_file():
                    _copier_base_sqlite(source, destination)
                    break
        return destination

    disque_render = Path("/var/data")
    if disque_render.is_dir() and os.access(disque_render, os.W_OK):
        destination = disque_render / "edusira.db"
        if not destination.exists():
            for source in (DOSSIER / "edusira.db", ANCIENNE_DB):
                if source.is_file():
                    _copier_base_sqlite(source, destination)
                    break
        return destination

    # Sans disque persistant monté, on conserve le comportement local historique.
    return DOSSIER / "edusira.db"


DB = _resoudre_chemin_base_donnees()
NIVEAUX = ("CP1", "CP2", "CE1", "CE2", "CM1", "CM2")
LANGUES = ("Français", "Dioula", "Baoulé", "Ebrié", "Bété", "Sénoufo", "Agni", "Attié", "Autre")
ROLES = ("eleve", "enseignant")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def hasher(mot_de_passe: str, sel: bytes | None = None, iterations: int = 200_000) -> str:
    sel = sel or os.urandom(16)
    resultat = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode("utf-8"), sel, iterations)
    return f"pbkdf2${iterations}${sel.hex()}${resultat.hex()}"


def verifier(mot_de_passe: str, valeur_stockee: str) -> bool:
    try:
        _, iterations, sel_hex, empreinte = valeur_stockee.split("$")
        resultat = hashlib.pbkdf2_hmac(
            "sha256", (mot_de_passe or "").encode("utf-8"), bytes.fromhex(sel_hex), int(iterations)
        )
    except (ValueError, TypeError, AttributeError):
        return False
    return hmac.compare_digest(resultat.hex(), empreinte)


def niveau_depuis_notes(pourcentages: list[float]):
    poids = range(1, len(pourcentages) + 1)
    moyenne = sum(note * poids_note for note, poids_note in zip(pourcentages, poids)) / sum(poids)
    niveau = "débutant" if moyenne < 50 else "moyen" if moyenne < 75 else "avancé"
    tendance = "stable"
    if len(pourcentages) >= 2:
        variation = pourcentages[-1] - pourcentages[0]
        if variation >= 10:
            tendance = "en progrès"
        elif variation <= -10:
            tendance = "en baisse"
    return round(moyenne, 1), niveau, tendance


class BaseDonnees:
    def __init__(self, chemin: str | Path = DB):
        chemin = Path(chemin)
        if not chemin.exists() and ANCIENNE_DB.exists() and chemin == DB:
            shutil.copy2(ANCIENNE_DB, chemin)
        chemin.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(chemin, timeout=30, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.execute("PRAGMA busy_timeout = 30000")
        self.conn.execute("PRAGMA journal_mode = WAL")
        self.conn.executescript(SCHEMA.read_text(encoding="utf-8"))
        self._assurer_colonnes_cours()
        self._assurer_colonnes_glossaire()
        self._assurer_colonnes_quiz()
        self._charger_glossaire_initial()
        self._charger_quiz_initial()

    def _assurer_colonnes_cours(self):
        """Ajoute les métadonnées nécessaires aux cours sans effacer les données existantes."""
        colonnes = {ligne[1] for ligne in self.conn.execute("PRAGMA table_info(cours)").fetchall()}
        migrations = {
            "chapitre": "TEXT",
            "lecon": "TEXT",
            "description": "TEXT",
            "statut": "TEXT NOT NULL DEFAULT 'draft'",
            "pdf_nom": "TEXT",
            "pdf_fichier": "TEXT",
        }
        with self.conn:
            for nom, definition in migrations.items():
                if nom not in colonnes:
                    self.conn.execute(f"ALTER TABLE cours ADD COLUMN {nom} {definition}")

    def _assurer_colonnes_glossaire(self):
        """Ajoute les métadonnées audio sans toucher aux autres tables."""
        colonnes = {ligne[1] for ligne in self.conn.execute("PRAGMA table_info(glossaire)").fetchall()}
        migrations = {
            "prononciation_note": "TEXT",
            "audio_fichier": "TEXT",
            "audio_source": "TEXT",
            "audio_licence": "TEXT",
            "audio_valide": "INTEGER NOT NULL DEFAULT 0",
        }
        with self.conn:
            for nom, definition in migrations.items():
                if nom not in colonnes:
                    self.conn.execute(f"ALTER TABLE glossaire ADD COLUMN {nom} {definition}")

    def _assurer_colonnes_quiz(self):
        """Ajoute la clé d'idempotence des tentatives hors ligne sans perdre l'historique."""
        colonnes = {ligne[1] for ligne in self.conn.execute("PRAGMA table_info(quiz_tentatives)").fetchall()}
        with self.conn:
            if "client_id" not in colonnes:
                self.conn.execute("ALTER TABLE quiz_tentatives ADD COLUMN client_id TEXT")
            self.conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_tentatives_client "
                "ON quiz_tentatives(eleve_id, client_id) WHERE client_id IS NOT NULL"
            )

    def _charger_glossaire_initial(self):
        """Importe le glossaire fourni, sans écraser les corrections ultérieures."""
        fichier = DOSSIER / "glossaire_dioula.json"
        if not fichier.is_file():
            return
        try:
            donnees = json.loads(fichier.read_text(encoding="utf-8"))
            entrees = donnees.get("entrees", [])
        except (OSError, json.JSONDecodeError, AttributeError):
            return
        lignes = []
        for entree in entrees:
            if not isinstance(entree, dict):
                continue
            francais = str(entree.get("francais") or "").strip()
            if not francais:
                continue
            statut = entree.get("statut")
            if statut not in {"valide_oralement", "a_confirmer", "a_completer"}:
                statut = "a_completer"
            lignes.append((
                str(donnees.get("langue_source") or "Français"),
                str(donnees.get("langue_cible") or "Dioula"),
                str(entree.get("categorie") or "Général"),
                francais,
                str(entree.get("dioula") or "").strip(),
                statut,
                str(entree.get("note") or donnees.get("source_note") or "").strip(),
                str(donnees.get("source") or "glossaire_dioula.pdf"),
                str(entree.get("prononciation_note") or "").strip() or None,
                str(entree.get("audio_fichier") or "").strip() or None,
                str(entree.get("audio_source") or "").strip() or None,
                str(entree.get("audio_licence") or "").strip() or None,
                1 if entree.get("audio_valide") is True else 0,
            ))
        if lignes:
            with self.conn:
                self.conn.executemany(
                    "INSERT OR IGNORE INTO glossaire "
                    "(langue_source,langue_cible,categorie,terme_fr,terme_dioula,statut,note,source_document,"
                    "prononciation_note,audio_fichier,audio_source,audio_licence,audio_valide) "
                    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    lignes,
                )

    def lister_glossaire(self, langue_cible="Dioula", statut=None):
        """Retourne les termes du glossaire, éventuellement filtrés par statut."""
        requete = (
            "SELECT id, langue_source, langue_cible, categorie, terme_fr, "
            "terme_dioula, statut, note, prononciation_note, audio_fichier, "
            "audio_source, audio_licence, audio_valide FROM glossaire WHERE langue_cible=?"
        )
        parametres = [langue_cible]
        if statut:
            requete += " AND statut=?"
            parametres.append(statut)
        requete += " ORDER BY categorie, terme_fr COLLATE NOCASE"
        lignes = self.conn.execute(requete, parametres).fetchall()
        resultat = []
        for ligne in lignes:
            entree = dict(ligne)
            entree["audio_disponible"] = bool(entree.get("audio_valide") and entree.get("audio_fichier"))
            resultat.append(entree)
        return resultat

    def obtenir_glossaire(self, identifiant):
        ligne = self.conn.execute(
            "SELECT id, langue_source, langue_cible, categorie, terme_fr, terme_dioula, "
            "statut, note, prononciation_note, audio_fichier, audio_source, audio_licence, audio_valide "
            "FROM glossaire WHERE id=? AND langue_cible='Dioula'",
            (identifiant,),
        ).fetchone()
        if not ligne:
            return None
        entree = dict(ligne)
        entree["audio_disponible"] = bool(entree.get("audio_valide") and entree.get("audio_fichier"))
        return entree

    def glossaire_valide(self, langue_cible="Dioula"):
        """N'expose à l'IA que les entrées marquées validées oralement."""
        return self.lister_glossaire(langue_cible, statut="valide_oralement")

    def fermer(self):
        self.conn.close()

    def _utilisateur_public(self, ligne):
        if not ligne:
            return None
        utilisateur = {champ: ligne[champ] for champ in (
            "id", "nom", "email", "role", "niveau_etude", "langue"
        )}
        utilisateur["niveaux"] = []
        if utilisateur["role"] == "enseignant":
            niveaux = self.conn.execute(
                "SELECT niveau FROM enseignant_niveaux WHERE user_id=?", (utilisateur["id"],)
            ).fetchall()
            utilisateur["niveaux"] = sorted(
                (element["niveau"] for element in niveaux), key=NIVEAUX.index
            )
        return utilisateur

    def utilisateur(self, identifiant):
        if identifiant is None:
            return None
        ligne = self.conn.execute("SELECT * FROM users WHERE id=?", (identifiant,)).fetchone()
        return self._utilisateur_public(ligne)

    def inscrire(self, nom, email, mot_de_passe, role, niveau_etude=None, niveaux=None, langue="Français", code_enseignant=None):
        nom = (nom or "").strip()
        email = (email or "").strip().lower()
        niveaux_valides = sorted({n for n in (niveaux or []) if n in NIVEAUX}, key=NIVEAUX.index)
        if not 2 <= len(nom) <= 80:
            raise ValueError("Entre ton nom et prénom.")
        if not EMAIL.match(email):
            raise ValueError("Adresse e-mail invalide.")
        if len(mot_de_passe or "") < 6:
            raise ValueError("Le mot de passe doit contenir au moins 6 caractères.")
        if role not in ROLES:
            raise ValueError("Choisis un type de compte.")
        if role == "eleve" and niveau_etude not in NIVEAUX:
            raise ValueError("Choisis ton niveau d'étude.")
        if role == "enseignant" and not niveaux_valides:
            raise ValueError("Choisis au moins un niveau enseigné.")
        if langue not in LANGUES:
            raise ValueError("Choisis une langue.")
        # Vérification explicite : un message « e-mail déjà utilisé » ne doit
        # être affiché que si cette adresse existe réellement dans users.
        existe_deja = self.conn.execute(
            "SELECT 1 FROM users WHERE email = ? COLLATE NOCASE LIMIT 1",
            (email,),
        ).fetchone()
        if existe_deja:
            raise ValueError("Cette adresse e-mail est déjà utilisée.")

        code_enseignant = (code_enseignant or "").strip().upper()
        enseignant_id = None
        if role == "eleve" and code_enseignant:
            ligne_enseignant = self.conn.execute(
                "SELECT ec.enseignant_id FROM enseignant_codes ec "
                "JOIN users u ON u.id=ec.enseignant_id "
                "WHERE ec.code=? AND u.role='enseignant'",
                (code_enseignant,),
            ).fetchone()
            if not ligne_enseignant:
                raise ValueError("Code de professeur invalide. Vérifie le code communiqué par ton enseignant.")
            enseignant_id = ligne_enseignant["enseignant_id"]
            niveau_enseigne = self.conn.execute(
                "SELECT 1 FROM enseignant_niveaux WHERE user_id=? AND niveau=?",
                (enseignant_id, niveau_etude),
            ).fetchone()
            if not niveau_enseigne:
                raise ValueError("Ce professeur n'enseigne pas le niveau sélectionné. Vérifie ta classe ou demande son code adapté.")

        try:
            with self.conn:
                curseur = self.conn.execute(
                    "INSERT INTO users(nom,email,mdp,role,niveau_etude,langue) VALUES(?,?,?,?,?,?)",
                    (nom, email, hasher(mot_de_passe), role,
                     niveau_etude if role == "eleve" else None,
                     langue if role == "eleve" else "Français"),
                )
                identifiant = curseur.lastrowid
                if role == "enseignant":
                    self.conn.executemany(
                        "INSERT INTO enseignant_niveaux(user_id,niveau) VALUES(?,?)",
                        [(identifiant, niveau) for niveau in niveaux_valides],
                    )
                elif enseignant_id is not None:
                    self.conn.execute(
                        "INSERT INTO eleves_enseignants(eleve_id,enseignant_id) VALUES(?,?)",
                        (identifiant, enseignant_id),
                    )
        except sqlite3.IntegrityError as erreur:
            detail = str(erreur).lower()
            # SQLite précise la colonne responsable. Ne jamais assimiler
            # toutes les erreurs UNIQUE à un doublon d'adresse e-mail.
            if "unique constraint failed: users.email" in detail:
                raise ValueError("Cette adresse e-mail est déjà utilisée.") from erreur
            if "unique constraint failed: enseignant_niveaux.user_id, enseignant_niveaux.niveau" in detail:
                raise ValueError(
                    "Un même niveau a été enregistré plusieurs fois. "
                    "Actualise le formulaire et réessaie."
                ) from erreur
            raise ValueError(
                "Une contrainte de la base de données a bloqué l'inscription. "
                "Aucun compte n'a été créé. Réessaie ou contacte l'administrateur."
            ) from erreur
        if role == "enseignant":
            self.code_rattachement_enseignant(identifiant)
        return identifiant

    def code_rattachement_enseignant(self, enseignant_id):
        """Retourne le code de classe stable du professeur, en le créant si besoin."""
        enseignant = self.conn.execute(
            "SELECT id FROM users WHERE id=? AND role='enseignant'", (enseignant_id,)
        ).fetchone()
        if not enseignant:
            raise ValueError("Compte enseignant introuvable.")
        existant = self.conn.execute(
            "SELECT code FROM enseignant_codes WHERE enseignant_id=?", (enseignant_id,)
        ).fetchone()
        if existant:
            return existant["code"]
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        for _ in range(20):
            code = "CL-" + "".join(secrets.choice(alphabet) for _ in range(7))
            try:
                with self.conn:
                    self.conn.execute(
                        "INSERT INTO enseignant_codes(enseignant_id,code) VALUES(?,?)",
                        (enseignant_id, code),
                    )
                return code
            except sqlite3.IntegrityError:
                existant = self.conn.execute(
                    "SELECT code FROM enseignant_codes WHERE enseignant_id=?", (enseignant_id,)
                ).fetchone()
                if existant:
                    return existant["code"]
        raise RuntimeError("Impossible de générer un code de rattachement unique.")

    def associer_eleve(self, eleve_id, code_enseignant):
        """Rattache un compte élève existant à un enseignant via son code de classe."""
        code = (code_enseignant or "").strip().upper()
        if not code:
            raise ValueError("Saisis le code de rattachement de ton professeur.")
        eleve = self.conn.execute(
            "SELECT id,role,niveau_etude FROM users WHERE id=?", (eleve_id,)
        ).fetchone()
        if not eleve or eleve["role"] != "eleve":
            raise ValueError("Ce compte n'est pas un compte élève.")
        enseignant = self.conn.execute(
            "SELECT ec.enseignant_id,u.nom FROM enseignant_codes ec "
            "JOIN users u ON u.id=ec.enseignant_id "
            "WHERE ec.code=? AND u.role='enseignant'", (code,)
        ).fetchone()
        if not enseignant:
            raise ValueError("Code de professeur invalide. Vérifie le code communiqué par ton enseignant.")
        niveau_enseigne = self.conn.execute(
            "SELECT 1 FROM enseignant_niveaux WHERE user_id=? AND niveau=?",
            (enseignant["enseignant_id"], eleve["niveau_etude"]),
        ).fetchone()
        if not niveau_enseigne:
            raise ValueError("Ce professeur n'enseigne pas ton niveau scolaire.")
        deja = self.conn.execute(
            "SELECT enseignant_id FROM eleves_enseignants WHERE eleve_id=?", (eleve_id,)
        ).fetchone()
        if deja:
            if deja["enseignant_id"] == enseignant["enseignant_id"]:
                return {"enseignant_id": enseignant["enseignant_id"], "enseignant_nom": enseignant["nom"]}
            raise ValueError("Ton compte est déjà rattaché à un autre professeur. Contacte l'administrateur pour le modifier.")
        with self.conn:
            self.conn.execute(
                "INSERT INTO eleves_enseignants(eleve_id,enseignant_id) VALUES(?,?)",
                (eleve_id, enseignant["enseignant_id"]),
            )
        return {"enseignant_id": enseignant["enseignant_id"], "enseignant_nom": enseignant["nom"]}

    def rattachement_eleve(self, eleve_id):
        ligne = self.conn.execute(
            "SELECT u.id,u.nom,u.email,u.niveau_etude,t.id AS enseignant_id,t.nom AS enseignant_nom "
            "FROM users u LEFT JOIN eleves_enseignants ee ON ee.eleve_id=u.id "
            "LEFT JOIN users t ON t.id=ee.enseignant_id "
            "WHERE u.id=? AND u.role='eleve'", (eleve_id,)
        ).fetchone()
        return dict(ligne) if ligne else None

    def eleves_par_enseignant(self, enseignant_id):
        """Ne retourne que les élèves explicitement rattachés à cet enseignant."""
        lignes = self.conn.execute(
            "SELECT u.id,u.nom,u.email,u.niveau_etude,u.cree_le "
            "FROM eleves_enseignants ee JOIN users u ON u.id=ee.eleve_id "
            "WHERE ee.enseignant_id=? AND u.role='eleve' "
            "ORDER BY u.niveau_etude,u.nom COLLATE NOCASE",
            (enseignant_id,),
        ).fetchall()
        resultat = []
        for ligne in lignes:
            bilan = self.evaluer_niveau(ligne["id"])
            resultat.append({
                "id": ligne["id"],
                "nom": ligne["nom"],
                "email": ligne["email"],
                "niveau_etude": ligne["niveau_etude"],
                "moyenne": bilan["moyenne"] if bilan else None,
                "niveau": bilan["niveau"] if bilan else "non évalué",
                "tendance": bilan["tendance"] if bilan else "à évaluer",
                "nb_evaluations": bilan["nb_evaluations"] if bilan else 0,
            })
        return resultat

    def connecter(self, email, mot_de_passe):
        ligne = self.conn.execute(
            "SELECT * FROM users WHERE email=?", ((email or "").strip().lower(),)
        ).fetchone()
        if ligne and verifier(mot_de_passe or "", ligne["mdp"]):
            return self._utilisateur_public(ligne)
        return None

    def _charger_quiz_initial(self):
        """Ajoute les quiz de départ une seule fois, sans écraser les quiz modifiés."""
        quiz_initiaux = [
            ("maths", "Mathématiques", [
                ("Quelle est la valeur de 3/4 + 1/4 ?", ["1/2", "1", "4/8", "2"], 1),
                ("Combien font 12 × 8 ?", ["84", "96", "104", "88"], 1),
            ]),
            ("francais", "Français", [
                ("Quel est le pluriel de « cheval » ?", ["chevals", "chevaux", "chevaus", "chevax"], 1),
                ("Dans « Il mange une pomme », quel est le verbe ?", ["Il", "mange", "une", "pomme"], 1),
            ]),
            ("histgeo", "Histoire-Géographie", [
                ("Quel est le plus grand continent du monde ?", ["Afrique", "Amérique", "Asie", "Europe"], 2),
                ("Quelle est la capitale politique de la Côte d'Ivoire ?", ["Abidjan", "Bouaké", "Yamoussoukro", "San-Pédro"], 2),
            ]),
        ]
        with self.conn:
            for slug, titre, questions in quiz_initiaux:
                self.conn.execute(
                    "INSERT OR IGNORE INTO quiz(titre,matiere,slug,est_publie) VALUES(?,?,?,1)",
                    (titre, titre, slug),
                )
                quiz = self.conn.execute("SELECT id FROM quiz WHERE slug=?", (slug,)).fetchone()
                if not quiz:
                    continue
                for position, (enonce, options, bonne_reponse) in enumerate(questions, start=1):
                    self.conn.execute(
                        "INSERT OR IGNORE INTO quiz_questions(quiz_id,position,enonce,options_json,bonne_reponse) "
                        "VALUES(?,?,?,?,?)",
                        (quiz["id"], position, enonce, json.dumps(options, ensure_ascii=False), bonne_reponse),
                    )

    def lister_quiz_eleve(self, eleve_id):
        """Liste les quiz publics et ceux de l'enseignant auquel l'élève est rattaché."""
        rattachement = self.conn.execute(
            "SELECT enseignant_id FROM eleves_enseignants WHERE eleve_id=?", (eleve_id,)
        ).fetchone()
        enseignant_id = rattachement["enseignant_id"] if rattachement else None
        lignes = self.conn.execute(
            "SELECT q.id,q.titre,q.matiere,q.slug,COUNT(qq.id) AS nb_questions "
            "FROM quiz q LEFT JOIN quiz_questions qq ON qq.quiz_id=q.id "
            "WHERE q.est_publie=1 AND (q.enseignant_id IS NULL OR q.enseignant_id=?) "
            "GROUP BY q.id ORDER BY q.enseignant_id IS NOT NULL,q.titre COLLATE NOCASE",
            (enseignant_id,),
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def obtenir_quiz_eleve(self, quiz_id, eleve_id):
        rattachement = self.conn.execute(
            "SELECT enseignant_id FROM eleves_enseignants WHERE eleve_id=?", (eleve_id,)
        ).fetchone()
        enseignant_id = rattachement["enseignant_id"] if rattachement else None
        quiz = self.conn.execute(
            "SELECT id,titre,matiere,slug FROM quiz WHERE id=? AND est_publie=1 "
            "AND (enseignant_id IS NULL OR enseignant_id=?)",
            (quiz_id, enseignant_id),
        ).fetchone()
        if not quiz:
            return None
        questions = self.conn.execute(
            "SELECT id,position,enonce,options_json FROM quiz_questions WHERE quiz_id=? ORDER BY position,id",
            (quiz_id,),
        ).fetchall()
        return {
            **dict(quiz),
            "questions": [
                {"id": q["id"], "position": q["position"], "enonce": q["enonce"],
                 "options": json.loads(q["options_json"])}
                for q in questions
            ],
        }

    def enregistrer_tentative_quiz(self, quiz_id, eleve_id, reponses, client_id=None):
        quiz = self.obtenir_quiz_eleve(quiz_id, eleve_id)
        if not quiz or not quiz["questions"]:
            raise ValueError("Ce quiz n'est pas disponible.")
        if not isinstance(reponses, dict):
            raise ValueError("Les réponses envoyées sont invalides.")
        if client_id is not None:
            if not isinstance(client_id, str) or not re.fullmatch(r"[A-Za-z0-9-]{1,80}", client_id):
                raise ValueError("L'identifiant de synchronisation est invalide.")
            existante = self.conn.execute(
                "SELECT id,score,total FROM quiz_tentatives WHERE eleve_id=? AND client_id=?",
                (eleve_id, client_id),
            ).fetchone()
            if existante:
                return {"tentative_id": existante["id"], "score": existante["score"],
                        "total": existante["total"],
                        "pourcentage": round(100 * existante["score"] / existante["total"], 1),
                        "deja_enregistree": True}
        questions = self.conn.execute(
            "SELECT id,bonne_reponse,options_json FROM quiz_questions WHERE quiz_id=? ORDER BY position,id",
            (quiz_id,),
        ).fetchall()
        ids = {str(q["id"]) for q in questions}
        if set(reponses.keys()) != ids:
            raise ValueError("Réponds à toutes les questions avant de valider.")
        score = 0
        lignes_reponses = []
        for question in questions:
            valeur = reponses.get(str(question["id"]))
            options = json.loads(question["options_json"])
            if isinstance(valeur, bool) or not isinstance(valeur, int):
                raise ValueError("Une réponse est invalide.")
            if valeur < 0 or valeur >= len(options):
                raise ValueError("Une réponse est invalide.")
            correcte = valeur == question["bonne_reponse"]
            score += int(correcte)
            lignes_reponses.append((question["id"], valeur, int(correcte)))
        try:
            with self.conn:
                curseur = self.conn.execute(
                    "INSERT INTO quiz_tentatives(quiz_id,eleve_id,score,total,client_id) VALUES(?,?,?,?,?)",
                    (quiz_id, eleve_id, score, len(questions), client_id),
                )
                tentative_id = curseur.lastrowid
                self.conn.executemany(
                    "INSERT INTO quiz_reponses(tentative_id,question_id,reponse,est_correcte) VALUES(?,?,?,?)",
                    [(tentative_id, *ligne) for ligne in lignes_reponses],
                )
        except sqlite3.IntegrityError:
            if client_id is None:
                raise
            existante = self.conn.execute(
                "SELECT id,score,total FROM quiz_tentatives WHERE eleve_id=? AND client_id=?",
                (eleve_id, client_id),
            ).fetchone()
            if not existante:
                raise
            return {"tentative_id": existante["id"], "score": existante["score"],
                    "total": existante["total"],
                    "pourcentage": round(100 * existante["score"] / existante["total"], 1),
                    "deja_enregistree": True}
        return {"tentative_id": tentative_id, "score": score, "total": len(questions),
                "pourcentage": round(100 * score / len(questions), 1)}

    def historique_quiz_eleve(self, eleve_id):
        lignes = self.conn.execute(
            "SELECT t.id,t.date,t.score,t.total,q.titre AS quiz_titre,q.matiere "
            "FROM quiz_tentatives t JOIN quiz q ON q.id=t.quiz_id "
            "WHERE t.eleve_id=? ORDER BY t.date DESC,t.id DESC LIMIT 50",
            (eleve_id,),
        ).fetchall()
        return [dict(ligne) | {"pourcentage": round(100 * ligne["score"] / ligne["total"], 1)}
                for ligne in lignes]

    def resultats_quiz_enseignant(self, enseignant_id):
        lignes = self.conn.execute(
            "SELECT t.id,t.date,t.score,t.total,q.titre AS quiz_titre,q.matiere,"
            "u.id AS eleve_id,u.nom AS eleve_nom,u.niveau_etude "
            "FROM quiz_tentatives t JOIN quiz q ON q.id=t.quiz_id "
            "JOIN users u ON u.id=t.eleve_id "
            "JOIN eleves_enseignants ee ON ee.eleve_id=u.id "
            "WHERE ee.enseignant_id=? ORDER BY t.date DESC,t.id DESC LIMIT 200",
            (enseignant_id,),
        ).fetchall()
        return [dict(ligne) | {"pourcentage": round(100 * ligne["score"] / ligne["total"], 1)}
                for ligne in lignes]

    def evaluer_niveau(self, identifiant_eleve):
        anciennes = self.conn.execute(
            "SELECT score,total,date AS ordre FROM evaluations WHERE eleve_id=?",
            (identifiant_eleve,),
        ).fetchall()
        quiz = self.conn.execute(
            "SELECT score,total,date AS ordre FROM quiz_tentatives WHERE eleve_id=?",
            (identifiant_eleve,),
        ).fetchall()
        lignes = sorted([*anciennes, *quiz], key=lambda ligne: ligne["ordre"] or "")
        if not lignes:
            return None
        pourcentages = [100 * ligne["score"] / ligne["total"] for ligne in lignes if ligne["total"]]
        if not pourcentages:
            return None
        moyenne, niveau, tendance = niveau_depuis_notes(pourcentages)
        return {
            "eleve_id": identifiant_eleve,
            "moyenne": moyenne,
            "niveau": niveau,
            "tendance": tendance,
            "nb_evaluations": len(pourcentages),
        }

    def creer_cours(self, enseignant_id, titre, matiere, niveau, chapitre, lecon,
                    description, statut, pdf_nom=None, pdf_fichier=None):
        titre = (titre or "").strip()
        matiere = (matiere or "").strip()
        niveau = (niveau or "").strip().upper()
        chapitre = (chapitre or "").strip()
        lecon = (lecon or "").strip()
        description = (description or "").strip()
        statut = (statut or "draft").strip().lower()
        if not 3 <= len(titre) <= 150:
            raise ValueError("Le titre du cours doit contenir entre 3 et 150 caractères.")
        if not matiere or len(matiere) > 80:
            raise ValueError("Choisis une matière valide.")
        if niveau not in NIVEAUX:
            raise ValueError("Choisis un niveau scolaire valide.")
        if statut not in {"draft", "published"}:
            raise ValueError("Le statut du cours est invalide.")
        enseignant = self.conn.execute(
            "SELECT 1 FROM users WHERE id=? AND role='enseignant'", (enseignant_id,)
        ).fetchone()
        if not enseignant:
            raise ValueError("Compte enseignant introuvable.")
        niveau_autorise = self.conn.execute(
            "SELECT 1 FROM enseignant_niveaux WHERE user_id=? AND niveau=?",
            (enseignant_id, niveau),
        ).fetchone()
        if not niveau_autorise:
            raise ValueError("Tu ne peux publier un cours que pour un niveau que tu enseignes.")
        texte = "\n".join(part for part in (chapitre, lecon, description) if part).strip() or titre
        with self.conn:
            curseur = self.conn.execute(
                "INSERT INTO cours(titre,matiere,texte_fr,niveau_scolaire,auteur_id,chapitre,lecon,description,statut,pdf_nom,pdf_fichier) "
                "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (titre, matiere, texte, niveau, enseignant_id, chapitre, lecon, description,
                 statut, pdf_nom, pdf_fichier),
            )
        return self.obtenir_cours_enseignant(curseur.lastrowid, enseignant_id)

    def obtenir_cours_enseignant(self, cours_id, enseignant_id):
        ligne = self.conn.execute(
            "SELECT id,titre,matiere,texte_fr,niveau_scolaire,chapitre,lecon,description,statut,pdf_nom,pdf_fichier,cree_le "
            "FROM cours WHERE id=? AND auteur_id=?",
            (cours_id, enseignant_id),
        ).fetchone()
        return dict(ligne) if ligne else None

    def lister_cours_enseignant(self, enseignant_id):
        lignes = self.conn.execute(
            "SELECT id,titre,matiere,texte_fr,niveau_scolaire,chapitre,lecon,description,statut,pdf_nom,pdf_fichier,cree_le "
            "FROM cours WHERE auteur_id=? ORDER BY cree_le DESC,id DESC", (enseignant_id,)
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def changer_statut_cours(self, cours_id, enseignant_id, statut):
        if statut not in {"draft", "published"}:
            raise ValueError("Statut invalide.")
        with self.conn:
            curseur = self.conn.execute(
                "UPDATE cours SET statut=? WHERE id=? AND auteur_id=?",
                (statut, cours_id, enseignant_id),
            )
        return curseur.rowcount > 0

    def supprimer_cours(self, cours_id, enseignant_id):
        ligne = self.obtenir_cours_enseignant(cours_id, enseignant_id)
        if not ligne:
            return None
        nombre_evaluations = self.conn.execute(
            "SELECT COUNT(*) FROM evaluations WHERE cours_id=?", (cours_id,)
        ).fetchone()[0]
        if nombre_evaluations:
            raise ValueError(
                "Ce cours est déjà lié à une ou plusieurs évaluations. "
                "Dépublie-le plutôt que de le supprimer afin de conserver les résultats des élèves."
            )
        with self.conn:
            self.conn.execute("DELETE FROM cours WHERE id=? AND auteur_id=?", (cours_id, enseignant_id))
        return ligne

    def lister_cours_eleve(self, eleve_id):
        ligne_eleve = self.conn.execute(
            "SELECT u.niveau_etude,ee.enseignant_id FROM users u "
            "JOIN eleves_enseignants ee ON ee.eleve_id=u.id "
            "WHERE u.id=? AND u.role='eleve'", (eleve_id,)
        ).fetchone()
        if not ligne_eleve:
            return []
        lignes = self.conn.execute(
            "SELECT c.id,c.titre,c.matiere,c.texte_fr,c.niveau_scolaire,c.chapitre,c.lecon,c.description,"
            "c.pdf_nom,c.cree_le,u.nom AS enseignant_nom "
            "FROM cours c JOIN users u ON u.id=c.auteur_id "
            "WHERE c.auteur_id=? AND c.statut='published' "
            "AND (c.niveau_scolaire IS NULL OR c.niveau_scolaire=?) "
            "ORDER BY c.cree_le DESC,c.id DESC",
            (ligne_eleve["enseignant_id"], ligne_eleve["niveau_etude"]),
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def document_cours_eleve(self, cours_id, eleve_id):
        ligne = self.conn.execute(
            "SELECT c.id,c.pdf_nom,c.pdf_fichier FROM cours c "
            "JOIN eleves_enseignants ee ON ee.enseignant_id=c.auteur_id "
            "JOIN users e ON e.id=ee.eleve_id "
            "WHERE c.id=? AND e.id=? AND e.role='eleve' AND c.statut='published' "
            "AND (c.niveau_scolaire IS NULL OR c.niveau_scolaire=e.niveau_etude)",
            (cours_id, eleve_id),
        ).fetchone()
        return dict(ligne) if ligne else None

    def eleves_par_niveaux(self, niveaux):
        niveaux = [niveau for niveau in (niveaux or []) if niveau in NIVEAUX]
        if not niveaux:
            return []
        placeholders = ",".join("?" for _ in niveaux)
        lignes = self.conn.execute(
            f"SELECT id,nom,email,niveau_etude,cree_le FROM users "
            f"WHERE role='eleve' AND niveau_etude IN ({placeholders}) "
            "ORDER BY niveau_etude,nom COLLATE NOCASE",
            niveaux,
        ).fetchall()
        resultat = []
        for ligne in lignes:
            bilan = self.evaluer_niveau(ligne["id"])
            resultat.append({
                "id": ligne["id"],
                "nom": ligne["nom"],
                "email": ligne["email"],
                "niveau_etude": ligne["niveau_etude"],
                "moyenne": bilan["moyenne"] if bilan else None,
                "niveau": bilan["niveau"] if bilan else "non évalué",
                "tendance": bilan["tendance"] if bilan else "à évaluer",
                "nb_evaluations": bilan["nb_evaluations"] if bilan else 0,
            })
        return resultat

    def bilan_classe(self, niveaux):
        eleves = self.eleves_par_niveaux(niveaux)
        notes = [eleve["moyenne"] for eleve in eleves if eleve["moyenne"] is not None]
        repartition = Counter(eleve["niveau"] for eleve in eleves if eleve["moyenne"] is not None)
        return {
            "nb_eleves": len(eleves),
            "evalues": len(notes),
            "moyenne_generale": round(sum(notes) / len(notes), 1) if notes else None,
            "repartition": dict(repartition),
        }
