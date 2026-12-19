document.addEventListener("DOMContentLoaded", function () {
    // Navigation et identité selon le rôle connecté (élève ou enseignant).
    fetch("/api/session", { credentials: "same-origin" })
        .then(response => response.ok ? response.json() : null)
        .then(profil => {
            if (!profil) return;
            document.querySelectorAll("[data-role]").forEach(lien => {
                lien.hidden = lien.dataset.role !== profil.role;
            });
            const nom = profil.nom || (profil.role === "eleve" ? "Élève" : "Enseignant");
            document.querySelectorAll(".assistant-info").forEach(bloc => {
                const sousTitre = bloc.querySelector("span");
                if (sousTitre) sousTitre.textContent = profil.role === "eleve" ? "Assistant de ton apprentissage" : "Assistant pédagogique";
            });
        })
        .catch(() => {});


    const messageInput = document.getElementById("messageInput");
    const sendButton = document.getElementById("sendButton");
    const voiceButton = document.getElementById("voiceButton");
    const voiceStatus = document.getElementById("voiceStatus");
    const languageModeSelect = document.getElementById("senkuLanguageMode");
    const glossaryToggle = document.getElementById("glossaryToggle");
    const glossaryPanel = document.getElementById("dioulaGlossaryPanel");
    const glossarySearch = document.getElementById("glossarySearch");
    const glossaryList = document.getElementById("glossaryList");
    const messagesContainer = document.getElementById("messagesContainer");
    const welcomeScreen = document.getElementById("welcomeScreen");
    const chatArea = document.getElementById("chatArea");

    const newChatButton = document.getElementById("newChat");
    const conversationHistory = document.getElementById("conversationHistory");

    const menuToggle = document.getElementById("menuToggle");
    const sidebar = document.getElementById("sidebar");
    const closeSidebar = document.getElementById("closeSidebar");
    const assistantStatus = document.getElementById("assistantStatus");

    const STORAGE_KEY = "edusira_senku_conversations";
    const LANGUAGE_MODE_KEY = "edusira_senku_language_mode";
    let glossaireDioula = [];
    let glossaireLoaded = false;
    let audioMotActuel = null;

    let conversations = JSON.parse(
        localStorage.getItem(STORAGE_KEY) || "[]"
    );

    let activeConversationId = null;
    let isSending = false;

    function appliquerModeLangue(mode, memoriser) {
        if (!languageModeSelect) return;
        languageModeSelect.value = mode === "dioula" ? "dioula" : "francais";
        const hint = document.getElementById("languageModeHint");
        if (hint) hint.innerHTML = languageModeSelect.value === "dioula"
            ? '<i class="fas fa-globe"></i> Les explications restent en français, avec des mots-clés Dioula validés.'
            : '<i class="fas fa-globe"></i> Explications en français simple.';
        if (memoriser) localStorage.setItem(LANGUAGE_MODE_KEY, languageModeSelect.value);
    }

    if (languageModeSelect) {
        languageModeSelect.addEventListener("change", function () {
            appliquerModeLangue(languageModeSelect.value, true);
        });
        const modeEnregistre = localStorage.getItem(LANGUAGE_MODE_KEY);
        if (modeEnregistre === "francais" || modeEnregistre === "dioula") {
            appliquerModeLangue(modeEnregistre, false);
        } else {
            fetch("/api/senku/preferences", { credentials: "same-origin" })
                .then(function (response) { return response.ok ? response.json() : {}; })
                .then(function (profil) {
                    appliquerModeLangue(profil.langue_profil === "Dioula" ? "dioula" : "francais", false);
                })
                .catch(function () { appliquerModeLangue("francais", false); });
        }
    }

    // Capture micro côté navigateur ; transcription Vosk et synthèse vocale côté Flask local.
    let mediaRecorder = null;
    let mediaStream = null;
    let offlineSpeechRecognition = null;
    let recordedChunks = [];
    let isRecordingVoice = false;
    let voiceStopTimer = null;
    let voiceAudioContext = null;
    let voicePlaybackSource = null;

    // Afficher l'état du moteur IA indépendant exécuté localement par Ollama.
    if (assistantStatus) {
        fetch("/api/senku/status", { credentials: "same-origin" })
            .then(function (response) { return response.json(); })
            .then(function (etat) {
                if (!etat.moteur_actif) {
                    assistantStatus.innerHTML = '<i class="fas fa-circle"></i> Moteur local arrêté';
                    assistantStatus.style.color = "#d97706";
                } else if (!etat.modele_installe) {
                    assistantStatus.innerHTML = '<i class="fas fa-circle"></i> Modèle à télécharger';
                    assistantStatus.style.color = "#d97706";
                } else {
                    assistantStatus.innerHTML = '<i class="fas fa-circle"></i> SENKU prêt — IA locale';
                    assistantStatus.style.color = "#16a34a";
                }
            })
            .catch(function () {
                assistantStatus.textContent = "État du moteur local indisponible";
                assistantStatus.style.color = "#d97706";
            });
    }

    // SAUVEGARDER LES CONVERSATIONS
    function saveConversations() {

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(conversations)
        );

    }


    // AFFICHER L'HISTORIQUE
    function renderHistory() {

        conversationHistory.innerHTML = "";

        if (conversations.length === 0) {

            conversationHistory.innerHTML =
                '<p class="empty-history">Aucune conversation</p>';

            return;
        }

        conversations.forEach(function (conversation) {

            const historyItem = document.createElement("div");
            historyItem.classList.add("history-item");

            if (conversation.id === activeConversationId) {
                historyItem.classList.add("active");
            }

            const title = document.createElement("span");
            title.classList.add("history-title");
            title.textContent = conversation.title;

            const deleteButton = document.createElement("button");
            deleteButton.classList.add("delete-conversation");
            deleteButton.type = "button";
            deleteButton.innerHTML = '<i class="fas fa-trash"></i>';
            deleteButton.title = "Supprimer cette conversation";

            // Ouvrir une conversation
            historyItem.addEventListener("click", function () {

                loadConversation(conversation);

                sidebar.classList.remove("show");

            });

            // Supprimer une conversation
            deleteButton.addEventListener("click", function (event) {

                event.stopPropagation();

                if (!confirm("Supprimer cette conversation ?")) {
                    return;
                }

                conversations = conversations.filter(function (item) {
                    return item.id !== conversation.id;
                });

                if (activeConversationId === conversation.id) {

                    if (conversations.length > 0) {

                        loadConversation(conversations[0]);

                    } else {

                        const newConversation = createConversation();
                        loadConversation(newConversation);

                    }

                }

                saveConversations();
                renderHistory();

            });

            historyItem.appendChild(title);
            historyItem.appendChild(deleteButton);

            conversationHistory.appendChild(historyItem);

        });

    }


    // CRÉER UNE NOUVELLE CONVERSATION
    function createConversation() {

        const conversation = {
            id: Date.now(),
            title: "Nouvelle conversation",
            messages: []
        };

        conversations.unshift(conversation);

        activeConversationId = conversation.id;

        saveConversations();
        renderHistory();

        return conversation;

    }


    // RÉCUPÉRER LA CONVERSATION ACTIVE
    function getActiveConversation() {

        return conversations.find(function (conversation) {
            return conversation.id === activeConversationId;
        });

    }


    // AFFICHER UN MESSAGE
    function displayMessage(text, sender) {

        const messageElement = document.createElement("div");
        messageElement.classList.add("message", sender);

        const avatar = document.createElement("div");
        avatar.classList.add("message-avatar");

        if (sender === "user") {
            const icon = document.createElement("i");
            icon.classList.add("fas", "fa-user");
            avatar.appendChild(icon);
        } else {
            const mascot = document.createElement("img");
            mascot.src = "senku-mascotte.png";
            mascot.alt = "Mascotte de SENKU";
            mascot.classList.add("senku-message-mascot");
            avatar.classList.add("assistant-message-avatar");
            avatar.appendChild(mascot);
        }

        const content = document.createElement("div");
        content.classList.add("message-content");
        content.textContent = text;

        messageElement.appendChild(avatar);
        messageElement.appendChild(content);

        messagesContainer.appendChild(messageElement);

        chatArea.scrollTop = chatArea.scrollHeight;

    }


    // AJOUTER ET ENREGISTRER UN MESSAGE
    function addMessage(text, sender) {

        const conversation = getActiveConversation();

        if (!conversation) return;

        conversation.messages.push({
            text: text,
            sender: sender,
            date: new Date().toISOString()
        });

        if (conversation.messages.length === 1 && sender === "user") {
            conversation.title = text.substring(0, 35);
        }

        saveConversations();
        renderHistory();

        displayMessage(text, sender);

    }


    // CHARGER UNE CONVERSATION
    function loadConversation(conversation) {

        activeConversationId = conversation.id;

        messagesContainer.innerHTML = "";
        messageInput.value = "";

        if (conversation.messages.length === 0) {

            welcomeScreen.style.display = "flex";

        } else {

            welcomeScreen.style.display = "none";

            conversation.messages.forEach(function (message) {

                displayMessage(message.text, message.sender);

            });

        }

        renderHistory();

    }


    // ---------- GLOSSAIRE SCOLAIRE FRANÇAIS-DIOULA ----------
    function afficherGlossaire(termes, recherche = "") {
        if (!glossaryList) return;
        glossaryList.innerHTML = "";
        const filtre = recherche.trim().toLocaleLowerCase("fr");
        const visibles = termes.filter(function (terme) {
            return !filtre || (terme.francais + " " + terme.dioula + " " + terme.categorie).toLocaleLowerCase("fr").includes(filtre);
        });
        if (!visibles.length) {
            const vide = document.createElement("p");
            vide.className = "glossary-empty";
            vide.textContent = "Aucun terme validé ne correspond à cette recherche.";
            glossaryList.appendChild(vide);
            return;
        }
        visibles.forEach(function (terme) {
            const carte = document.createElement("div");
            carte.className = "glossary-term";
            const texte = document.createElement("div");
            texte.className = "glossary-term-text";
            const francais = document.createElement("strong");
            francais.textContent = terme.francais;
            const dioula = document.createElement("span");
            dioula.textContent = terme.dioula;
            texte.append(francais, dioula);
            const audio = document.createElement("button");
            audio.type = "button";
            audio.className = "glossary-term-audio";
            audio.innerHTML = '<i class="fas fa-volume-up" aria-hidden="true"></i>';
            audio.setAttribute("aria-label", "Écouter la prononciation de " + terme.dioula);
            if (terme.audio_disponible && terme.audio_url) {
                audio.title = "Écouter la prononciation enregistrée";
                audio.addEventListener("click", async function () {
                    try {
                        if (audioMotActuel) { audioMotActuel.pause(); audioMotActuel = null; }
                        audioMotActuel = new Audio(terme.audio_url);
                        await audioMotActuel.play();
                    } catch (_erreur) {
                        afficherEtatVocal("Impossible de lire cet enregistrement audio.");
                    }
                });
            } else {
                audio.disabled = true;
                audio.title = "Enregistrement natif à ajouter après validation par un locuteur Dioula.";
            }
            carte.append(texte, audio);
            glossaryList.appendChild(carte);
        });
    }

    async function chargerGlossaireDioula() {
        if (glossaireLoaded) {
            afficherGlossaire(glossaireDioula, glossarySearch ? glossarySearch.value : "");
            return;
        }
        if (!glossaryList) return;
        glossaryList.innerHTML = '<p class="glossary-loading">Chargement du vocabulaire validé…</p>';
        try {
            const response = await fetch("/api/glossaire/dioula/termes", { credentials: "same-origin" });
            const donnees = await response.json().catch(function () { return {}; });
            if (!response.ok) throw new Error(donnees.erreur || "Le glossaire n'est pas accessible.");
            glossaireDioula = Array.isArray(donnees.entrees) ? donnees.entrees : [];
            glossaireLoaded = true;
            const notice = document.getElementById("glossaryAudioNotice");
            const avecAudio = glossaireDioula.filter(function (terme) { return terme.audio_disponible; }).length;
            if (notice) notice.textContent = avecAudio
                ? avecAudio + " enregistrement(s) natif(s) validé(s) disponible(s)."
                : "Aucun enregistrement natif n'est encore intégré. Les boutons audio seront activés après ajout de voix Dioula validées ; la voix française de Windows ne sera pas utilisée pour imiter le Dioula.";
            afficherGlossaire(glossaireDioula, glossarySearch ? glossarySearch.value : "");
        } catch (erreur) {
            glossaryList.innerHTML = "";
            const message = document.createElement("p");
            message.className = "glossary-empty";
            message.textContent = erreur.message;
            glossaryList.appendChild(message);
        }
    }

    if (glossaryToggle && glossaryPanel) {
        glossaryToggle.addEventListener("click", function () {
            const ouvrir = glossaryPanel.hidden;
            glossaryPanel.hidden = !ouvrir;
            glossaryToggle.setAttribute("aria-expanded", String(ouvrir));
            if (ouvrir) chargerGlossaireDioula();
        });
    }
    if (glossarySearch) {
        glossarySearch.addEventListener("input", function () {
            afficherGlossaire(glossaireDioula, glossarySearch.value);
        });
    }

    async function reponseLocaleSENKU(question) {
        try {
            const cours = await window.EDUSIRAOffline.getCourses();
            const mots = String(question || "").toLocaleLowerCase("fr").split(/[^a-zà-ÿ0-9]+/i).filter(mot => mot.length > 3);
            const candidats = (cours || []).map(c => {
                const texte = [c.titre, c.matiere, c.chapitre, c.lecon, c.description, c.texte_fr].filter(Boolean).join(" ");
                const normalise = texte.toLocaleLowerCase("fr");
                const score = mots.reduce((total, mot) => total + (normalise.includes(mot) ? 1 : 0), 0);
                return { cours: c, texte, score };
            }).filter(item => item.score > 0).sort((a,b) => b.score - a.score);
            if (candidats.length) {
                const choix = candidats[0];
                const extrait = choix.texte.slice(0, 1800);
                return "Je suis en mode révision hors connexion. Je ne peux pas interroger le modèle d'intelligence artificielle pour le moment, mais j'ai retrouvé un contenu de tes cours qui peut t'aider :\n\n"
                    + "Matière : " + (choix.cours.matiere || "Cours") + "\n"
                    + "Leçon : " + (choix.cours.titre || "Sans titre") + "\n\n"
                    + extrait + (choix.texte.length > 1800 ? "…" : "")
                    + "\n\nQuand Internet reviendra, je pourrai reprendre une explication complète avec toi.";
            }
            return "Je suis SENKU en mode hors connexion. Je peux retrouver des informations dans les cours déjà enregistrés sur cet appareil, mais le moteur IA complet nécessite encore Internet. Ouvre « Mes cours » et télécharge les leçons dont tu as besoin avant de te déconnecter.";
        } catch (_) {
            return "Je suis SENKU. Tu es hors connexion et aucun cours n'a encore été enregistré sur cet appareil. Connecte-toi et télécharge tes cours pour pouvoir les consulter ici plus tard.";
        }
    }

    // ENVOYER UN MESSAGE AU VRAI MOTEUR IA (via le serveur EDUSIRA)
    async function sendMessage(options = {}) {

        const message = messageInput.value.trim();
        if (message === "" || isSending) return;

        if (!activeConversationId) {
            createConversation();
        }

        const conversationId = activeConversationId;
        welcomeScreen.style.display = "none";
        addMessage(message, "user");
        messageInput.value = "";
        isSending = true;
        sendButton.disabled = true;
        sendButton.setAttribute("aria-label", "SENKU prépare une réponse");
        newChatButton.disabled = true;

        const attente = document.createElement("div");
        attente.className = "message assistant senku-loading";
        attente.innerHTML = '<div class="message-avatar assistant-message-avatar"><img class="senku-message-mascot" src="senku-mascotte.png" alt="Mascotte de SENKU"></div><div class="message-content">SENKU réfléchit<span class="senku-thinking-dots" aria-hidden="true">…</span></div>';
        messagesContainer.appendChild(attente);
        chatArea.scrollTop = chatArea.scrollHeight;

        try {
            if (!navigator.onLine) {
                const reponseLocale = await reponseLocaleSENKU(message);
                if (activeConversationId === conversationId) addMessage(reponseLocale, "assistant");
                if (options.parler) await lireReponseVocale(reponseLocale);
                return;
            }
            const conversation = getActiveConversation();
            const historique = (conversation ? conversation.messages : [])
                .slice(-12)
                .map(function (element) {
                    return {
                        role: element.sender === "assistant" ? "assistant" : "user",
                        content: element.text
                    };
                });

            const response = await fetch("/api/senku", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    messages: historique,
                    langue_accompagnement: languageModeSelect ? languageModeSelect.value : "francais"
                })
            });

            const donnees = await response.json().catch(function () { return {}; });
            if (!response.ok) {
                throw new Error(donnees.erreur || "SENKU n'a pas pu répondre. Réessaie.");
            }

            if (activeConversationId === conversationId) {
                addMessage(donnees.reponse, "assistant");
            } else {
                const conversationCible = conversations.find(function (item) {
                    return item.id === conversationId;
                });
                if (conversationCible) {
                    conversationCible.messages.push({
                        text: donnees.reponse,
                        sender: "assistant",
                        date: new Date().toISOString()
                    });
                    saveConversations();
                    renderHistory();
                }
            }

            if (options.parler) {
                await lireReponseVocale(donnees.reponse);
            }

        } catch (erreur) {
            if (activeConversationId === conversationId) {
                if (!navigator.onLine || erreur instanceof TypeError) {
                    addMessage(await reponseLocaleSENKU(message), "assistant");
                } else {
                    addMessage(erreur.message || "Une erreur empêche SENKU de répondre.", "assistant");
                }
            }
        } finally {
            attente.remove();
            isSending = false;
            sendButton.disabled = false;
            sendButton.setAttribute("aria-label", "Envoyer le message");
            newChatButton.disabled = false;
            messageInput.focus();
        }

    }


    // ---------- MODE VOCAL HORS CONNEXION ----------
    function afficherEtatVocal(message, type = "") {
        if (!voiceStatus) return;
        voiceStatus.classList.remove("is-active", "is-processing");
        if (type) voiceStatus.classList.add(type);
        voiceStatus.textContent = message;
    }

    async function obtenirContexteAudio() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) throw new Error("Ce navigateur ne prend pas en charge le traitement audio.");
        if (!voiceAudioContext) voiceAudioContext = new AudioContextClass();
        if (voiceAudioContext.state === "suspended") await voiceAudioContext.resume();
        return voiceAudioContext;
    }

    function ecrireTexteWav(view, offset, texte) {
        for (let index = 0; index < texte.length; index += 1) view.setUint8(offset + index, texte.charCodeAt(index));
    }

    function encoderWavMono16k(audioFloat) {
        const frequence = 16000;
        const tailleDonnees = audioFloat.length * 2;
        const buffer = new ArrayBuffer(44 + tailleDonnees);
        const view = new DataView(buffer);
        ecrireTexteWav(view, 0, "RIFF");
        view.setUint32(4, 36 + tailleDonnees, true);
        ecrireTexteWav(view, 8, "WAVE");
        ecrireTexteWav(view, 12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, frequence, true);
        view.setUint32(28, frequence * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        ecrireTexteWav(view, 36, "data");
        view.setUint32(40, tailleDonnees, true);
        let position = 44;
        for (let index = 0; index < audioFloat.length; index += 1) {
            const valeur = Math.max(-1, Math.min(1, audioFloat[index]));
            view.setInt16(position, valeur < 0 ? valeur * 0x8000 : valeur * 0x7FFF, true);
            position += 2;
        }
        return new Blob([buffer], { type: "audio/wav" });
    }

    async function convertirEnWavVosk(blob) {
        const contexte = await obtenirContexteAudio();
        const audioDecode = await contexte.decodeAudioData((await blob.arrayBuffer()).slice(0));
        const OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!OfflineContext) throw new Error("Le navigateur ne prend pas en charge le rééchantillonnage audio.");
        const frequenceCible = 16000;
        const nombreEchantillons = Math.max(1, Math.ceil(audioDecode.duration * frequenceCible));
        const contexteHorsLigne = new OfflineContext(1, nombreEchantillons, frequenceCible);
        const source = contexteHorsLigne.createBufferSource();
        source.buffer = audioDecode;
        source.connect(contexteHorsLigne.destination);
        source.start(0);
        const audioReechantillonne = await contexteHorsLigne.startRendering();
        return encoderWavMono16k(audioReechantillonne.getChannelData(0));
    }

    function remettreMicrophoneAuRepos() {
        isRecordingVoice = false;
        if (voiceStopTimer) { clearTimeout(voiceStopTimer); voiceStopTimer = null; }
        if (mediaStream) {
            mediaStream.getTracks().forEach(function (track) { track.stop(); });
            mediaStream = null;
        }
        if (voiceButton) {
            voiceButton.classList.remove("is-recording");
            voiceButton.innerHTML = '<i class="fas fa-microphone"></i><span>Parler</span>';
            voiceButton.title = "Démarrer une conversation vocale";
            voiceButton.setAttribute("aria-label", "Démarrer une conversation vocale");
            voiceButton.setAttribute("aria-pressed", "false");
            voiceButton.disabled = false;
        }
    }

    async function traiterEnregistrement(blob) {
        if (!blob || blob.size === 0) { afficherEtatVocal("Aucun son détecté. Réessaie."); return; }
        try {
            afficherEtatVocal("Transcription française en cours…", "is-processing");
            const fichierWav = await convertirEnWavVosk(blob);
            const formulaire = new FormData();
            formulaire.append("audio", fichierWav, "question-senku.wav");
            const response = await fetch("/api/senku/transcrire", {
                method: "POST", credentials: "same-origin", body: formulaire
            });
            const donnees = await response.json().catch(function () { return {}; });
            if (!response.ok) throw new Error(donnees.erreur || "La transcription vocale a échoué.");
            const transcription = (donnees.transcription || "").trim();
            if (!transcription) {
                afficherEtatVocal("Je n'ai pas reconnu de parole. Parle un peu plus près du microphone.");
                return;
            }
            messageInput.value = transcription;
            afficherEtatVocal("Question reconnue : « " + transcription + " »");
            await sendMessage({ parler: true });
        } catch (erreur) {
            afficherEtatVocal(erreur.message || "Une erreur a empêché l'écoute vocale.");
        } finally {
            if (voiceButton) voiceButton.disabled = false;
        }
    }

    async function demarrerEnregistrementVocal() {
        if (!navigator.onLine) {
            const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!Recognition) {
                afficherEtatVocal("La reconnaissance vocale locale n'est pas prise en charge par ce navigateur. Tu peux écrire ta question hors connexion.");
                return;
            }
            const recognition = new Recognition();
            if (!("processLocally" in recognition)) {
                afficherEtatVocal("Ce navigateur ne propose pas encore la reconnaissance vocale entièrement locale. La voix nécessite Internet sur cet appareil.");
                return;
            }
            if (isSending) { afficherEtatVocal("Attends la réponse de SENKU avant de parler à nouveau."); return; }
            try {
                recognition.lang = "fr-FR";
                recognition.processLocally = true;
                recognition.interimResults = false;
                recognition.maxAlternatives = 1;
                recognition.onresult = function (event) {
                    const transcription = event.results?.[0]?.[0]?.transcript?.trim();
                    if (!transcription) { afficherEtatVocal("Je n'ai pas reconnu de parole. Réessaie."); return; }
                    messageInput.value = transcription;
                    afficherEtatVocal("Question reconnue localement : « " + transcription + " »");
                    sendMessage({ parler: false });
                };
                recognition.onerror = function (event) {
                    afficherEtatVocal(event.error === "language-not-supported"
                        ? "Le pack français de reconnaissance locale n'est pas installé sur cet appareil."
                        : "La reconnaissance vocale locale n'a pas fonctionné. Tu peux écrire ta question.");
                };
                recognition.onend = function () {
                    if (offlineSpeechRecognition === recognition) {
                        offlineSpeechRecognition = null;
                        remettreMicrophoneAuRepos();
                    }
                };
                offlineSpeechRecognition = recognition;
                isRecordingVoice = true;
                voiceButton.classList.add("is-recording");
                voiceButton.innerHTML = '<i class="fas fa-stop"></i><span>Terminer</span>';
                voiceButton.setAttribute("aria-pressed", "true");
                afficherEtatVocal("Reconnaissance vocale locale : parle maintenant.", "is-active");
                recognition.start();
            } catch (error) {
                offlineSpeechRecognition = null;
                remettreMicrophoneAuRepos();
                afficherEtatVocal("Impossible de démarrer la reconnaissance vocale locale : " + (error.message || "fonction indisponible."));
            }
            return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
            afficherEtatVocal("Microphone indisponible. Utilise localhost ou une adresse HTTPS.");
            return;
        }
        if (isSending) { afficherEtatVocal("Attends la réponse de SENKU avant de parler à nouveau."); return; }
        try {
            await obtenirContexteAudio();
            mediaStream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            });
            recordedChunks = [];
            const options = {};
            if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) options.mimeType = "audio/webm;codecs=opus";
            else if (MediaRecorder.isTypeSupported("audio/webm")) options.mimeType = "audio/webm";
            mediaRecorder = new MediaRecorder(mediaStream, options);
            mediaRecorder.addEventListener("dataavailable", function (event) {
                if (event.data && event.data.size > 0) recordedChunks.push(event.data);
            });
            mediaRecorder.addEventListener("stop", function () {
                const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
                remettreMicrophoneAuRepos();
                traiterEnregistrement(blob);
            }, { once: true });
            mediaRecorder.addEventListener("error", function () {
                remettreMicrophoneAuRepos();
                afficherEtatVocal("Le navigateur n'a pas réussi à enregistrer le son.");
            }, { once: true });
            mediaRecorder.start(250);
            isRecordingVoice = true;
            voiceButton.classList.add("is-recording");
            voiceButton.innerHTML = '<i class="fas fa-stop"></i><span>Terminer</span>';
            voiceButton.title = "Terminer l'enregistrement et envoyer la question";
            voiceButton.setAttribute("aria-label", "Terminer l'enregistrement vocal");
            voiceButton.setAttribute("aria-pressed", "true");
            afficherEtatVocal("J'écoute… Parle, puis clique sur Terminer.", "is-active");
            voiceStopTimer = setTimeout(function () {
                if (isRecordingVoice) arreterEnregistrementVocal();
            }, 45000);
        } catch (erreur) {
            remettreMicrophoneAuRepos();
            if (erreur.name === "NotAllowedError" || erreur.name === "PermissionDeniedError") {
                afficherEtatVocal("Autorise l'accès au microphone dans ton navigateur, puis réessaie.");
            } else {
                afficherEtatVocal(erreur.message || "Impossible d'activer le microphone.");
            }
        }
    }

    function arreterEnregistrementVocal() {
        if (offlineSpeechRecognition) {
            afficherEtatVocal("Fin de la reconnaissance locale…", "is-processing");
            try { offlineSpeechRecognition.stop(); } catch (_) {}
            return;
        }
        if (!isRecordingVoice || !mediaRecorder || mediaRecorder.state === "inactive") return;
        afficherEtatVocal("Préparation de ton message vocal…", "is-processing");
        mediaRecorder.stop();
    }

    async function lireReponseVocale(texte) {
        if (!navigator.onLine && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window) {
            try {
                window.speechSynthesis.cancel();
                const utterance = new SpeechSynthesisUtterance(texte);
                utterance.lang = "fr-FR";
                utterance.rate = 0.95;
                utterance.onend = function () { afficherEtatVocal("Lecture locale terminée."); };
                utterance.onerror = function () { afficherEtatVocal("La voix locale n'est pas disponible sur cet appareil. La réponse écrite reste affichée."); };
                afficherEtatVocal("Lecture avec la voix installée sur cet appareil…", "is-processing");
                window.speechSynthesis.speak(utterance);
            } catch (_) {
                afficherEtatVocal("La voix locale n'est pas disponible. La réponse écrite reste affichée.");
            }
            return;
        }
        try {
            afficherEtatVocal("SENKU prépare sa réponse orale…", "is-processing");
            const response = await fetch("/api/senku/parler", {
                method: "POST", headers: { "Content-Type": "application/json" },
                credentials: "same-origin", body: JSON.stringify({ texte: texte })
            });
            if (!response.ok) {
                const erreur = await response.json().catch(function () { return {}; });
                throw new Error(erreur.erreur || "La synthèse vocale est indisponible.");
            }
            const contexte = await obtenirContexteAudio();
            const audioDecode = await contexte.decodeAudioData((await response.arrayBuffer()).slice(0));
            if (voicePlaybackSource) {
                try { voicePlaybackSource.stop(); } catch (_erreur) { /* Lecture déjà terminée. */ }
            }
            voicePlaybackSource = contexte.createBufferSource();
            voicePlaybackSource.buffer = audioDecode;
            voicePlaybackSource.connect(contexte.destination);
            voicePlaybackSource.onended = function () {
                voicePlaybackSource = null;
                afficherEtatVocal("Réponse vocale terminée. Tu peux reparler à SENKU.");
            };
            voicePlaybackSource.start(0);
            afficherEtatVocal("SENKU parle…", "is-processing");
        } catch (erreur) {
            afficherEtatVocal((erreur.message || "La voix de SENKU est indisponible.") + " La réponse écrite reste disponible.");
        }
    }

    if (voiceButton) {
        voiceButton.addEventListener("click", function () {
            if (isRecordingVoice) arreterEnregistrementVocal();
            else demarrerEnregistrementVocal();
        });
    }

    // BOUTON D'ENVOI
    sendButton.addEventListener("click", sendMessage);


    // ENVOYER AVEC ENTRÉE
    messageInput.addEventListener("keydown", function (event) {

        if (event.key === "Enter" && !event.shiftKey) {

            event.preventDefault();
            sendMessage();

        }

    });


    // SUGGESTIONS INTERACTIVES
    const suggestions = document.querySelectorAll(".suggestion-card");

    suggestions.forEach(function (suggestion) {

        suggestion.addEventListener("click", function () {

            const question = suggestion.querySelector("h4").textContent;

            messageInput.value = question;

            sendMessage();

        });

    });


    // NOUVELLE CONVERSATION
    newChatButton.addEventListener("click", function () {

        const conversation = createConversation();

        loadConversation(conversation);

        sidebar.classList.remove("show");

    });


    // MENU MOBILE
    menuToggle.addEventListener("click", function () {

        sidebar.classList.add("show");

    });


    closeSidebar.addEventListener("click", function () {

        sidebar.classList.remove("show");

    });


    const sidebarLinks = sidebar.querySelectorAll(
        "nav a, .sidebar-bottom a"
    );

    sidebarLinks.forEach(function (link) {

        link.addEventListener("click", function () {

            sidebar.classList.remove("show");

        });

    });


    // RESTAURER LA DERNIÈRE CONVERSATION
    if (conversations.length > 0) {

        loadConversation(conversations[0]);

    } else {

        const conversation = createConversation();

        loadConversation(conversation);

    }

    renderHistory();

    window.addEventListener("beforeunload", function () {
        if (voiceStopTimer) clearTimeout(voiceStopTimer);
        if (mediaRecorder && mediaRecorder.state !== "inactive") {
            try { mediaRecorder.stop(); } catch (_erreur) { /* Fermeture de page. */ }
        }
        if (mediaStream) mediaStream.getTracks().forEach(function (track) { track.stop(); });
        if (voiceAudioContext && voiceAudioContext.state !== "closed") voiceAudioContext.close();
    });

    const parametresPage = new URLSearchParams(window.location.search);
    const demandeInitiale = parametresPage.get("demande");
    const matiereInitiale = parametresPage.get("matiere");
    if (messageInput && !messageInput.value.trim()) {
        if (matiereInitiale) {
            messageInput.value = `Aide-moi à réviser la matière ${matiereInitiale} avec des explications adaptées à mon niveau.`;
        } else if (demandeInitiale === "resume") {
            messageInput.value = "Aide-moi à faire un résumé simple de ma leçon.";
        }
    }
});