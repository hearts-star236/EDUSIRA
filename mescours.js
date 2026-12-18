document.addEventListener("DOMContentLoaded", function () {
    const $ = (id) => document.getElementById(id);
    const coursesGrid = $("coursesGrid");
    const emptyCourses = $("emptyCourses");
    const addCourseBtn = $("addCourseBtn");
    const courseSearch = $("courseSearch");
    const subjectFilter = $("subjectFilter");
    const levelFilter = $("levelFilter");
    const totalCourses = $("totalCourses");
    const publishedCourses = $("publishedCourses");
    const draftCourses = $("draftCourses");
    const totalLevels = $("totalLevels");
    const menuToggle = $("menuToggle");
    const sidebar = $("sidebar");
    const sidebarCloseBtn = document.querySelector(".sidebar-header button");
    const coursePanel = $("coursePanel");
    const panelOverlay = $("panelOverlay");
    const closePanelBtn = $("closePanelBtn");
    const cancelCourseBtn = $("cancelCourseBtn");
    const courseForm = $("courseForm");
    const courseName = $("courseName");
    const courseSubject = $("courseSubject");
    const courseLevel = $("courseLevel");
    const courseChapter = $("courseChapter");
    const courseLesson = $("courseLesson");
    const courseDescription = $("courseDescription");
    const courseStatus = $("courseStatus");
    const coursePDF = $("coursePDF");
    const pdfFileName = $("pdfFileName");
    const NO_FILE_TEXT = "Aucun fichier sélectionné.";
    let courses = [];

    const required = { coursesGrid, emptyCourses, addCourseBtn, courseSearch, subjectFilter,
        levelFilter, totalCourses, publishedCourses, draftCourses, totalLevels, coursePanel,
        panelOverlay, closePanelBtn, cancelCourseBtn, courseForm, courseName, courseSubject,
        courseLevel, courseChapter, courseLesson, courseDescription, courseStatus, coursePDF, pdfFileName };
    const missing = Object.entries(required).filter(([, element]) => !element).map(([name]) => name);
    if (missing.length) {
        console.error("Éléments HTML manquants dans Mes cours :", missing.join(", "));
        return;
    }

    function setSidebar(open) {
        if (!sidebar || !menuToggle) return;
        sidebar.classList.toggle("show", open);
        menuToggle.setAttribute("aria-expanded", String(open));
    }
    if (menuToggle && sidebar) {
        menuToggle.addEventListener("click", (event) => {
            event.stopPropagation();
            setSidebar(!sidebar.classList.contains("show"));
        });
        if (sidebarCloseBtn) sidebarCloseBtn.addEventListener("click", () => setSidebar(false));
        document.addEventListener("click", (event) => {
            if (sidebar.classList.contains("show") && !sidebar.contains(event.target) && !menuToggle.contains(event.target)) setSidebar(false);
        });
        window.addEventListener("resize", () => { if (window.innerWidth > 900) setSidebar(false); });
    }

    function openPanel() {
        coursePanel.classList.add("active");
        panelOverlay.classList.add("active");
        document.body.style.overflow = "hidden";
        courseName.focus();
    }
    function closePanel() {
        coursePanel.classList.remove("active");
        panelOverlay.classList.remove("active");
        document.body.style.overflow = "";
        courseForm.reset();
        pdfFileName.textContent = NO_FILE_TEXT;
    }
    addCourseBtn.addEventListener("click", openPanel);
    closePanelBtn.addEventListener("click", closePanel);
    cancelCourseBtn.addEventListener("click", closePanel);
    panelOverlay.addEventListener("click", closePanel);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            if (coursePanel.classList.contains("active")) closePanel();
            setSidebar(false);
        }
    });

    coursePDF.addEventListener("change", () => {
        const file = coursePDF.files[0];
        if (!file) { pdfFileName.textContent = NO_FILE_TEXT; return; }
        if (!(file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))) {
            alert("Veuillez sélectionner un fichier PDF valide.");
            coursePDF.value = "";
            pdfFileName.textContent = NO_FILE_TEXT;
            return;
        }
        if (file.size > 24 * 1024 * 1024) {
            alert("Le PDF dépasse la taille maximale de 24 Mo.");
            coursePDF.value = "";
            pdfFileName.textContent = NO_FILE_TEXT;
            return;
        }
        pdfFileName.textContent = "📄 " + file.name;
    });

    function makeElement(tag, className, content) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (content !== undefined) el.textContent = content;
        return el;
    }
    function filteredCourses() {
        const term = courseSearch.value.trim().toLocaleLowerCase("fr");
        return courses.filter(course => {
            const searchable = [course.titre, course.matiere, course.chapitre, course.lecon, course.description]
                .filter(Boolean).join(" ").toLocaleLowerCase("fr");
            return searchable.includes(term) &&
                (subjectFilter.value === "all" || course.matiere === subjectFilter.value) &&
                (levelFilter.value === "all" || course.niveau_scolaire === levelFilter.value);
        });
    }
    function createCourseCard(course) {
        const card = makeElement("article", "course-card");
        const banner = makeElement("div", "course-banner", "📚");
        const info = makeElement("div", "course-info");
        info.append(
            makeElement("h3", "", course.titre || "Cours"),
            makeElement("p", "", course.matiere || "Matière"),
            makeElement("p", "", "Chapitre : " + (course.chapitre || "Non renseigné")),
            makeElement("p", "", "Leçon : " + (course.lecon || "Non renseignée"))
        );
        if (course.description) info.append(makeElement("p", "", course.description));
        if (course.pdf_nom) info.append(makeElement("p", "", "📄 " + course.pdf_nom));
        const meta = makeElement("div", "course-meta");
        meta.append(makeElement("span", "course-level", course.niveau_scolaire || "Tous niveaux"));
        meta.append(makeElement("span", "course-status " + course.statut, course.statut === "published" ? "Publié" : "Brouillon"));
        info.append(meta);
        const actions = makeElement("div", "course-actions");
        const toggle = makeElement("button", "edit-course", course.statut === "published" ? "Dépublier" : "Publier");
        toggle.type = "button";
        toggle.addEventListener("click", () => changerPublication(course, course.statut === "published" ? "draft" : "published"));
        const remove = makeElement("button", "delete-course", "Supprimer");
        remove.type = "button";
        remove.addEventListener("click", () => supprimerCours(course));
        actions.append(toggle, remove);
        info.append(actions);
        card.append(banner, info);
        return card;
    }
    function updateStats() {
        totalCourses.textContent = String(courses.length);
        publishedCourses.textContent = String(courses.filter(c => c.statut === "published").length);
        draftCourses.textContent = String(courses.filter(c => c.statut === "draft").length);
        totalLevels.textContent = String(new Set(courses.map(c => c.niveau_scolaire).filter(Boolean)).size);
    }
    function render() {
        const shown = filteredCourses();
        coursesGrid.replaceChildren();
        shown.forEach(course => coursesGrid.append(createCourseCard(course)));
        emptyCourses.hidden = shown.length !== 0;
        updateStats();
    }
    async function requestJSON(url, options = {}) {
        const response = await fetch(url, { credentials: "same-origin", ...options });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.erreur || "Une erreur est survenue.");
        return data;
    }
    async function loadCourses() {
        try {
            const data = await requestJSON("/api/enseignant/cours", { headers: { Accept: "application/json" } });
            courses = Array.isArray(data.cours) ? data.cours : [];
            render();
        } catch (error) {
            coursesGrid.replaceChildren();
            emptyCourses.hidden = false;
            const paragraph = emptyCourses.querySelector("p");
            if (paragraph) paragraph.textContent = error.message;
        }
    }
    async function changerPublication(course, statut) {
        try {
            await requestJSON(`/api/enseignant/cours/${course.id}/publication`, {
                method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ statut })
            });
            await loadCourses();
        } catch (error) { alert(error.message); }
    }
    async function supprimerCours(course) {
        if (!confirm(`Supprimer le cours « ${course.titre} » ?`)) return;
        try {
            await requestJSON(`/api/enseignant/cours/${course.id}`, { method: "DELETE" });
            await loadCourses();
        } catch (error) { alert(error.message); }
    }

    courseForm.addEventListener("submit", async event => {
        event.preventDefault();
        const file = coursePDF.files[0];
        if (!file || !(file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))) {
            alert("Sélectionne un document PDF valide."); coursePDF.focus(); return;
        }
        const form = new FormData();
        form.append("titre", courseName.value.trim());
        form.append("matiere", courseSubject.value);
        form.append("niveau", courseLevel.value);
        form.append("chapitre", courseChapter.value.trim());
        form.append("lecon", courseLesson.value.trim());
        form.append("description", courseDescription.value.trim());
        form.append("statut", courseStatus.value);
        form.append("document", file);
        const button = courseForm.querySelector('button[type="submit"]');
        if (button) { button.disabled = true; button.textContent = "Enregistrement..."; }
        try {
            await requestJSON("/api/enseignant/cours", { method: "POST", body: form });
            closePanel();
            await loadCourses();
        } catch (error) { alert(error.message); }
        finally { if (button) { button.disabled = false; button.textContent = "Enregistrer le cours"; } }
    });
    courseSearch.addEventListener("input", render);
    subjectFilter.addEventListener("change", render);
    levelFilter.addEventListener("change", render);
    loadCourses();
});
