-- Schéma EDUSIRA : comptes, niveaux enseignés et évaluations.
-- Les tables de cours restent comme références des évaluations déjà enregistrées.
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    mdp TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('eleve', 'enseignant')),
    niveau_etude TEXT CHECK (niveau_etude IN ('CP1','CP2','CE1','CE2','CM1','CM2')),
    langue TEXT NOT NULL DEFAULT 'Français',
    cree_le TEXT DEFAULT (datetime('now')),
    CHECK (role <> 'eleve' OR niveau_etude IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS enseignant_niveaux (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    niveau TEXT NOT NULL CHECK (niveau IN ('CP1','CP2','CE1','CE2','CM1','CM2')),
    PRIMARY KEY (user_id, niveau)
);

CREATE TABLE IF NOT EXISTS cours (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    matiere TEXT,
    texte_fr TEXT NOT NULL,
    niveau_scolaire TEXT CHECK (niveau_scolaire IS NULL OR niveau_scolaire IN ('CP1','CP2','CE1','CE2','CM1','CM2')),
    auteur_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    cree_le TEXT DEFAULT (datetime('now')),
    chapitre TEXT,
    lecon TEXT,
    description TEXT,
    statut TEXT NOT NULL DEFAULT 'draft',
    pdf_nom TEXT,
    pdf_fichier TEXT
);

CREATE TABLE IF NOT EXISTS evaluations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    eleve_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cours_id INTEGER NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
    score REAL NOT NULL,
    total REAL NOT NULL CHECK (total > 0),
    date TEXT DEFAULT (date('now'))
);

CREATE INDEX IF NOT EXISTS idx_eval_eleve ON evaluations(eleve_id);
CREATE INDEX IF NOT EXISTS idx_users_role_niveau ON users(role, niveau_etude);
CREATE INDEX IF NOT EXISTS idx_cours_niveau ON cours(niveau_scolaire);
CREATE INDEX IF NOT EXISTS idx_cours_auteur ON cours(auteur_id);


-- Glossaire scolaire Français-Dioula, avec métadonnées de prononciation native.
CREATE TABLE IF NOT EXISTS glossaire (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    langue_source TEXT NOT NULL DEFAULT 'Français',
    langue_cible TEXT NOT NULL DEFAULT 'Dioula',
    categorie TEXT NOT NULL,
    terme_fr TEXT NOT NULL,
    terme_dioula TEXT NOT NULL DEFAULT '',
    statut TEXT NOT NULL CHECK (statut IN ('valide_oralement','a_confirmer','a_completer')),
    note TEXT,
    source_document TEXT NOT NULL DEFAULT 'glossaire_dioula.pdf',
    prononciation_note TEXT,
    audio_fichier TEXT,
    audio_source TEXT,
    audio_licence TEXT,
    audio_valide INTEGER NOT NULL DEFAULT 0 CHECK (audio_valide IN (0,1)),
    cree_le TEXT DEFAULT (datetime('now')),
    UNIQUE(langue_source, langue_cible, categorie, terme_fr)
);
CREATE INDEX IF NOT EXISTS idx_glossaire_langues_statut
    ON glossaire(langue_source, langue_cible, statut);
CREATE INDEX IF NOT EXISTS idx_glossaire_categorie ON glossaire(categorie);


-- Codes de classe et rattachement individuel des élèves à un enseignant.
CREATE TABLE IF NOT EXISTS enseignant_codes (
    enseignant_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    cree_le TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS eleves_enseignants (
    eleve_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enseignant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cree_le TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_eleves_enseignants_enseignant
    ON eleves_enseignants(enseignant_id);
