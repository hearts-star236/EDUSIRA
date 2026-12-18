EDUSIRA — VERSION FUSIONNÉE
===========================

OBJECTIF DE LA FUSION
- EDUSIRA d'origine reste la base fonctionnelle : Flask, SQLite, authentification, code de classe, rattachement élève-professeur et assistant SENKU vocal.
- Les nouvelles présentations de l'ami sont reprises pour le tableau de bord professeur, le tableau de bord élève et la page Mes cours élève.
- Les animations EDUSIRA d'origine (edusira-motion.css/js) et la mascotte SENKU sont conservées.
- La palette commune reste ivoire (#F6F4EE), bleu ardoise (#34485A) et vert sauge (#8EA58E / #637F6C).
- Le menu mobile s'ouvre latéralement avec une transition, un panneau adapté à l'écran et une fermeture par clic extérieur.

INSTALLATION SÛRE — WINDOWS
1. Arrêter EDUSIRA et Ollama si nécessaire. Faire une copie complète du dossier EDUSIRA actuel.
2. Décompresser cette archive dans un NOUVEAU dossier de test. Ne pas écraser le dossier original.
3. Depuis l'ancien dossier, copier dans le nouveau dossier les éléments privés existants :
   - edusira.db (après arrêt du serveur) ;
   - secret.key ;
   - .admin-access-code ;
   - le dossier vosk-model-fr-0.22.
   Ne pas copier les fichiers temporaires SQLite -wal / -shm si le serveur est arrêté normalement.
4. Ouvrir PowerShell dans le nouveau dossier et exécuter :
   py -m pip install -r requirements.txt
5. Démarrer Ollama et vérifier la présence du modèle qwen3:4b-instruct.
6. Lancer EDUSIRA avec py serveur.py ou en double-cliquant sur demarrer_edusira.bat.
7. Tester en local l'inscription, la connexion, le rattachement, les cours, SENKU texte et SENKU vocal avant de remplacer l'ancienne installation.

DONNÉES ET BASE SQL
- L'archive ne contient volontairement aucune base SQLite, clé de session ou code administrateur.
- À son premier démarrage, BaseDonnees ajoute les nouvelles colonnes de cours sans effacer les lignes déjà présentes.
- Le tableau de bord professeur affiche uniquement les élèves réellement rattachés au compte connecté.
- Le code de classe commence par CL- et est propre à chaque enseignant.
- Un élève peut saisir le code pendant son inscription ou plus tard depuis son espace.
- Les cours déposés par les enseignants sont enregistrés dans SQLite. Les PDF sont stockés dans data/cours et accessibles uniquement aux élèves rattachés, lorsque le cours est publié et correspond à leur niveau.
- Un cours qui possède déjà des évaluations ne peut pas être supprimé : il peut être dépublié afin de conserver l'historique des résultats.
- Les anciens cours gardés dans localStorage par l'ancien navigateur ne sont pas supprimés, mais ne sont pas importés automatiquement dans SQLite. Dans l'ancienne version, localStorage ne conservait que des métadonnées de fichier, pas le PDF lui-même.

SENKU / IA / VOIX
- Le JavaScript et les routes de SENKU d'origine sont conservés : chat Ollama local, enregistrement micro navigateur, transcription Vosk et synthèse vocale pyttsx3.
- L'IA reçoit aussi les titres, matières, niveaux, chapitres, leçons et descriptions textuelles des cours publiés qui sont liés au compte connecté.
- Important : les fichiers PDF des cours ne sont pas encore convertis automatiquement en texte. SENKU ne doit donc pas prétendre avoir lu le contenu intégral d'un PDF.
- Le mode « Français + aide en Dioula » et l'interface de glossaire sont disponibles. Les boutons audio des termes restent inactifs tant qu'aucun enregistrement natif validé n'est intégré.
- Ollama et qwen3:4b-instruct doivent être disponibles sur la machine qui exécute le serveur.
- Vosk nécessite le dossier vosk-model-fr-0.22 et le paquet Python vosk.
- pyttsx3 utilise les voix présentes sur Windows. Sur un hébergement Linux, la synthèse vocale devra être remplacée ou adaptée.
- Le micro sur téléphone peut nécessiter HTTPS ; une adresse IP locale en HTTP ne garantit pas l'accès au micro.

FONCTIONS ENCORE À CONSTRUIRE
- Quiz et pages de résultats détaillées.
- Profil élève autonome.
- Extraction du texte des PDF afin de permettre à SENKU de travailler sur le document complet.
- Import des référentiels scolaires CE1, CE2, CM1 et CM2 fournis séparément, après validation de cette fusion.
- Déploiement public sécurisé (HTTPS, serveur de production, base persistante et configuration de l'hébergement).

SÉCURITÉ / HÉBERGEMENT
- Pour une mise en ligne HTTPS, définir EDUSIRA_COOKIE_SECURE=1 dans l'environnement du serveur. Ne pas activer cette variable pour les tests locaux en HTTP.
- Ne jamais téléverser edusira.db, secret.key, .admin-access-code, .env ou les modèles vocaux dans un dépôt public.
- Cette archive est une version de test fusionnée : il faut d'abord faire les vérifications locales sur Windows avant toute mise en ligne.
