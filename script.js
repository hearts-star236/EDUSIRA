// Inscription EDUSIRA : enregistrement réel du compte dans SQLite via Flask.
const formulaire = document.getElementById("inscriptionForm");
const profil = document.getElementById("profil");
const blocNiveauEleve = document.getElementById("blocNiveauEleve");
const blocNiveauEnseignant = document.getElementById("blocNiveauEnseignant");
const langue = document.getElementById("langue");

function afficherMessage(message) {
    alert(message);
}

function voirMotDePasse(id, oeil) {
    const champ = document.getElementById(id);
    if (!champ) return;
    if (champ.type === "password") {
        champ.type = "text";
        oeil.textContent = "🙈";
    } else {
        champ.type = "password";
        oeil.textContent = "👁️";
    }
}

// Rend visible uniquement le bloc correspondant au profil choisi.
if (profil && blocNiveauEleve && blocNiveauEnseignant) {
    function actualiserProfil() {
        const estEleve = profil.value === "eleve";
        const estEnseignant = profil.value === "enseignant";
        blocNiveauEleve.hidden = !estEleve;
        blocNiveauEnseignant.hidden = !estEnseignant;

        // Un champ masqué ne doit pas empêcher l'inscription d'un enseignant.
        if (langue) langue.required = estEleve;
        const niveauEleve = document.getElementById("niveauEleve");
        if (niveauEleve) niveauEleve.required = estEleve;
    }
    profil.addEventListener("change", actualiserProfil);

    // Les codes administrateur ouvrent le formulaire avec le bon profil pré-sélectionné.
    const profilInitial = new URLSearchParams(window.location.search).get("profil");
    if (profilInitial === "enseignant" || profilInitial === "eleve") {
        profil.value = profilInitial;
    }
    actualiserProfil();
}

if (formulaire) {
    formulaire.addEventListener("submit", async function (event) {
        event.preventDefault();

        const nom = document.getElementById("nom").value.trim();
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const confirmation = document.getElementById("confirm-password").value;
        const typeProfil = profil.value;

        // Le code administrateur peut être saisi directement dans le champ pseudo.
        // Le contrôle est effectué côté serveur : aucun code secret n'est stocké dans le JavaScript.
        if (/^EDU-/i.test(nom)) {
            const boutonAdmin = formulaire.querySelector('button[type="submit"]');
            if (boutonAdmin) {
                boutonAdmin.disabled = true;
                boutonAdmin.textContent = "Vérification du code...";
            }
            try {
                const reponseAdmin = await fetch("/api/admin/activation-pseudo", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "same-origin",
                    body: JSON.stringify({ pseudo: nom })
                });
                const resultatAdmin = await reponseAdmin.json().catch(() => ({}));
                if (!reponseAdmin.ok) {
                    throw new Error(resultatAdmin.erreur || "Code administrateur incorrect.");
                }
                window.location.assign(resultatAdmin.destination || "/administrateur.html");
                return;
            } catch (erreurAdmin) {
                afficherMessage(erreurAdmin.message || "Impossible de vérifier le code administrateur.");
                if (boutonAdmin) {
                    boutonAdmin.disabled = false;
                    boutonAdmin.textContent = "S'inscrire";
                }
                return;
            }
        }

        // La validation HTML native est désactivée pour permettre le code admin seul.
        // En inscription normale, les champs obligatoires sont vérifiés ici.
        if (!nom || !email || !password || !confirmation || !typeProfil) {
            afficherMessage("Complète tous les champs obligatoires pour créer un compte.");
            return;
        }

        if (password !== confirmation) {
            afficherMessage("Les mots de passe ne correspondent pas.");
            return;
        }

        const niveauxEnseignant = Array.from(
            formulaire.querySelectorAll('input[name="niveauxEnseignant"]:checked')
        ).map((champ) => champ.value);

        if (typeProfil === "enseignant" && niveauxEnseignant.length === 0) {
            afficherMessage("Sélectionne au moins un niveau enseigné.");
            return;
        }

        const donnees = {
            nom,
            email,
            password,
            profil: typeProfil,
            niveauEleve: document.getElementById("niveauEleve")?.value || "",
            langue: langue?.value || "Français",
            niveauxEnseignant,
            codeEnseignant: document.getElementById("codeEnseignant")?.value.trim() || ""
        };

        const bouton = formulaire.querySelector('button[type="submit"]');
        if (bouton) {
            bouton.disabled = true;
            bouton.textContent = "Création du compte...";
        }

        try {
            const reponse = await fetch("/api/inscription", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(donnees)
            });
            const resultat = await reponse.json().catch(() => ({}));

            if (!reponse.ok) {
                throw new Error(resultat.erreur || "L'inscription n'a pas pu être effectuée.");
            }

            if (resultat.destination) {
                afficherMessage(resultat.message || "Ton compte a été créé. Ouverture de ton espace...");
                window.location.assign(resultat.destination);
                return;
            }

            afficherMessage(resultat.message || "Compte créé.");
        } catch (erreur) {
            afficherMessage(erreur.message || "Impossible de contacter le serveur.");
        } finally {
            if (bouton) {
                bouton.disabled = false;
                bouton.textContent = "S'inscrire";
            }
        }
    });
}
