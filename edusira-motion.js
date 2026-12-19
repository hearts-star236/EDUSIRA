/* EDUSIRA Motion Experience — animations décoratives uniquement.
   Aucun formulaire, appel API, stockage ou traitement métier n'est modifié. */
(() => {
    "use strict";

    const path = (window.location.pathname || "/").toLowerCase();

    // Socle PWA : manifeste et cache de ressources publiques uniquement.
    // Les pages privées, sessions et réponses API ne sont jamais mises en cache.
    if (!document.querySelector('link[rel="manifest"]')) {
        const manifest = document.createElement("link");
        manifest.rel = "manifest";
        manifest.href = "/manifest.webmanifest";
        document.head.appendChild(manifest);
    }
    if (!document.querySelector('meta[name="theme-color"]')) {
        const theme = document.createElement("meta");
        theme.name = "theme-color";
        theme.content = "#173b70";
        document.head.appendChild(theme);
    }
    if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) {
        const capable = document.createElement("meta");
        capable.name = "apple-mobile-web-app-capable";
        capable.content = "yes";
        document.head.appendChild(capable);
    }

    if ("serviceWorker" in navigator && window.isSecureContext) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("/service-worker.js", { scope: "/" })
                .catch(error => console.warn("EDUSIRA : installation hors ligne indisponible.", error));
        }, { once: true });
    }

    // Indication discrète de l'état réseau, sans bloquer les fonctions existantes.
    const afficherEtatReseau = () => {
        let indicateur = document.getElementById("edusira-network-status");
        if (!navigator.onLine) {
            if (!indicateur) {
                indicateur = document.createElement("div");
                indicateur.id = "edusira-network-status";
                indicateur.setAttribute("role", "status");
                indicateur.textContent = "Mode hors connexion — certaines fonctions sont indisponibles";
                indicateur.style.cssText = "position:fixed;z-index:9999;left:12px;right:12px;bottom:12px;padding:11px 14px;border-radius:12px;background:#7c2d12;color:#fff;text-align:center;font:600 13px system-ui;box-shadow:0 4px 18px #0002";
                document.body.appendChild(indicateur);
            }
        } else if (indicateur) {
            indicateur.remove();
        }
    };
    window.addEventListener("online", afficherEtatReseau);
    window.addEventListener("offline", afficherEtatReseau);
    afficherEtatReseau();

    // À la déconnexion, effacer les données pédagogiques locales de cet appareil.
    document.addEventListener("click", event => {
        const lien = event.target.closest("a[href]");
        if (!lien) return;
        let destination;
        try { destination = new URL(lien.href, window.location.href); } catch (_) { return; }
        if (destination.origin !== window.location.origin || destination.pathname !== "/deconnexion") return;
        event.preventDefault();
        const nettoyage = window.EDUSIRAOffline?.clearAll
            ? window.EDUSIRAOffline.clearAll().catch(() => {})
            : Promise.resolve();
        Promise.resolve(nettoyage).finally(() => {
            navigator.serviceWorker?.controller?.postMessage("CLEAR_PRIVATE_CACHE");
            window.location.assign(destination.href);
        });
    }, true);

    const configs = [
        { match: p => p === "/" || p.endsWith("/index.html"), page: "home", target: ".welcome-container", words: ["APPRENDRE", "EXPLORER", "GRANDIR"] },
        { match: p => p.endsWith("/connexion.html"), page: "login", target: ".login-container", words: ["CONFIANCE", "PROGRÈS", "RÉUSSIR"] },
        { match: p => p.endsWith("/inscription.html"), page: "register", target: ".inscription-container", words: ["DÉCOUVRIR", "APPRENDRE", "GRANDIR"] },
        { match: p => p.endsWith("/dashboard-enseignant.html"), page: "dashboard", target: ".welcome-section", words: ["ENSEIGNER", "INSPIRER", "ACCOMPAGNER"] },
        { match: p => p.endsWith("/mescours.html"), page: "courses", target: ".welcome-section", words: ["CRÉER", "TRANSMETTRE", "PARTAGER"] },
        { match: p => p.endsWith("/meseleves.html"), page: "students", target: ".welcome-section", words: ["ENCOURAGER", "PROGRESSER", "RÉUSSIR"] },
        { match: p => p.endsWith("/senku.html"), page: "senku", target: ".welcome-screen", words: ["ÉCOUTER", "COMPRENDRE", "APPRENDRE"] },
        { match: p => p.endsWith("/parametres.html"), page: "settings", target: ".settings-wrap", words: ["ORGANISER", "PERSONNALISER", "AVANCER"] },
        { match: p => p.endsWith("/administrateur.html"), page: "admin", target: ".admin-card", words: ["PILOTER", "ORGANISER", "SÉCURISER"] }
    ];

    const config = configs.find(item => item.match(path));
    if (!config) return;

    document.body.classList.add(`edusira-page-${config.page}`);

    const stage = document.querySelector(config.target);
    if (stage) {
        stage.classList.add("edusira-motion-stage");
        if (!stage.querySelector(":scope > .edusira-floating-words")) {
            const layer = document.createElement("div");
            layer.className = "edusira-floating-words";
            layer.setAttribute("aria-hidden", "true");
            config.words.forEach(word => {
                const chip = document.createElement("span");
                chip.className = "edusira-float-word";
                chip.textContent = word;
                layer.appendChild(chip);
            });
            stage.appendChild(layer);
        }
    }

    const revealTargets = document.querySelectorAll(
        ".welcome-section, .stats-container, .capacity-section, .senku-section, " +
        ".students-section, .dashboard-sections, .courses-header, .courses-toolbar, " +
        ".courses-grid, .welcome-screen, .suggestion-grid, .login-form, " +
        ".register-link, .settings-card, .admin-panel"
    );

    revealTargets.forEach((element, index) => {
        if (element.classList.contains("edusira-reveal")) return;
        element.classList.add("edusira-reveal");
        element.style.setProperty("--edusira-delay", `${Math.min(index * 85, 510)}ms`);
    });


    // Navigation mobile commune : voile de fond, fermeture par clic extérieur/Echap.
    // Le script respecte les gestionnaires existants des différentes pages.
    const dashboardShell = document.querySelector(".dashboard-container, .senku-container");
    const mobileSidebar = dashboardShell ? dashboardShell.querySelector(".sidebar") : null;
    const mainArea = dashboardShell ? dashboardShell.querySelector(".main-content") : null;
    let mobileToggle = dashboardShell ? dashboardShell.querySelector(".menu-toggle") : null;

    // La page Paramètres n'avait pas de bouton de menu : on l'ajoute uniquement si nécessaire.
    if (mobileSidebar && mainArea && !mobileToggle && path.endsWith("/parametres.html")) {
        mobileToggle = document.createElement("button");
        mobileToggle.type = "button";
        mobileToggle.className = "edusira-mobile-menu-button";
        mobileToggle.textContent = "☰";
        mobileToggle.setAttribute("aria-label", "Ouvrir le menu");
        mobileToggle.setAttribute("aria-expanded", "false");
        mobileToggle.setAttribute("aria-controls", mobileSidebar.id || "edusira-mobile-sidebar");
        if (!mobileSidebar.id) mobileSidebar.id = "edusira-mobile-sidebar";
        mainArea.insertBefore(mobileToggle, mainArea.firstChild);
        mobileToggle.addEventListener("click", () => {
            mobileSidebar.classList.toggle("show");
            syncMobileMenu();
        });
    }

    let menuBackdrop = null;
    if (mobileSidebar && mobileToggle) {
        menuBackdrop = document.createElement("button");
        menuBackdrop.type = "button";
        menuBackdrop.className = "edusira-mobile-backdrop";
        menuBackdrop.setAttribute("aria-label", "Fermer le menu de navigation");
        document.body.appendChild(menuBackdrop);

        const syncMobileMenu = () => {
            const isMobile = window.matchMedia("(max-width: 768px)").matches;
            const isOpen = isMobile && mobileSidebar.classList.contains("show");
            menuBackdrop.classList.toggle("is-visible", isOpen);
            document.body.classList.toggle("edusira-menu-open", isOpen);
            mobileToggle.setAttribute("aria-expanded", String(isOpen));
            mobileToggle.setAttribute("aria-label", isOpen ? "Fermer le menu" : "Ouvrir le menu");
            if (isMobile && mobileToggle.classList.contains("menu-toggle")) {
                mobileToggle.textContent = isOpen ? "✕" : "☰";
            }
        };

        // Les scripts de chaque page ouvrent/ferment déjà la classe .show.
        mobileToggle.addEventListener("click", () => window.requestAnimationFrame(syncMobileMenu));
        mobileSidebar.querySelectorAll("a[href]").forEach(link => {
            link.addEventListener("click", () => window.requestAnimationFrame(syncMobileMenu));
        });
        ["#closeSidebar", ".sidebar-header button", "#newChat"].forEach(selector => {
            mobileSidebar.querySelectorAll(selector).forEach(control => {
                control.addEventListener("click", () => window.requestAnimationFrame(syncMobileMenu));
            });
        });
        menuBackdrop.addEventListener("click", () => {
            mobileSidebar.classList.remove("show");
            syncMobileMenu();
        });
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && mobileSidebar.classList.contains("show")) {
                mobileSidebar.classList.remove("show");
                syncMobileMenu();
                mobileToggle.focus();
            }
        });
        window.addEventListener("resize", syncMobileMenu, { passive: true });
        syncMobileMenu();
    }

})();
