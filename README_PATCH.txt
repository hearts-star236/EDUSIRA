PATCH EDUSIRA — CONNEXION SENKU INSTRUCT

Contenu de ce ZIP :
- serveur.py : sélectionne qwen3:4b-instruct, utilise un contexte de 4096 et limite la réponse à 256 jetons ; nettoie les balises <think> si elles apparaissent.
- senku.js : corrige les anciennes graphies SENKOU / Educira dans les textes d'interface.

INSTALLATION :
1. Arrêter le serveur Flask avec Ctrl+C.
2. Décompresser ce ZIP dans un dossier temporaire.
3. Copier serveur.py et senku.js dans le dossier principal EDUSIRA et accepter le remplacement de ces deux fichiers.
4. NE PAS remplacer edusira.db, secret.key, modele-vocal-fr, ni les autres fichiers du projet.
5. Dans PowerShell, depuis le dossier principal EDUSIRA, lancer : py serveur.py
6. Ouvrir http://127.0.0.1:5000, puis créer une Nouvelle conversation dans SENKU.

Prérequis : le modèle qwen3:4b-instruct doit déjà être installé avec Ollama.
Ce ZIP est un correctif partiel, pas une copie complète du projet.
