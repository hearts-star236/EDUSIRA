# Mise à jour EDUSIRA — Ajout des quiz

Cette branche ajoute les quiz à la version intégrée Neon Auth + PWA.

## Fonctionnalités ajoutées
- Trois quiz globaux de démonstration : Mathématiques, Français et Histoire-Géographie.
- Espace enseignant pour créer des quiz, choisir le niveau, enregistrer un brouillon, publier ou dépublier.
- Espace élève pour voir les quiz globaux et ceux publiés par son enseignant de rattachement.
- Correction et calcul du score côté serveur : les bonnes réponses ne sont pas envoyées au navigateur avant la fin du quiz.
- Enregistrement SQLite des tentatives et historique des résultats.
- Les quiz comptent dans la progression globale de l'élève.
- Migration additive : les nouvelles tables sont créées avec CREATE TABLE IF NOT EXISTS ; les comptes, cours et évaluations existants sont conservés.
- Tests automatiques et workflow GitHub Actions.

## Lancement sur Windows
Depuis le dossier du projet :
1. Arrêter le serveur avec Ctrl+C avant toute copie ou migration.
2. Garder une copie de sauvegarde de edusira.db.
3. Copier depuis l'installation locale existante vers la nouvelle version les éléments privés et volumineux qui ne sont pas stockés sur GitHub : edusira.db, secret.key, .admin-access-code, les dossiers audio, data et surtout vosk-model-fr-0.22.
4. Ouvrir PowerShell dans le nouveau dossier.
5. Installer les dépendances : py -m pip install -r requirements.txt.
6. Lancer le serveur : py serveur.py.
7. Ouvrir http://127.0.0.1:5000.

## Dépendances vocales
requirements.txt conserve Vosk et pyttsx3. Le dossier du modèle acoustique Vosk est un fichier de données distinct du paquet Python ; il n'est pas inclus dans GitHub à cause de sa taille. Le serveur attend le dossier vosk-model-fr-0.22 à la racine du projet. Conserver également Ollama et le modèle SENKU qwen3:4b-instruct si l'on veut utiliser l'assistant local.

## Routes principales
- Élève : /mes-quiz-eleve.html
- Enseignant : /gestion-quiz.html
- API élève : /api/eleve/quiz
- API enseignant : /api/enseignant/quiz

Les résultats des quiz sont persistés dans SQLite. L'API ne met pas les réponses correctes dans les données renvoyées avant la soumission du quiz.
