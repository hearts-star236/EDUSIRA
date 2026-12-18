document.addEventListener("DOMContentLoaded", function () {
    const menuToggle = document.getElementById("menuToggle");
    const sidebar = document.getElementById("sidebar");

    function setSidebar(open) {
        if (!sidebar || !menuToggle) return;
        sidebar.classList.toggle("show", open);
        document.body.classList.toggle("sidebar-open", open);
        menuToggle.setAttribute("aria-expanded", String(open));
        menuToggle.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
        menuToggle.textContent = open ? "✕" : "☰";
    }

    if (menuToggle && sidebar) {
        menuToggle.addEventListener("click", function (event) {
            event.stopPropagation();
            setSidebar(!sidebar.classList.contains("show"));
        });
        sidebar.querySelectorAll("a").forEach(function (link) {
            link.addEventListener("click", function () {
                if (window.innerWidth <= 900) setSidebar(false);
            });
        });
        document.addEventListener("click", function (event) {
            if (window.innerWidth <= 900 && sidebar.classList.contains("show") &&
                !sidebar.contains(event.target) && !menuToggle.contains(event.target)) {
                setSidebar(false);
            }
        });
        window.addEventListener("resize", function () {
            if (window.innerWidth > 900) setSidebar(false);
        });
    }

    const searchInput = document.getElementById("studentSearch");
    const gradeFilter = document.getElementById("gradeFilter");
    const tableBody = document.getElementById("studentsTableBody");
    const setText = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };

    function initials(name) {
        return String(name || "Élève").trim().split(/\s+/).slice(0, 2)
            .map(part => part.charAt(0).toLocaleUpperCase("fr")).join("") || "É";
    }

    function createStudentRow(student) {
        const row = document.createElement("tr");
        row.dataset.studentId = String(student.id);
        row.dataset.name = student.nom || "Élève";
        row.dataset.level = student.niveau_etude || "";

        const identityCell = document.createElement("td");
        const identity = document.createElement("div");
        identity.className = "student-identity";
        const avatar = document.createElement("span");
        avatar.className = "student-avatar";
        avatar.textContent = initials(student.nom);
        const name = document.createElement("strong");
        name.textContent = student.nom || "Élève";
        identity.append(avatar, name);
        identityCell.append(identity);

        const levelCell = document.createElement("td");
        levelCell.textContent = student.niveau_etude || "—";

        const progressCell = document.createElement("td");
        const progress = document.createElement("div");
        progress.className = "student-progress";
        const track = document.createElement("div");
        track.className = "student-progress-track";
        const fill = document.createElement("span");
        const progressLabel = document.createElement("strong");
        if (student.moyenne === null || student.moyenne === undefined) {
            fill.style.width = "0%";
            progressLabel.textContent = "Non évalué";
            progressLabel.className = "student-progress-unrated";
        } else {
            const valeur = Math.max(0, Math.min(100, Number(student.moyenne) || 0));
            fill.style.width = valeur + "%";
            progressLabel.textContent = Math.round(valeur) + "%";
        }
        track.append(fill);
        progress.append(track, progressLabel);
        progressCell.append(progress);

        const statusCell = document.createElement("td");
        const status = document.createElement("span");
        status.className = "student-status";
        if (student.moyenne === null || student.moyenne === undefined) {
            status.classList.add("status-progress");
            status.textContent = "À évaluer";
        } else if (student.tendance === "en baisse" || Number(student.moyenne) < 50) {
            status.classList.add("status-warning");
            status.textContent = "À accompagner";
        } else if (Number(student.moyenne) >= 75) {
            status.classList.add("status-good");
            status.textContent = "Bon suivi";
        } else {
            status.classList.add("status-progress");
            status.textContent = "En progression";
        }
        statusCell.append(status);

        const actionCell = document.createElement("td");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "student-view-btn";
        button.textContent = "Voir le profil";
        button.addEventListener("click", function () {
            const target = new URL("/meseleves.html", window.location.origin);
            target.searchParams.set("recherche", student.nom || "");
            target.searchParams.set("niveau", student.niveau_etude || "");
            target.searchParams.set("eleve", String(student.id));
            target.searchParams.set("ouvrirProfil", "1");
            window.location.assign(target.toString());
        });
        actionCell.append(button);
        row.append(identityCell, levelCell, progressCell, statusCell, actionCell);
        return row;
    }

    function filterStudents() {
        if (!tableBody) return;
        const search = (searchInput?.value || "").trim().toLocaleLowerCase("fr");
        const selectedLevel = gradeFilter?.value || "all";
        Array.from(tableBody.querySelectorAll("tr[data-student-id]")).forEach(function (row) {
            const name = (row.dataset.name || "").toLocaleLowerCase("fr");
            const level = row.dataset.level || "";
            row.hidden = !(name.includes(search) && (selectedLevel === "all" || level === selectedLevel));
        });
    }

    if (searchInput) searchInput.addEventListener("input", filterStudents);
    if (gradeFilter) gradeFilter.addEventListener("change", filterStudents);

    const copyCodeButton = document.getElementById("copyTeacherCode");
    if (copyCodeButton) {
        copyCodeButton.addEventListener("click", async function () {
            const code = document.getElementById("teacherJoinCode")?.textContent.trim();
            const feedback = document.getElementById("teacherCodeFeedback");
            if (!code || code === "Chargement..." || code === "—") return;
            try {
                await navigator.clipboard.writeText(code);
                if (feedback) feedback.textContent = "Code copié.";
            } catch (_) {
                if (feedback) feedback.textContent = "Code à communiquer : " + code;
            }
        });
    }

    async function chargerDashboard() {
        if (!tableBody) return;
        try {
            const sessionResponse = await fetch("/api/session", { credentials: "same-origin" });
            const sessionData = await sessionResponse.json().catch(() => ({}));
            setText("teacherGreetingName", sessionData.nom || "Enseignant");
            const response = await fetch("/api/enseignant/dashboard", {
                method: "GET",
                credentials: "same-origin",
                headers: { "Accept": "application/json" }
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.erreur || "Impossible de charger les élèves.");

            const students = Array.isArray(data.eleves) ? data.eleves : [];
            tableBody.replaceChildren();
            if (students.length) {
                students.forEach(student => tableBody.append(createStudentRow(student)));
            } else {
                const emptyRow = document.createElement("tr");
                const emptyCell = document.createElement("td");
                emptyCell.colSpan = 5;
                emptyCell.className = "students-empty";
                emptyCell.textContent = "Aucun élève n'est encore rattaché à ton compte. Communique ton code de classe aux élèves pour qu'ils le saisissent à l'inscription.";
                emptyRow.append(emptyCell);
                tableBody.append(emptyRow);
            }

            const total = students.length;
            const assessed = students.filter(student => student.moyenne !== null && student.moyenne !== undefined);
            const average = assessed.length
                ? Math.round(assessed.reduce((sum, student) => sum + Number(student.moyenne), 0) / assessed.length)
                : null;
            const supportCount = students.filter(student =>
                student.moyenne === null || student.moyenne === undefined ||
                student.tendance === "en baisse" || Number(student.moyenne) < 50
            ).length;

            setText("dashboardStudentCount", total);
            setText("teacherPublishedCourses", data.cours_publies ?? 0);
            setText("totalStudentsDisplay", total);
            setText("studentsSupportDisplay", supportCount);
            setText("dashboardStudentsSupport", supportCount);
            setText("averageProgressDisplay", average === null ? "—" : average + "%");
            setText("dashboardAverageProgress", average === null ? "—" : average + "%");
            setText("studentCount", total);
            setText("availablePlaces", Math.max(0, 50 - total) + " places disponibles");

            const capacityProgress = document.getElementById("capacityProgress");
            const capacityStatus = document.getElementById("capacityStatus");
            const capacityMessage = document.getElementById("capacityMessage");
            const percentage = Math.min(100, (total / 50) * 100);
            if (capacityProgress) capacityProgress.style.width = percentage + "%";
            if (capacityStatus) capacityStatus.textContent = total >= 50
                ? "Capacité maximale atteinte"
                : total >= 40 ? "Capacité bientôt atteinte" : "Capacité disponible";
            if (capacityMessage) capacityMessage.textContent = total >= 50
                ? "La capacité maximale affichée est atteinte."
                : "Vous pouvez encore accueillir des élèves.";

            const codeElement = document.getElementById("teacherJoinCode");
            if (codeElement) codeElement.textContent = data.code_rattachement || "Compte enseignant requis";
            const note = document.getElementById("studentsDataNote");
            if (note) {
                if (!data.code_rattachement) {
                    note.textContent = "Tu consultes probablement cet espace avec le code administrateur. Connecte-toi avec ton compte enseignant habituel pour obtenir ton code personnel et voir tes élèves.";
                } else {
                    note.textContent = total
                        ? "Ces profils correspondent aux élèves réellement rattachés à ton compte. Les progressions apparaissent après les évaluations."
                        : "Les élèves apparaîtront ici après avoir créé leur compte et saisi ton code de rattachement.";
                }
            }
            filterStudents();
        } catch (error) {
            tableBody.replaceChildren();
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 5;
            cell.className = "students-empty";
            cell.textContent = error.message || "Erreur lors du chargement du tableau de bord.";
            row.append(cell);
            tableBody.append(row);
            setText("teacherJoinCode", "Indisponible");
        }
    }

    chargerDashboard();
});
