// Connexion EDUSIRA avec Managed Better Auth et liaison sécurisée des anciens comptes.
const formulaireConnexion = document.getElementById("connexionForm");

if (formulaireConnexion) {
    formulaireConnexion.addEventListener("submit", async function (event) {
        event.preventDefault();

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const bouton = formulaireConnexion.querySelector('button[type="submit"]');

        if (bouton) {
            bouton.disabled = true;
            bouton.textContent = "Connexion...";
        }

        try {
            const neon = await import("./neon-auth-client.js");
            const authClient = await neon.getNeonAuthClient();
            let connecte = false;

            try {
                await authClient.signIn.email({ email, password });
                connecte = true;
            } catch (erreurConnexionNeon) {
                // Migration sans perte : l'ancien mot de passe SQLite est vérifié
                // côté serveur avant de créer une nouvelle identité Neon.
                const ancienCompte = await neon.prepareLegacyAccount(email, password);
                if (!ancienCompte.legacy_exists) {
                    throw new Error("Adresse e-mail ou mot de passe incorrect.");
                }

                try {
                    await authClient.signUp.email({
                        email,
                        password,
                        name: ancienCompte.nom || email
                    });
                    connecte = true;
                } catch (erreurCreationNeon) {
                    throw new Error(
                        "Ton ancien compte EDUSIRA est reconnu, mais cette adresse possède déjà un compte Neon. Essaie avec le mot de passe de ce compte Neon ou réinitialise-le."
                    );
                }
            }

            if (!connecte) {
                throw new Error("La connexion Neon n'a pas abouti.");
            }

            // Les comptes déjà liés à Neon entrent directement. Un profil SQLite
            // non encore lié exige une seconde preuve avec son ancien mot de passe.
            let resultat;
            try {
                resultat = await neon.bridgeEdusiraProfile(authClient, {});
            } catch (erreurLiaison) {
                if (erreurLiaison.code === "legacy_proof_required") {
                    await neon.prepareLegacyAccount(email, password);
                    resultat = await neon.bridgeEdusiraProfile(authClient, {});
                } else if (erreurLiaison.code === "profile_required") {
                    throw new Error(
                        "Ton compte Neon est valide, mais ton profil EDUSIRA n'est pas encore configuré. Utilise « Créer un compte » pour choisir ton profil et ta classe."
                    );
                } else {
                    throw erreurLiaison;
                }
            }

            window.location.assign(resultat.destination || "/");
        } catch (erreur) {
            alert(erreur.message || "Impossible de contacter Neon Auth.");
        } finally {
            if (bouton) {
                bouton.disabled = false;
                bouton.textContent = "Se connecter";
            }
        }
    });
}

const boutonMotDePasseOublie = document.getElementById("forgotPasswordBtn");
if (boutonMotDePasseOublie) {
    boutonMotDePasseOublie.addEventListener("click", async function () {
        try {
            const neon = await import("./neon-auth-client.js");
            const authClient = await neon.getNeonAuthClient();
            const email = document.getElementById("email").value.trim();
            if (!email) {
                alert("Saisis d'abord ton adresse e-mail.");
                return;
            }
            await authClient.requestPasswordReset({
                email,
                redirectTo: window.location.origin + "/reset-password.html"
            });
            alert("Un e-mail de réinitialisation a été envoyé si cette adresse possède un compte.");
        } catch (erreur) {
            alert(erreur.message || "La réinitialisation n'a pas pu être demandée.");
        }
    });
}
