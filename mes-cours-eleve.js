document.addEventListener("DOMContentLoaded", function () {
    const sidebar = document.getElementById("sidebar");
    const menuToggle = document.getElementById("menuToggle");
    if (menuToggle && sidebar) {
        menuToggle.addEventListener("click", () => {
            const open = sidebar.classList.toggle("show");
            menuToggle.setAttribute("aria-expanded", String(open));
        });
        sidebar.querySelectorAll("a[href]").forEach(link => link.addEventListener("click", () => sidebar.classList.remove("show")));
    }

    const search = document.getElementById("searchCourse");
    const subjectCards = Array.from(document.querySelectorAll(".subject-card"));
    const filters = Array.from(document.querySelectorAll(".filter-btn"));
    const empty = document.getElementById("emptyState");
    const count = document.getElementById("subjectsCount");
    const coursesList = document.getElementById("teacherCoursesList");
    const recentList = document.getElementById("recentCoursesContainer");
    const feedback = document.getElementById("studentCoursesFeedback");
    let filter = "all";
    let courses = [];
    let selectedSubject = "all";

    function dateDuCours(course) {
        if (!course.cree_le) return null;
        const date = new Date(String(course.cree_le).replace(" ", "T") + (String(course.cree_le).endsWith("Z") ? "" : "Z"));
        return Number.isNaN(date.getTime()) ? null : date;
    }
    function estRecent(course) {
        const date = dateDuCours(course);
        if (!date) return false;
        const age = Date.now() - date.getTime();
        return age >= 0 && age <= 7 * 24 * 60 * 60 * 1000;
    }
    function actualiserMatieres() {
        subjectCards.forEach(card => {
            const matiere = card.dataset.matiere || "";
            const correspondants = courses.filter(course => course.matiere === matiere);
            const disponible = correspondants.length > 0;
            const nouveau = correspondants.some(estRecent);
            card.dataset.disponible = String(disponible);
            card.dataset.nouveau = String(nouveau);
            const badge = card.querySelector(".subject-badge");
            if (badge) badge.hidden = !nouveau;
        });
    }
    function creerCoursCard(course) {
        const card = document.createElement("article");
        card.className = "teacher-course-card";
        card.dataset.subject = course.matiere || "";
        card.dataset.search = `${course.titre || ""} ${course.matiere || ""} ${course.chapitre || ""} ${course.lecon || ""} ${course.description || ""}`.toLocaleLowerCase("fr");
        card.dataset.recent = String(estRecent(course));

        const h = document.createElement("h3"); h.textContent = course.titre || "Cours";
        const p = document.createElement("p");
        p.textContent = [course.chapitre, course.lecon, course.description].filter(Boolean).join(" · ") || "Contenu pédagogique publié par ton professeur.";
        const meta = document.createElement("span");
        meta.className = "teacher-course-meta";
        meta.textContent = `${course.matiere || "Matière"} · ${course.niveau_scolaire || "Mon niveau"} · ${course.enseignant_nom || "Professeur"}`;
        card.append(h, p, meta);

        if (course.texte_fr) {
            const details = document.createElement("details");
            const summary = document.createElement("summary"); summary.textContent = "Lire le contenu du cours";
            const content = document.createElement("p"); content.textContent = course.texte_fr;
            details.append(summary, content); card.append(details);
        }
        const button = document.createElement("button"); button.type = "button";
        if (course.document_url) {
            button.textContent = "Ouvrir le document PDF";
            button.addEventListener("click", async () => {
                if (navigator.onLine) { window.open(course.document_url, "_blank", "noopener"); return; }
                try {
                    const saved = await window.EDUSIRAOffline.getPdf(course.id);
                    if (!saved?.blob) throw new Error("Ce PDF n'a pas encore été téléchargé.");
                    const url = URL.createObjectURL(saved.blob);
                    const opened = window.open(url, "_blank", "noopener");
                    if (!opened) { const link = document.createElement("a"); link.href = url; link.download = saved.name; link.click(); }
                    setTimeout(() => URL.revokeObjectURL(url), 60000);
                } catch (error) { if (feedback) feedback.textContent = error.message; }
            });
        } else {
            button.textContent = "Réviser avec SENKU";
            button.addEventListener("click", () => window.location.assign("/senku.html?matiere=" + encodeURIComponent(course.matiere || "")));
        }
        const download = document.createElement("button"); download.type = "button";
        download.textContent = "Enregistrer pour hors connexion";
        download.addEventListener("click", async () => {
            download.disabled = true; download.textContent = "Enregistrement...";
            try {
                const result = await window.EDUSIRAOffline.downloadCourse(course);
                download.textContent = result.pdf ? "Cours et PDF téléchargés" : "Cours enregistré";
                if (feedback) feedback.textContent = "Ce cours est maintenant conservé sur cet appareil.";
            } catch (error) {
                download.textContent = "Réessayer le téléchargement";
                if (feedback) feedback.textContent = error.message;
            } finally { download.disabled = false; }
        });
        card.append(button, download);
        return card;
    }
    function appliquerFiltres() {
        const term = (search?.value || "").trim().toLocaleLowerCase("fr");
        let visible = 0;
        subjectCards.forEach(card => {
            const name = (card.dataset.matiere || "").toLocaleLowerCase("fr");
            const hasCourse = card.dataset.disponible === "true";
            const isNew = card.dataset.nouveau === "true";
            const matchesText = name.includes(term) || card.textContent.toLocaleLowerCase("fr").includes(term);
            const matchesFilter = filter === "available" ? hasCourse : filter === "new" ? isNew : true;
            const matchesSubject = selectedSubject === "all" || card.dataset.matiere === selectedSubject;
            card.hidden = !(matchesText && matchesFilter && matchesSubject);
            if (!card.hidden) visible++;
        });
        if (count) count.textContent = `${visible} matière(s)`;
        if (empty) empty.hidden = visible !== 0;

        document.querySelectorAll(".teacher-course-card").forEach(card => {
            const matchesText = (card.dataset.search || "").includes(term);
            const matchesSubject = selectedSubject === "all" || card.dataset.subject === selectedSubject;
            const matchesFilter = filter === "new" ? card.dataset.recent === "true" : true;
            card.hidden = !(matchesText && matchesSubject && matchesFilter);
        });
    }
    function afficherCours() {
        if (!coursesList) return;
        coursesList.replaceChildren();
        if (!courses.length) {
            const box = document.createElement("div"); box.className = "recent-empty";
            const title = document.createElement("h3"); title.textContent = "Aucun cours publié pour le moment";
            const paragraph = document.createElement("p"); paragraph.textContent = "Demande à ton professeur de publier un cours pour ton niveau.";
            box.append(title, paragraph); coursesList.append(box); return;
        }
        courses.forEach(course => coursesList.append(creerCoursCard(course)));
    }
    function afficherRecents() {
        if (!recentList) return;
        recentList.replaceChildren();
        const derniers = courses.slice(0, 3);
        if (!derniers.length) {
            const box = document.createElement("div"); box.className = "recent-empty";
            const title = document.createElement("h3"); title.textContent = "Aucun nouveau cours pour le moment";
            const paragraph = document.createElement("p"); paragraph.textContent = "Les cours publiés par ton professeur apparaîtront ici.";
            box.append(title, paragraph); recentList.append(box); return;
        }
        derniers.forEach(course => {
            const item = document.createElement("p");
            item.textContent = `${course.titre || "Cours"} · ${course.matiere || "Matière"} · ${course.niveau_scolaire || "Niveau"}`;
            recentList.append(item);
        });
    }
    async function chargerCours() {
        try {
            const response = await fetch("/api/eleve/cours", { credentials: "same-origin", headers: { Accept: "application/json" } });
            const data = await response.json().catch(() => ({}));
            if (response.status === 401) { window.location.assign("/connexion.html?next=%2Fmes-cours-eleve.html"); return; }
            if (!response.ok) throw new Error(data.erreur || "Impossible de charger les cours.");
            courses = Array.isArray(data.cours) ? data.cours : [];
            await window.EDUSIRAOffline?.saveCourses(courses);
            actualiserMatieres();
            afficherCours();
            afficherRecents();
            appliquerFiltres();
            if (feedback) feedback.textContent = courses.length ? `${courses.length} cours publié(s) disponible(s) pour ta classe.` : "Aucun cours publié n'est encore disponible pour ta classe.";
        } catch (error) {
            try {
                courses = await window.EDUSIRAOffline.getCourses();
                actualiserMatieres(); afficherCours(); afficherRecents(); appliquerFiltres();
                if (feedback) feedback.textContent = courses.length
                    ? "Mode hors connexion : seuls les cours déjà enregistrés sur cet appareil sont disponibles."
                    : "Aucun cours n'a encore été enregistré pour une consultation hors connexion.";
            } catch (_) {
                if (coursesList) coursesList.textContent = error.message;
                if (feedback) feedback.textContent = error.message;
            }
        }
    }
    if (search) search.addEventListener("input", appliquerFiltres);
    filters.forEach(button => button.addEventListener("click", () => {
        filters.forEach(item => item.classList.toggle("active", item === button));
        filter = button.dataset.filter || "all";
        appliquerFiltres();
    }));
    subjectCards.forEach(card => card.addEventListener("click", () => {
        selectedSubject = selectedSubject === card.dataset.matiere ? "all" : card.dataset.matiere;
        subjectCards.forEach(item => item.classList.toggle("is-selected", item === card && selectedSubject !== "all"));
        appliquerFiltres();
    }));
    chargerCours();
});
