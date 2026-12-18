(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const selectionEl = byId("subject-selection");
  const quizBoxEl = byId("quiz-box");
  const resultBoxEl = byId("result-box");
  const statusEl = byId("quiz-status");
  let quizList = [];
  let currentQuiz = null;
  let currentIndex = 0;
  let answers = {};
  let selectedAnswer = null;
  let sending = false;

  function status(message, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.toggle("is-error", isError);
  }
  async function api(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(options.body ? {"Content-Type":"application/json"} : {}) },
      ...options
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.location.assign("/connexion.html?next=%2Fquiz-eleve.html");
      throw new Error("Ta session a expiré. Reconnecte-toi.");
    }
    if (!response.ok) throw new Error(data.erreur || "Une erreur est survenue.");
    return data;
  }
  function makeQuizCard(quiz) {
    const card = document.createElement("article");
    card.className = "card";
    const title = document.createElement("h3"); title.textContent = quiz.titre;
    const subject = document.createElement("p"); subject.textContent = quiz.matiere || "Matière";
    const meta = document.createElement("p"); meta.className = "meta"; meta.textContent = (quiz.nb_questions || 0) + " question(s)";
    const button = document.createElement("button"); button.type = "button"; button.className = "btn"; button.textContent = "Commencer →";
    button.addEventListener("click", () => startQuiz(quiz.id));
    card.append(title, subject, meta, button);
    return card;
  }
  async function loadQuizzes() {
    try {
      const data = await api("/api/eleve/quiz");
      quizList = Array.isArray(data.quiz) ? data.quiz : [];
      selectionEl.replaceChildren();
      quizList.forEach(quiz => selectionEl.append(makeQuizCard(quiz)));
      if (!quizList.length) {
        const empty = document.createElement("p");
        empty.textContent = "Aucun quiz n'est disponible pour le moment. Demande à ton professeur de publier un quiz.";
        selectionEl.append(empty);
      }
      status(quizList.length ? "Choisis une matière pour commencer." : "Tes quiz apparaîtront ici dès qu'ils seront disponibles.");
    } catch (error) { status(error.message, true); }
  }
  async function startQuiz(id) {
    try {
      const data = await api("/api/eleve/quiz/" + encodeURIComponent(id));
      currentQuiz = data.quiz;
      if (!currentQuiz || !Array.isArray(currentQuiz.questions) || !currentQuiz.questions.length) throw new Error("Ce quiz ne contient pas encore de questions.");
      currentIndex = 0; answers = {}; selectedAnswer = null; sending = false;
      selectionEl.classList.add("hidden"); resultBoxEl.classList.add("hidden"); quizBoxEl.classList.remove("hidden");
      status("");
      byId("quiz-title").textContent = currentQuiz.titre;
      showQuestion();
      quizBoxEl.scrollIntoView({behavior:"smooth",block:"start"});
    } catch (error) { status(error.message, true); }
  }
  function showQuestion() {
    const q = currentQuiz.questions[currentIndex];
    byId("question-counter").textContent = "Question " + (currentIndex + 1) + " / " + currentQuiz.questions.length;
    byId("progress-fill").style.width = (currentIndex / currentQuiz.questions.length * 100) + "%";
    byId("question-text").textContent = q.enonce;
    const container = byId("options-container");
    container.replaceChildren();
    selectedAnswer = null;
    const next = byId("next-btn");
    next.disabled = true;
    next.textContent = currentIndex === currentQuiz.questions.length - 1 ? "Terminer le quiz" : "Valider ma réponse";
    q.options.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "option-btn"; button.textContent = option;
      button.addEventListener("click", () => {
        selectedAnswer = index;
        container.querySelectorAll("button").forEach(item => item.classList.remove("selected"));
        button.classList.add("selected");
        next.disabled = false;
      });
      container.append(button);
    });
  }
  async function nextQuestion() {
    if (selectedAnswer === null || sending) return;
    const q = currentQuiz.questions[currentIndex];
    answers[String(q.id)] = selectedAnswer;
    if (currentIndex < currentQuiz.questions.length - 1) {
      currentIndex++; showQuestion(); return;
    }
    await submitQuiz();
  }
  async function submitQuiz() {
    sending = true;
    const next = byId("next-btn");
    next.disabled = true; next.textContent = "Enregistrement...";
    try {
      const data = await api("/api/eleve/quiz/" + encodeURIComponent(currentQuiz.id) + "/tentatives", {
        method:"POST", body:JSON.stringify({reponses:answers})
      });
      const result = data.resultat;
      quizBoxEl.classList.add("hidden");
      resultBoxEl.classList.remove("hidden");
      byId("progress-fill").style.width = "100%";
      byId("final-score").textContent = "Score : " + result.score + " / " + result.total + " (" + result.pourcentage + "%)";
      byId("save-status").textContent = "Ton résultat a été enregistré dans ton compte EDUSIRA.";
      status("Bravo ! Tu peux consulter ton historique ci-dessous.");
      await loadHistory();
      resultBoxEl.scrollIntoView({behavior:"smooth",block:"center"});
    } catch (error) {
      status(error.message, true);
      next.disabled = false; next.textContent = "Réessayer l'enregistrement";
    } finally { sending = false; }
  }
  async function loadHistory() {
    const list = byId("result-history");
    try {
      const data = await api("/api/eleve/quiz/resultats");
      const rows = Array.isArray(data.resultats) ? data.resultats : [];
      list.replaceChildren();
      if (!rows.length) { const p=document.createElement("p"); p.textContent="Tu n'as pas encore terminé de quiz."; list.append(p); return; }
      rows.forEach(row => {
        const item=document.createElement("div"); item.className="history-item";
        const left=document.createElement("div");
        const title=document.createElement("strong"); title.textContent=row.quiz_titre;
        const detail=document.createElement("p"); detail.textContent=(row.matiere || "Matière")+" · "+(row.date || "");
        const score=document.createElement("span"); score.className="history-score"; score.textContent=row.score+"/"+row.total+" · "+row.pourcentage+"%";
        left.append(title,detail); item.append(left,score); list.append(item);
      });
    } catch(error) { list.textContent=error.message; }
  }
  byId("next-btn").addEventListener("click", nextQuestion);
  byId("quit-btn").addEventListener("click", () => {
    currentQuiz=null; quizBoxEl.classList.add("hidden"); selectionEl.classList.remove("hidden"); status("Tu as quitté le quiz sans enregistrer de résultat.");
  });
  byId("restart-btn").addEventListener("click", () => {
    resultBoxEl.classList.add("hidden"); selectionEl.classList.remove("hidden"); status("Choisis un autre quiz.");
    selectionEl.scrollIntoView({behavior:"smooth",block:"start"});
  });
  loadQuizzes();
  loadHistory();
})();
