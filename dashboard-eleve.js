document.addEventListener("DOMContentLoaded", function () {
    const byId = id => document.getElementById(id);
    const menuToggle = byId("menuToggle");
    const sidebar = byId("sidebar");
    if (menuToggle && sidebar) {
        const setSidebar = open => {
            sidebar.classList.toggle("show", open);
            document.body.classList.toggle("sidebar-open", open);
            menuToggle.setAttribute("aria-expanded", String(open));
        };
        menuToggle.addEventListener("click", () => setSidebar(!sidebar.classList.contains("show")));
        sidebar.querySelectorAll("a[href]").forEach(link => link.addEventListener("click", () => setSidebar(false)));
        document.addEventListener("click", event => {
            if (window.innerWidth <= 768 && sidebar.classList.contains("show") &&
                !sidebar.contains(event.target) && !menuToggle.contains(event.target)) setSidebar(false);
        });
    }

    function message(text, isError = false) {
        const target = byId("studentSpaceStatus");
        if (target) {
            target.textContent = text;
            target.classList.toggle("is-error", isError);
        }
    }
    function text(id, value) { const el = byId(id); if (el) el.textContent = value; }
    function safeInitials(value) {
        return String(value || "Élève").trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toLocaleUpperCase("fr") || "ÉL";
    }
    function createCourseCard(course) {
        const card = document.createElement("article");
        card.className = "course-card";
        const icon = document.createElement("i");
        icon.className = "fa-solid fa-book-open";
        const title = document.createElement("h3"); title.textContent = course.titre || "Cours";
        const subject = document.createElement("p"); subject.textContent = `${course.matiere || "Matière"} · ${course.niveau_scolaire || "Mon niveau"}`;
        const teacher = document.createElement("p"); teacher.textContent = course.enseignant_nom ? `Publié par ${course.enseignant_nom}` : "Cours de ton professeur";
        const action = document.createElement("a");
        action.className = "course-link";
        if (course.document_url) { action.href = course.document_url; action.target = "_blank"; action.rel = "noopener"; action.textContent = "Ouvrir le document"; }
        else { action.href = `/senku.html?matiere=${encodeURIComponent(course.matiere || "")}`; action.textContent = "Réviser avec SENKU"; }
        card.append(icon, title, subject, teacher, action);
        return card;
    }
    async function chargerCours() {
        const grid = byId("coursesGrid");
        const recent = byId("recentCourses");
        if (!grid) return [];
        try {
            const response = await fetch("/api/eleve/cours", { credentials: "same-origin", headers: { Accept: "application/json" } });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.erreur || "Impossible de charger les cours.");
            const courses = Array.isArray(data.cours) ? data.cours : [];
            grid.replaceChildren();
            courses.slice(0, 4).forEach(course => grid.append(createCourseCard(course)));
            if (!courses.length) {
                const empty = document.createElement("p");
                empty.textContent = "Aucun cours n'a encore été publié par ton professeur pour ton niveau.";
                grid.append(empty);
            }
            if (recent) {
                recent.replaceChildren();
                const latest = courses.slice(0, 3);
                if (!latest.length) {
                    const empty = document.createElement("p"); empty.textContent = "Les cours publiés par ton professeur apparaîtront ici."; recent.append(empty);
                } else {
                    latest.forEach(course => {
                        const item = document.createElement("p");
                        item.textContent = `${course.titre} · ${course.matiere || "Matière"}`;
                        recent.append(item);
                    });
                }
            }
            text("studentCourseCount", String(courses.length));
            return courses;
        } catch (error) {
            grid.replaceChildren();
            const empty = document.createElement("p"); empty.textContent = error.message; grid.append(empty);
            if (recent) recent.textContent = "Impossible de charger les cours pour le moment.";
            return [];
        }
    }
    async function chargerEspace() {
        try {
            const response = await fetch("/api/eleve/espace", { credentials: "same-origin", headers: { Accept: "application/json" } });
            const data = await response.json().catch(() => ({}));
            if (response.status === 401) { window.location.assign("/connexion.html?next=%2Fdashboard-eleve.html"); return; }
            if (!response.ok) throw new Error(data.erreur || "Impossible de charger ton profil.");
            text("studentSidebarName", data.nom);
            text("studentTopbarName", data.nom);
            text("studentWelcomeName", (data.nom || "élève").split(/\s+/)[0]);
            text("studentGrade", data.niveau || "Non renseigné");
            text("studentTeacher", data.enseignant_nom || "Pas encore rattaché");
            text("studentProgressValue", data.progression == null ? "Non évalué" : `${Math.round(data.progression)}%`);
            const progressCircle = document.querySelector(".progress-circle");
            if (progressCircle && data.progression != null) {
                const value = Math.max(0, Math.min(100, Number(data.progression) || 0));
                progressCircle.style.background = `conic-gradient(#637F6C ${value * 3.6}deg, #D7E5D9 ${value * 3.6}deg)`;
            }
            text("studentSuccessRate", data.progression == null ? "Non évaluée" : `${Math.round(data.progression)}%`);
            text("studentQuizCount", String(data.quiz_realises ?? data.evaluations ?? 0));
            const joinPanel = byId("studentJoinPanel");
            if (joinPanel) joinPanel.hidden = Boolean(data.rattache);
            message(data.rattache ? `Ton compte est rattaché à ${data.enseignant_nom}.` : "Ton compte est actif. Saisis le code de ton professeur pour rejoindre sa classe.");
            return data;
        } catch (error) {
            message(error.message || "Impossible de charger ton espace.", true);
            if (/connecte|session/i.test(error.message || "")) window.location.assign("/connexion.html");
            return null;
        }
    }

    const joinForm = byId("studentJoinForm");
    if (joinForm) joinForm.addEventListener("submit", async event => {
        event.preventDefault();
        const input = byId("teacherCode");
        const feedback = byId("joinFeedback");
        const button = joinForm.querySelector('button[type="submit"]');
        if (!input || !input.value.trim()) return;
        if (button) { button.disabled = true; button.textContent = "Rattachement..."; }
        try {
            const response = await fetch("/api/eleve/rattachement", {
                method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ code: input.value.trim().toUpperCase() })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.erreur || "Le rattachement a échoué.");
            if (feedback) feedback.textContent = data.message || "Rattachement réussi.";
            input.value = "";
            await chargerEspace();
            await chargerCours();
        } catch (error) { if (feedback) feedback.textContent = error.message; }
        finally { if (button) { button.disabled = false; button.textContent = "Rejoindre la classe"; } }
    });

    const search = document.querySelector(".search-box input");
    if (search) search.addEventListener("input", () => {
        const term = search.value.trim().toLocaleLowerCase("fr");
        document.querySelectorAll("#coursesGrid .course-card").forEach(card => {
            card.hidden = !card.textContent.toLocaleLowerCase("fr").includes(term);
        });
    });
    const commencer = document.querySelector(".welcome-btn");
    if (commencer) commencer.addEventListener("click", () => window.location.assign("/mes-cours-eleve.html"));
    const senkuButton = byId("senkuButton");
    if (senkuButton) senkuButton.addEventListener("click", () => window.location.assign("/senku.html"));
    document.querySelectorAll(".student-senku-action").forEach(button => button.addEventListener("click", () => {
        window.location.assign("/senku.html?demande=resume");
    }));
    const back = byId("backButton");
    if (back) back.addEventListener("click", () => {
        if (document.referrer && new URL(document.referrer).origin === location.origin) history.back();
        else location.assign("/dashboard-eleve.html");
    });
    const progressCircle = document.querySelector(".progress-circle");
    chargerEspace().then(() => chargerCours());
});
