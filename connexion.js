// Connexion EDUSIRA : vérification du compte par le serveur Flask.
const formulaireConnexion = document.getElementById("connexionForm");

if (formulaireConnexion) {
    formulaireConnexion.addEventListener("submit", async function (event) {
        event.preventDefault();

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const cibleDemandee = new URLSearchParams(window.location.search).get("next") || "";
        const bouton = formulaireConnexion.querySelector('button[type="submit"]');

        if (bouton) {
            bouton.disabled = true;
            bouton.textContent = "Connexion...";
        }

        try {
            const reponse = await fetch("/api/connexion", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password, next: cibleDemandee })
            });
            const resultat = await reponse.json().catch(() => ({}));

            if (!reponse.ok) {
                throw new Error(resultat.erreur || "Connexion impossible.");
            }

            window.location.assign(resultat.destination || "/dashboard-enseignant.html");
        } catch (erreur) {
            alert(erreur.message || "Impossible de contacter le serveur.");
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
    boutonMotDePasseOublie.addEventListener("click", function () {
        alert("La réinitialisation automatique du mot de passe n'est pas encore activée. Contacte l'administrateur de la plateforme.");
    });
}
