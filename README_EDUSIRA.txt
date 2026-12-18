EDUCIRA — PROJET LOCAL
======================

ORGANISATION
------------
Tous les fichiers de l'application restent directement dans le dossier Educira.
Conserve edusira.db et secret.key lorsqu'ils existent : ils contiennent les comptes
et les paramètres de session.

SENKOU — INTELLIGENCE ARTIFICIELLE LOCALE ET INDÉPENDANTE
---------------------------------------------------------
Senkou utilise Ollama pour exécuter un modèle local sur l'ordinateur ou le serveur
qui héberge Educira. Il n'appelle pas l'API OpenAI, ChatGPT, Gemini ou Claude.
Après installation et téléchargement du modèle, les échanges de Senkou restent
sur la machine qui exécute Ollama. Le téléchargement initial du logiciel et du
modèle nécessite Internet ; l'utilisation locale peut ensuite se faire hors ligne.

Modèle local par défaut : qwen3:4b (environ 2,5 Go à télécharger).
Page officielle du modèle : https://ollama.com/library/qwen3:4b

INSTALLATION SOUS WINDOWS
-------------------------
1. Installer Ollama depuis le site officiel : https://ollama.com/download/windows
2. Ouvrir l'application Ollama et la laisser fonctionner en arrière-plan.
3. Ouvrir PowerShell et télécharger le modèle local :

   ollama pull qwen3:4b

4. Dans le dossier Educira, installer les dépendances Python :

   py -m pip install -r requirements.txt

5. Démarrer Educira :

   py serveur.py

6. Ouvrir http://127.0.0.1:5000 puis la page Senkou.

VÉRIFICATION
------------
L'état du moteur est visible dans l'en-tête de la page Senkou.
L'endpoint local /api/senku/status indique si Ollama tourne et si qwen3:4b
est installé. Si Ollama est arrêté, ouvre l'application Ollama. Si le modèle
manque, lance : ollama pull qwen3:4b

CONFIGURATION FACULTATIVE
-------------------------
Pour choisir un autre modèle déjà compatible avec Ollama, crée une variable
d'environnement Windows EDUSIRA_SENKU_MODEL contenant le nom exact du modèle.
Pour changer l'adresse d'Ollama, utilise EDUSIRA_OLLAMA_URL.

LIMITES ET DÉPLOIEMENT
----------------------
Senkou est le tuteur et l'identité pédagogique d'Educira ; le modèle Qwen3 est
un modèle à poids ouverts téléchargé pour fonctionner localement, pas un modèle
entraîné de zéro par Educira. Le PC qui exécute Ollama doit rester allumé.
Pour servir plusieurs écoles ou des élèves à distance, il faudra installer
Ollama sur un serveur accessible et correctement sécurisé.

AUTRES FONCTIONS
----------------
Les autres pages HTML/CSS/JavaScript, le serveur Flask, l'inscription, la
connexion, la base SQL et le logo original sont conservés.
