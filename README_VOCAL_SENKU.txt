CORRECTIF — BOUTON DE CONVERSATION VOCALE SENKU

Fichiers à remplacer dans le dossier principal EDUSIRA :
- serveur.py
- senku.html
- senku.css
- senku.js

NE PAS remplacer : edusira.db, ses éventuels fichiers -wal/-shm, secret.key, ni modele-vocal-fr.

Prérequis : Ollama avec qwen3:4b-instruct, Vosk et pyttsx3 déjà installés.

Utilisation : cliquer sur « Parler », autoriser le microphone, parler, puis cliquer sur « Terminer ». La transcription est faite localement par Vosk, la réponse par Ollama, et la voix par pyttsx3 / les voix Windows.

La capture audio se fait dans le navigateur ; localhost est autorisé par les navigateurs modernes. Pour un accès distant, HTTPS sera nécessaire. L'enregistrement s'arrête automatiquement après 45 secondes.

Installation : arrêter Flask avec Ctrl+C, sauvegarder les 4 anciens fichiers, copier les 4 nouveaux fichiers directement dans le dossier principal EDUSIRA et accepter le remplacement. Redémarrer avec : py serveur.py
