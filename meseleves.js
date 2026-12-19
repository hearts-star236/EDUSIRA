document.addEventListener("DOMContentLoaded", function () {
    const $ = id => document.getElementById(id);
    const search = $("studentSearch"), grade = $("gradeFilter"), body = $("studentsTableBody");
    if (!body) return;
    const params = new URLSearchParams(location.search);
    if (search) search.value = params.get("recherche") || "";
    if (grade && [...grade.options].some(o => o.value === (params.get("niveau") || "all"))) grade.value = params.get("niveau") || "all";
    const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };
    let students = [];
    let quizResults = [];
    const initials = name => String(name || "Élève").trim().split(/\s+/).slice(0,2).map(x => x[0] || "").join("").toLocaleUpperCase("fr") || "ÉL";
    function rowFor(student) {
        const row = document.createElement("tr"); row.dataset.studentId = student.id; row.dataset.name = student.nom || ""; row.dataset.level = student.niveau_etude || "";
        const identityCell = document.createElement("td"); const identity = document.createElement("div"); identity.className = "student-identity";
        const avatar = document.createElement("span"); avatar.className = "student-avatar"; avatar.textContent = initials(student.nom);
        const name = document.createElement("strong"); name.textContent = student.nom || "Élève"; identity.append(avatar,name); identityCell.append(identity);
        const level = document.createElement("td"); level.textContent = student.niveau_etude || "—";
        const progressCell = document.createElement("td"); const progress = document.createElement("div"); progress.className = "student-progress";
        const track = document.createElement("div"); track.className = "student-progress-track"; const fill = document.createElement("span");
        const label = document.createElement("strong");
        if (student.moyenne == null) { fill.style.width = "0%"; label.textContent = "Non évalué"; }
        else { const value = Math.max(0,Math.min(100,Number(student.moyenne)||0)); fill.style.width = value+"%"; label.textContent = Math.round(value)+"%"; }
        track.append(fill); progress.append(track,label); progressCell.append(progress);
        const statusCell = document.createElement("td"); const status = document.createElement("span"); status.className = "student-status";
        if (student.moyenne == null) { status.classList.add("status-progress"); status.textContent = "À évaluer"; }
        else if (student.tendance === "en baisse" || Number(student.moyenne)<50) { status.classList.add("status-warning"); status.textContent = "À accompagner"; }
        else if (Number(student.moyenne)>=75) { status.classList.add("status-good"); status.textContent = "Bon suivi"; }
        else { status.classList.add("status-progress"); status.textContent = "En progression"; }
        statusCell.append(status);
        const actionCell=document.createElement("td"); const button=document.createElement("button"); button.type="button"; button.className="student-view-btn"; button.textContent="Voir le profil";
        button.addEventListener("click",()=>openProfile(student)); actionCell.append(button);
        row.append(identityCell,level,progressCell,statusCell,actionCell); return row;
    }
    function filterRows() {
        const term=(search?.value||"").trim().toLocaleLowerCase("fr"), selected=grade?.value||"all";
        body.querySelectorAll("tr[data-student-id]").forEach(row=>{row.hidden=!(row.dataset.name.toLocaleLowerCase("fr").includes(term)&&(selected==="all"||row.dataset.level===selected));});
    }
    function updateStats() {
        const total=students.length, assessed=students.filter(s=>s.moyenne!=null), avg=assessed.length?Math.round(assessed.reduce((sum,s)=>sum+Number(s.moyenne),0)/assessed.length):null;
        set("totalStudents",total); set("studentsToSupport",students.filter(s=>s.moyenne==null||s.tendance==="en baisse"||Number(s.moyenne)<50).length);
        set("averageProgress",avg==null?"—":avg+"%"); set("availablePlaces",Math.max(0,50-total));
    }
    function openProfile(student) {
        const overlay=document.createElement("div"); overlay.className="student-profile-overlay";
        overlay.innerHTML='<section class="student-profile-dialog" role="dialog" aria-modal="true"><button class="student-profile-close" type="button" aria-label="Fermer">×</button><p class="student-profile-kicker">FICHE ÉLÈVE</p><h2></h2><div class="student-profile-details"><div><span>Niveau</span><strong data-f="niveau"></strong></div><div><span>Progression</span><strong data-f="progression"></strong></div><div><span>Évaluations</span><strong data-f="evaluations"></strong></div><div><span>Suivi</span><strong data-f="suivi"></strong></div></div><h3 class="student-quiz-heading">Derniers résultats des quiz</h3><div class="student-quiz-results" data-f="quiz-results"></div><button class="student-profile-done" type="button">Fermer</button></section>';
        overlay.querySelector("h2").textContent=student.nom; overlay.querySelector('[data-f="niveau"]').textContent=student.niveau_etude||"—";
        overlay.querySelector('[data-f="progression"]').textContent=student.moyenne==null?"Non évalué":Math.round(student.moyenne)+"%";
        overlay.querySelector('[data-f="evaluations"]').textContent=String(student.nb_evaluations||0);
        overlay.querySelector('[data-f="suivi"]').textContent=student.tendance||"À évaluer";
        const quizBox=overlay.querySelector('[data-f="quiz-results"]');
        const attempts=quizResults.filter(item=>String(item.eleve_id)===String(student.id)).slice(0,10);
        if(!attempts.length){const empty=document.createElement("p");empty.textContent="Aucun quiz terminé pour le moment.";quizBox.append(empty);}
        attempts.forEach(attempt=>{
            const item=document.createElement("div");item.className="student-quiz-result";
            const label=document.createElement("span");label.textContent=(attempt.quiz_titre||"Quiz")+" · "+(attempt.matiere||"Matière");
            const score=document.createElement("strong");score.textContent=attempt.score+"/"+attempt.total+" ("+attempt.pourcentage+"%)";
            item.append(label,score);quizBox.append(item);
        });
        const close=()=>overlay.remove(); overlay.querySelector(".student-profile-close").addEventListener("click",close); overlay.querySelector(".student-profile-done").addEventListener("click",close); overlay.addEventListener("click",e=>{if(e.target===overlay)close();}); document.addEventListener("keydown",function esc(e){if(e.key==="Escape"){close();document.removeEventListener("keydown",esc);}}); document.body.append(overlay);
    }
    async function load() {
        try {
            const response=await fetch("/api/enseignant/dashboard",{credentials:"same-origin",headers:{Accept:"application/json"}}); const data=await response.json().catch(()=>({}));
            if(response.status===401){location.assign("/connexion.html?next=%2Fmeseleves.html");return;}
            if(!response.ok)throw new Error(data.erreur||"Impossible de charger les élèves.");
            students=Array.isArray(data.eleves)?data.eleves:[];
            try {
                const resultsResponse=await fetch("/api/enseignant/quiz/resultats",{credentials:"same-origin",headers:{Accept:"application/json"}});
                const resultsData=await resultsResponse.json().catch(()=>({}));
                if(resultsResponse.ok) quizResults=Array.isArray(resultsData.resultats)?resultsData.resultats:[];
            } catch(_error) { quizResults=[]; }
            body.replaceChildren();
            if(students.length)students.forEach(s=>body.append(rowFor(s))); else {const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.className="students-empty";td.textContent="Aucun élève n'est encore rattaché à ton compte. Communique ton code de classe aux élèves.";tr.append(td);body.append(tr);}
            updateStats(); filterRows(); set("studentsDataNote",students.length?"Ces profils proviennent des comptes réellement rattachés à ton compte.":"Aucun profil fictif n'est affiché. Les élèves apparaîtront après leur rattachement.");
        } catch(error){body.replaceChildren();const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.textContent=error.message;tr.append(td);body.append(tr);}
    }
    if(search)search.addEventListener("input",filterRows); if(grade)grade.addEventListener("change",filterRows);
    const toggle=$("menuToggle"),side=$("sidebar");
    if(toggle&&side){
        const setSidebar=open=>{side.classList.toggle("show",open);document.body.classList.toggle("sidebar-open",open);toggle.setAttribute("aria-expanded",String(open));};
        toggle.addEventListener("click",()=>setSidebar(!side.classList.contains("show")));
        side.querySelectorAll("a[href]").forEach(link=>link.addEventListener("click",()=>setSidebar(false)));
        document.addEventListener("click",event=>{if(window.innerWidth<=768&&side.classList.contains("show")&&!side.contains(event.target)&&!toggle.contains(event.target))setSidebar(false);});
    }
    load().then(()=>{
        const requestedId=params.get("eleve");
        if(params.get("ouvrirProfil")==="1"&&requestedId){
            const student=students.find(item=>String(item.id)===String(requestedId));
            if(student)openProfile(student);
        }
    });
});
