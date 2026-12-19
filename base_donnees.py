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
DB = Path(os.environ.get("EDUSIRA_DB_PATH", str(DOSSIER / "edusira.db")))
ANCIENNE_DB = DOSSIER / "nawoki.db"
SCHEMA = DOSSIER / "schema.sql"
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
        with self.conn:
            self.conn.execute(
                "CREATE TABLE IF NOT EXISTS neon_auth_links ("
                "neon_user_id TEXT PRIMARY KEY, "
                "user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, "
                "email_at_link TEXT NOT NULL, "
                "linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
            )
        self._assurer_colonnes_cours()
        self._assurer_colonnes_glossaire()
        self._charger_glossaire_initial()
        self._assurer_tables_quiz()
        self._charger_quiz_exemples()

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

    def utilisateur_par_email(self, email):
        email = str(email or "").strip().lower()
        if not email:
            return None
        ligne = self.conn.execute(
            "SELECT * FROM users WHERE email=? COLLATE NOCASE LIMIT 1",
            (email,),
        ).fetchone()
        return self._utilisateur_public(ligne)

    def utilisateur_neon(self, neon_user_id):
        """Retourne le profil EDUSIRA lié à un identifiant Managed Better Auth."""
        if not neon_user_id:
            return None
        ligne = self.conn.execute(
            "SELECT u.* FROM users u "
            "JOIN neon_auth_links n ON n.user_id=u.id "
            "WHERE n.neon_user_id=?",
            (neon_user_id,),
        ).fetchone()
        return self._utilisateur_public(ligne)

    def identite_neon_liee(self, user_id):
        """Indique si un profil local est déjà rattaché à une identité Neon."""
        if user_id is None:
            return False
        ligne = self.conn.execute(
            "SELECT 1 FROM neon_auth_links WHERE user_id=? LIMIT 1",
            (user_id,),
        ).fetchone()
        return bool(ligne)

    def lier_identite_neon(self, neon_user_id, email, user_id=None):
        """Relie une identité Neon à un profil existant sans modifier les données du profil."""
        neon_user_id = str(neon_user_id or "").strip()
        email = str(email or "").strip().lower()
        if not neon_user_id or not email:
            raise ValueError("Identité Neon incomplète.")

        deja_lie = self.utilisateur_neon(neon_user_id)
        if deja_lie:
            if user_id is not None and deja_lie["id"] != user_id:
                raise ValueError("Cette identité Neon est déjà associée à un autre profil EDUSIRA.")
            return deja_lie

        if user_id is None:
            ligne = self.conn.execute(
                "SELECT * FROM users WHERE email=? COLLATE NOCASE LIMIT 1",
                (email,),
            ).fetchone()
        else:
            ligne = self.conn.execute(
                "SELECT * FROM users WHERE id=? LIMIT 1",
                (user_id,),
            ).fetchone()
        if not ligne:
            raise ValueError("Profil EDUSIRA introuvable pour cette identité.")

        lien_existant = self.conn.execute(
            "SELECT neon_user_id FROM neon_auth_links WHERE user_id=? LIMIT 1",
            (ligne["id"],),
        ).fetchone()
        if lien_existant and lien_existant["neon_user_id"] != neon_user_id:
            raise ValueError("Ce profil EDUSIRA est déjà relié à un autre compte Neon.")

        try:
            with self.conn:
                self.conn.execute(
                    "INSERT INTO neon_auth_links(neon_user_id,user_id,email_at_link) VALUES(?,?,?)",
                    (neon_user_id, ligne["id"], email),
                )
        except sqlite3.IntegrityError as erreur:
            raise ValueError("Cette identité Neon ou ce profil est déjà relié.") from erreur
        return self.utilisateur(ligne["id"])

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

    def evaluer_niveau(self, identifiant_eleve):
        lignes = self.conn.execute(
            "SELECT score,total,date AS date_eval,id AS source_id FROM evaluations WHERE eleve_id=? "
            "UNION ALL "
            "SELECT score,total,cree_le AS date_eval,id AS source_id FROM quiz_tentatives WHERE eleve_id=? "
            "ORDER BY date_eval,source_id",
            (identifiant_eleve, identifiant_eleve),
        ).fetchall()
        if not lignes:
            return None
        pourcentages = [100 * ligne["score"] / ligne["total"] for ligne in lignes]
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


    def _assurer_tables_quiz(self):
        """Crée les tables de quiz sans modifier ni supprimer les anciennes données."""
        self.conn.executescript("""
            CREATE TABLE IF NOT EXISTS quiz (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                auteur_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                titre TEXT NOT NULL,
                matiere TEXT NOT NULL,
                niveau_scolaire TEXT,
                description TEXT NOT NULL DEFAULT '',
                statut TEXT NOT NULL DEFAULT 'draft' CHECK (statut IN ('draft','published')),
                est_global INTEGER NOT NULL DEFAULT 0 CHECK (est_global IN (0,1)),
                cree_le TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS quiz_questions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                quiz_id INTEGER NOT NULL REFERENCES quiz(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                question TEXT NOT NULL,
                options_json TEXT NOT NULL,
                bonne_reponse INTEGER NOT NULL CHECK (bonne_reponse BETWEEN 0 AND 3),
                explication TEXT NOT NULL DEFAULT '',
                UNIQUE(quiz_id, position)
            );
            CREATE TABLE IF NOT EXISTS quiz_tentatives (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                quiz_id INTEGER NOT NULL REFERENCES quiz(id) ON DELETE CASCADE,
                eleve_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                score INTEGER NOT NULL,
                total INTEGER NOT NULL CHECK (total > 0),
                pourcentage REAL NOT NULL,
                reponses_json TEXT NOT NULL DEFAULT '{}',
                cree_le TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE INDEX IF NOT EXISTS idx_quiz_auteur_statut
                ON quiz(auteur_id, statut, niveau_scolaire);
            CREATE INDEX IF NOT EXISTS idx_quiz_tentatives_eleve
                ON quiz_tentatives(eleve_id, cree_le);
        """)

    def _charger_quiz_exemples(self):
        """Ajoute une première série de quiz globaux, une seule fois, sans doublons."""
        exemples = [
            ("Mathématiques", "maths", "Fractions, calcul mental et logique.", [
                ("Quelle est la valeur de 3/4 + 1/4 ?", ["1/2", "1", "4/8", "2"], 1,
                 "3/4 + 1/4 = 4/4, soit 1."),
                ("Combien font 12 × 8 ?", ["84", "96", "104", "88"], 1,
                 "12 groupes de 8 font 96.")
            ]),
            ("Français", "francais", "Grammaire, conjugaison et orthographe.", [
                ("Quel est le pluriel de « cheval » ?", ["chevals", "chevaux", "chevaus", "chevax"], 1,
                 "Le pluriel usuel de « cheval » est « chevaux »."),
                ("Dans « Il mange une pomme », quel est le verbe ?", ["Il", "mange", "une", "pomme"], 1,
                 "« Mange » exprime l'action : c'est le verbe.")
            ]),
            ("Histoire-Géographie", "histgeo", "Géographie, histoire et repères de Côte d'Ivoire.", [
                ("Quel est le plus grand continent du monde ?", ["Afrique", "Amérique", "Asie", "Europe"], 2,
                 "L'Asie est le plus grand continent par sa superficie."),
                ("Quelle est la capitale politique de la Côte d'Ivoire ?", ["Abidjan", "Bouaké", "Yamoussoukro", "San-Pédro"], 2,
                 "Yamoussoukro est la capitale politique et administrative.")
            ])
        ]
        with self.conn:
            for titre, matiere, description, questions in exemples:
                existe = self.conn.execute(
                    "SELECT id FROM quiz WHERE est_global=1 AND matiere=? LIMIT 1", (matiere,)
                ).fetchone()
                if existe:
                    continue
                curseur = self.conn.execute(
                    "INSERT INTO quiz(auteur_id,titre,matiere,niveau_scolaire,description,statut,est_global) "
                    "VALUES(NULL,?,?,NULL,?,'published',1)",
                    (titre, matiere, description)
                )
                for position, (question, options, bonne_reponse, explication) in enumerate(questions, start=1):
                    self.conn.execute(
                        "INSERT INTO quiz_questions(quiz_id,position,question,options_json,bonne_reponse,explication) "
                        "VALUES(?,?,?,?,?,?)",
                        (curseur.lastrowid, position, question, json.dumps(options, ensure_ascii=False),
                         bonne_reponse, explication)
                    )

    def creer_quiz(self, enseignant_id, titre, matiere, niveau, description, questions, statut="draft"):
        titre = str(titre or "").strip()
        matiere = str(matiere or "").strip()
        niveau = str(niveau or "").strip().upper()
        description = str(description or "").strip()
        statut = str(statut or "draft").strip().lower()
        if not 3 <= len(titre) <= 120:
            raise ValueError("Le titre du quiz doit contenir entre 3 et 120 caractères.")
        if not matiere or len(matiere) > 80:
            raise ValueError("Renseigne une matière valide.")
        if niveau not in NIVEAUX:
            raise ValueError("Choisis un niveau scolaire valide.")
        if statut not in {"draft", "published"}:
            raise ValueError("Le statut du quiz est invalide.")
        if not isinstance(questions, list) or not 2 <= len(questions) <= 20:
            raise ValueError("Un quiz doit contenir entre 2 et 20 questions.")
        enseignant = self.conn.execute(
            "SELECT 1 FROM users WHERE id=? AND role='enseignant'", (enseignant_id,)
        ).fetchone()
        autorisation = self.conn.execute(
            "SELECT 1 FROM enseignant_niveaux WHERE user_id=? AND niveau=?",
            (enseignant_id, niveau)
        ).fetchone()
        if not enseignant or not autorisation:
            raise ValueError("Tu ne peux créer un quiz que pour un niveau que tu enseignes.")
        nettoyees = []
        for index, element in enumerate(questions, start=1):
            if not isinstance(element, dict):
                raise ValueError(f"La question {index} est invalide.")
            question = str(element.get("q") or "").strip()
            options = element.get("options")
            try:
                bonne = int(element.get("answer"))
            except (TypeError, ValueError):
                bonne = -1
            explication = str(element.get("explication") or "").strip()[:600]
            if not question or len(question) > 600:
                raise ValueError(f"Renseigne la question {index} (600 caractères maximum).")
            if not isinstance(options, list) or len(options) != 4:
                raise ValueError(f"La question {index} doit avoir exactement quatre réponses.")
            options = [str(option or "").strip() for option in options]
            if any(not option or len(option) > 240 for option in options):
                raise ValueError(f"Les quatre réponses de la question {index} sont obligatoires.")
            if bonne not in range(4):
                raise ValueError(f"Choisis la bonne réponse de la question {index}.")
            nettoyees.append((question, options, bonne, explication))
        with self.conn:
            curseur = self.conn.execute(
                "INSERT INTO quiz(auteur_id,titre,matiere,niveau_scolaire,description,statut) "
                "VALUES(?,?,?,?,?,?)",
                (enseignant_id, titre, matiere, niveau, description, statut)
            )
            quiz_id = curseur.lastrowid
            for position, (question, options, bonne, explication) in enumerate(nettoyees, start=1):
                self.conn.execute(
                    "INSERT INTO quiz_questions(quiz_id,position,question,options_json,bonne_reponse,explication) "
                    "VALUES(?,?,?,?,?,?)",
                    (quiz_id, position, question, json.dumps(options, ensure_ascii=False), bonne, explication)
                )
        return self.obtenir_quiz_enseignant(quiz_id, enseignant_id)

    def obtenir_quiz_enseignant(self, quiz_id, enseignant_id):
        ligne = self.conn.execute(
            "SELECT q.id,q.titre,q.matiere,q.niveau_scolaire,q.description,q.statut,q.cree_le,"
            "(SELECT COUNT(*) FROM quiz_questions x WHERE x.quiz_id=q.id) AS nb_questions,"
            "(SELECT COUNT(*) FROM quiz_tentatives t WHERE t.quiz_id=q.id) AS nb_tentatives "
            "FROM quiz q WHERE q.id=? AND q.auteur_id=?",
            (quiz_id, enseignant_id)
        ).fetchone()
        return dict(ligne) if ligne else None

    def lister_quiz_enseignant(self, enseignant_id):
        lignes = self.conn.execute(
            "SELECT q.id,q.titre,q.matiere,q.niveau_scolaire,q.description,q.statut,q.cree_le,"
            "(SELECT COUNT(*) FROM quiz_questions x WHERE x.quiz_id=q.id) AS nb_questions,"
            "(SELECT COUNT(*) FROM quiz_tentatives t WHERE t.quiz_id=q.id) AS nb_tentatives "
            "FROM quiz q WHERE q.auteur_id=? ORDER BY q.cree_le DESC,q.id DESC",
            (enseignant_id,)
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def changer_statut_quiz(self, quiz_id, enseignant_id, statut):
        if statut not in {"draft", "published"}:
            raise ValueError("Statut de publication invalide.")
        with self.conn:
            curseur = self.conn.execute(
                "UPDATE quiz SET statut=? WHERE id=? AND auteur_id=?",
                (statut, quiz_id, enseignant_id)
            )
        return curseur.rowcount > 0

    def supprimer_quiz(self, quiz_id, enseignant_id):
        quiz = self.obtenir_quiz_enseignant(quiz_id, enseignant_id)
        if not quiz:
            return False
        if quiz["nb_tentatives"]:
            raise ValueError("Ce quiz possède déjà des résultats. Dépublie-le pour conserver l'historique.")
        with self.conn:
            self.conn.execute("DELETE FROM quiz WHERE id=? AND auteur_id=?", (quiz_id, enseignant_id))
        return True

    def lister_quiz_eleve(self, eleve_id):
        rattachement = self.rattachement_eleve(eleve_id)
        enseignant_id = rattachement.get("enseignant_id") if rattachement else None
        lignes = self.conn.execute(
            "SELECT q.id,q.titre,q.matiere,q.niveau_scolaire,q.description,q.cree_le,"
            "(SELECT COUNT(*) FROM quiz_questions x WHERE x.quiz_id=q.id) AS nb_questions,"
            "(SELECT COUNT(*) FROM quiz_tentatives t WHERE t.quiz_id=q.id AND t.eleve_id=?) AS nb_tentatives,"
            "(SELECT t.pourcentage FROM quiz_tentatives t WHERE t.quiz_id=q.id AND t.eleve_id=? "
            "ORDER BY t.cree_le DESC,t.id DESC LIMIT 1) AS dernier_score "
            "FROM quiz q WHERE q.statut='published' "
            "AND (q.est_global=1 OR q.auteur_id=?) "
            "AND (q.niveau_scolaire IS NULL OR q.niveau_scolaire=?) "
            "ORDER BY q.est_global DESC,q.cree_le DESC,q.id DESC",
            (eleve_id, eleve_id, enseignant_id, rattachement.get("niveau_etude") if rattachement else None)
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def obtenir_quiz_eleve(self, quiz_id, eleve_id):
        quiz = next((item for item in self.lister_quiz_eleve(eleve_id) if item["id"] == quiz_id), None)
        if not quiz:
            return None
        questions = self.conn.execute(
            "SELECT id,question,options_json FROM quiz_questions WHERE quiz_id=? ORDER BY position,id",
            (quiz_id,)
        ).fetchall()
        quiz["questions"] = [
            {"id": ligne["id"], "q": ligne["question"], "options": json.loads(ligne["options_json"])}
            for ligne in questions
        ]
        return quiz

    def enregistrer_tentative_quiz(self, quiz_id, eleve_id, reponses):
        quiz = self.obtenir_quiz_eleve(quiz_id, eleve_id)
        if not quiz:
            raise ValueError("Ce quiz n'est pas disponible pour ton compte.")
        if not isinstance(reponses, dict):
            raise ValueError("Les réponses envoyées sont invalides.")
        lignes = self.conn.execute(
            "SELECT id,question,options_json,bonne_reponse,explication FROM quiz_questions "
            "WHERE quiz_id=? ORDER BY position,id", (quiz_id,)
        ).fetchall()
        if len(reponses) != len(lignes):
            raise ValueError("Réponds à toutes les questions avant de terminer le quiz.")
        score = 0
        corrections = []
        reponses_nettoyees = {}
        for ligne in lignes:
            valeur = reponses.get(str(ligne["id"]), reponses.get(ligne["id"]))
            try:
                choix = int(valeur)
            except (TypeError, ValueError):
                choix = -1
            if choix not in range(4):
                raise ValueError("Une réponse sélectionnée est invalide.")
            options = json.loads(ligne["options_json"])
            bonne = ligne["bonne_reponse"]
            correct = choix == bonne
            score += int(correct)
            reponses_nettoyees[str(ligne["id"])] = choix
            corrections.append({
                "question": ligne["question"],
                "choix": options[choix],
                "bonne_reponse": options[bonne],
                "correct": correct,
                "explication": ligne["explication"] or ""
            })
        total = len(lignes)
        pourcentage = round(score * 100 / total, 1)
        with self.conn:
            curseur = self.conn.execute(
                "INSERT INTO quiz_tentatives(quiz_id,eleve_id,score,total,pourcentage,reponses_json) "
                "VALUES(?,?,?,?,?,?)",
                (quiz_id, eleve_id, score, total, pourcentage,
                 json.dumps(reponses_nettoyees, ensure_ascii=False))
            )
        return {
            "tentative_id": curseur.lastrowid, "quiz_id": quiz_id, "titre": quiz["titre"],
            "matiere": quiz["matiere"], "score": score, "total": total,
            "pourcentage": pourcentage, "corrections": corrections
        }

    def lister_tentatives_quiz_eleve(self, eleve_id, limite=20):
        lignes = self.conn.execute(
            "SELECT t.id,t.score,t.total,t.pourcentage,t.cree_le,q.titre,q.matiere "
            "FROM quiz_tentatives t JOIN quiz q ON q.id=t.quiz_id "
            "WHERE t.eleve_id=? ORDER BY t.cree_le DESC,t.id DESC LIMIT ?",
            (eleve_id, max(1, min(int(limite), 100)))
        ).fetchall()
        return [dict(ligne) for ligne in lignes]

    def compter_quiz_eleve(self, eleve_id):
        return self.conn.execute(
            "SELECT COUNT(*) FROM quiz_tentatives WHERE eleve_id=?", (eleve_id,)
        ).fetchone()[0]
