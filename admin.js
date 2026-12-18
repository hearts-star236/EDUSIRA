document.addEventListener("DOMContentLoaded", function () {
    const loginForm = document.getElementById("adminLoginForm");
    const adminPanel = document.getElementById("adminPanel");
    const adminCode = document.getElementById("adminCode");
    const adminMessage = document.getElementById("adminMessage");
    const pageCodeForm = document.getElementById("pageCodeForm");
    const pageCode = document.getElementById("pageCode");
    const pageCodeMessage = document.getElementById("pageCodeMessage");

    function afficherPanel(connecte) {
        loginForm.hidden = connecte;
        adminPanel.hidden = !connecte;
        if (connecte) pageCode.focus();
    }

    async function ouvrirCode(code) {
        pageCodeMessage.textContent = "Vérification du code…";
        pageCodeMessage.className = "admin-message";
        try {
            const response = await fetch("/api/admin/navigation", {
                method: "POST", headers: { "Content-Type": "application/json" },
                credentials: "same-origin", body: JSON.stringify({ code: code })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.erreur || "Code non reconnu.");
            window.location.assign(data.destination);
        } catch (error) {
            pageCodeMessage.textContent = error.message;
        }
    }

    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        adminMessage.textContent = "Vérification…";
        const button = loginForm.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const response = await fetch("/api/admin/connexion", {
                method: "POST", headers: { "Content-Type": "application/json" },
                credentials: "same-origin", body: JSON.stringify({ code: adminCode.value.trim() })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.erreur || "Accès refusé.");
            adminMessage.textContent = "Accès autorisé.";
            adminCode.value = "";
            afficherPanel(true);
        } catch (error) {
            adminMessage.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });

    pageCodeForm.addEventListener("submit", function (event) {
        event.preventDefault();
        if (pageCode.value.trim()) ouvrirCode(pageCode.value.trim());
    });

    document.querySelectorAll("[data-page-code]").forEach(function (button) {
        button.addEventListener("click", function () {
            pageCode.value = button.dataset.pageCode;
            ouvrirCode(button.dataset.pageCode);
        });
    });

    document.getElementById("adminLogout").addEventListener("click", async function () {
        await fetch("/api/admin/deconnexion", { method: "POST", credentials: "same-origin" });
        afficherPanel(false);
        adminMessage.textContent = "Session administrateur fermée.";
    });

    fetch("/api/admin/session", { credentials: "same-origin" })
        .then(r => r.json())
        .then(data => afficherPanel(Boolean(data.connecte)))
        .catch(() => afficherPanel(false));
});
