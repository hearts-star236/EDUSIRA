document.addEventListener("DOMContentLoaded", () => {
 const $ = id => document.getElementById(id);
 const selection=$("subject-selection"), quizBox=$("quiz-box"), resultBox=$("result-box");
 const grid=$("quiz-grid"), listStatus=$("quiz-list-status"), historyList=$("quiz-history-list");
 let currentQuiz=null, currentIndex=0, selectedAnswers={}, currentResult=null, answerSelected=false;

 async function api(url, options={}) {
   const response=await fetch(url,{credentials:"same-origin",headers:{"Accept":"application/json",...(options.headers||{})},...options});
   const data=await response.json().catch(()=>({}));
   if(response.status===401){window.location.assign("/connexion.html?next=%2Fmes-quiz-eleve.html");throw new Error("Ta session a expiré. Reconnecte-toi.");}
   if(!response.ok) throw new Error(data.erreur||"Une erreur est survenue.");
   return data;
 }
 function initials(name){return String(name||"Élève").trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0).toLocaleUpperCase("fr")).join("")||"É";}
 async function loadProfile(){
   const data=await api("/api/session");
   $("quizSidebarName").textContent=data.nom||"Élève";
   $("quizSidebarGrade").textContent="Élève · "+(data.niveau_etude||"Niveau non précisé");
   $("quizTopbarName").textContent=data.nom||"Élève";
   $("quizTopbarInitial").textContent=initials(data.nom);
 }
 function createQuizCard(quiz){
   const card=document.createElement("article");card.className="quiz-card";
   const subject=String(quiz.matiere||"").toLocaleLowerCase("fr");
   const icon=document.createElement("div");icon.className="quiz-card-icon "+(subject.includes("math")?"maths-icon":subject.includes("fran")?"francais-icon":"histoire-icon");
   const glyph=document.createElement("i");glyph.className=subject.includes("math")?"fas fa-calculator":subject.includes("fran")?"fas fa-book":"fas fa-globe-africa";icon.append(glyph);
   const content=document.createElement("div");content.className="quiz-card-content";
   const label=document.createElement("span");label.className="subject-label";label.textContent=quiz.matiere||"ENTRAÎNEMENT";
   const title=document.createElement("h3");title.textContent=quiz.titre;
   const description=document.createElement("p");description.textContent=quiz.description||"Un quiz pour réviser et progresser.";
   const meta=document.createElement("p");meta.textContent=quiz.nb_questions+" question(s) · "+(quiz.nb_tentatives||0)+" tentative(s)"+(quiz.dernier_score!==null&&quiz.dernier_score!==undefined?" · Dernier score : "+Math.round(quiz.dernier_score)+" %":"");
   content.append(label,title,description,meta);
   const button=document.createElement("button");button.className="start-btn";button.type="button";button.textContent="Commencer →";button.addEventListener("click",()=>startQuiz(quiz.id));
   card.append(icon,content,button);return card;
 }
 async function loadQuizzes(){
   grid.replaceChildren();listStatus.textContent="Chargement des quiz...";
   try{
     const data=await api("/api/eleve/quiz"), quizzes=Array.isArray(data.quiz)?data.quiz:[];
     if(!quizzes.length){listStatus.textContent="Aucun quiz n'est disponible pour ta classe pour le moment.";return;}
     listStatus.textContent=quizzes.length+" quiz disponible(s).";
     quizzes.forEach(quiz=>grid.append(createQuizCard(quiz)));
   }catch(error){listStatus.textContent=error.message;}
 }
 async function loadHistory(){
   try{
     const data=await api("/api/eleve/quiz/resultats"), rows=Array.isArray(data.resultats)?data.resultats:[];
     historyList.replaceChildren();
     if(!rows.length){historyList.textContent="Tu n'as pas encore terminé de quiz.";return;}
     rows.forEach(item=>{
       const row=document.createElement("div");row.className="quiz-history-item";
       const details=document.createElement("div"),title=document.createElement("strong"),meta=document.createElement("small");
       title.textContent=item.titre;
       const date=item.cree_le?new Date(item.cree_le.replace(" ","T")+"Z"):null;
       meta.textContent=item.matiere+" · "+(date&&!Number.isNaN(date.valueOf())?date.toLocaleString("fr-FR"):"");
       details.append(title,meta);
       const score=document.createElement("strong");score.textContent=item.score+"/"+item.total+" · "+Math.round(item.pourcentage)+" %";
       row.append(details,score);historyList.append(row);
     });
   }catch(error){historyList.textContent=error.message;}
 }
 async function startQuiz(id){
   try{
     const data=await api("/api/eleve/quiz/"+id);currentQuiz=data.quiz;currentIndex=0;selectedAnswers={};currentResult=null;answerSelected=false;
     selection.classList.add("hidden");resultBox.classList.add("hidden");quizBox.classList.remove("hidden");$("quiz-title").textContent=currentQuiz.titre;showQuestion();window.scrollTo(0,0);
   }catch(error){listStatus.textContent=error.message;}
 }
 function showQuestion(){
   const question=currentQuiz.questions[currentIndex],total=currentQuiz.questions.length;answerSelected=false;
   $("question-counter").textContent="Question "+(currentIndex+1)+" / "+total;
   const percent=Math.round(currentIndex/total*100);$("progress-fill").style.width=percent+"%";$("progress-percentage").textContent=percent+" %";
   $("question-text").textContent=question.q;$("options-container").replaceChildren();$("quiz-feedback").className="quiz-feedback hidden";$("quiz-feedback").textContent="";$("next-question-btn").classList.add("hidden");
   question.options.forEach((option,index)=>{
     const button=document.createElement("button");button.type="button";button.className="option-btn";button.textContent=String.fromCharCode(65+index)+". "+option;
     button.addEventListener("click",()=>selectAnswer(button,index));$("options-container").append(button);
   });
 }
 function selectAnswer(button,selected){
   if(answerSelected)return;answerSelected=true;
   const question=currentQuiz.questions[currentIndex];selectedAnswers[String(question.id)]=selected;
   $("options-container").querySelectorAll("button").forEach(item=>{item.disabled=true;});
   button.classList.add("selected");$("quiz-feedback").textContent="Réponse enregistrée. Tu découvriras la correction à la fin du quiz.";
   $("quiz-feedback").className="quiz-feedback neutral-feedback";
   const next=$("next-question-btn");next.classList.remove("hidden");
   next.innerHTML=currentIndex===currentQuiz.questions.length-1?'Voir mes résultats <i class="fas fa-arrow-right"></i>':'Question suivante <i class="fas fa-arrow-right"></i>';
 }
 async function finishQuiz(){
   const next=$("next-question-btn");next.disabled=true;next.textContent="Enregistrement...";
   try{
     const data=await api("/api/eleve/quiz/"+currentQuiz.id+"/resultat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reponses:selectedAnswers})});
     currentResult=data.resultat;showResult();await loadHistory();await loadQuizzes();
   }catch(error){$("quiz-feedback").textContent=error.message;$("quiz-feedback").className="quiz-feedback wrong-feedback";}
   finally{next.disabled=false;next.innerHTML='Voir mes résultats <i class="fas fa-arrow-right"></i>';}
 }
 function showResult(){
   quizBox.classList.add("hidden");resultBox.classList.remove("hidden");
   const result=currentResult,percentage=Math.round(result.pourcentage);
   $("final-score").textContent=result.score+" / "+result.total;$("result-percentage").textContent="Tu as obtenu "+percentage+" % de réussite.";
   $("result-message").textContent=percentage===100?"Excellent travail ! Tu as répondu correctement à toutes les questions.":percentage>=50?"Bon travail ! Continue à t'entraîner pour progresser davantage.":"Ne te décourage pas ! Revois tes cours et essaie encore.";
   const corrections=$("result-corrections");corrections.replaceChildren();
   (result.corrections||[]).forEach((item,index)=>{
     const block=document.createElement("article");block.className="correction-item "+(item.correct?"correct-answer":"wrong-answer");
     const title=document.createElement("strong");title.textContent=(index+1)+". "+item.question;
     const chosen=document.createElement("p");chosen.textContent="Ta réponse : "+item.choix;
     const expected=document.createElement("p");expected.textContent="Bonne réponse : "+item.bonne_reponse;
     const explanation=document.createElement("p");explanation.textContent=item.explication||(item.correct?"Bonne réponse.":"Compare ta réponse à la bonne réponse et révise cette notion.");
     block.append(title,chosen,expected,explanation);corrections.append(block);
   });
   window.scrollTo(0,0);
 }
 function resetQuiz(){currentQuiz=null;currentIndex=0;selectedAnswers={};currentResult=null;answerSelected=false;quizBox.classList.add("hidden");resultBox.classList.add("hidden");selection.classList.remove("hidden");loadQuizzes();window.scrollTo(0,0);}
 $("next-question-btn").addEventListener("click",async()=>{if(!answerSelected)return;if(currentIndex<currentQuiz.questions.length-1){currentIndex++;showQuestion();}else{await finishQuiz();}});
 $("quit-quiz-btn").addEventListener("click",()=>{if(confirm("Veux-tu vraiment quitter ce quiz ? Ta progression actuelle sera perdue."))resetQuiz();});
 $("restart-btn").addEventListener("click",resetQuiz);$("retry-btn").addEventListener("click",()=>{if(currentQuiz)startQuiz(currentQuiz.id);});
 const menuToggle=$("menuToggle"),sidebar=$("sidebar");
 if(menuToggle&&sidebar){
   const setOpen=open=>{sidebar.classList.toggle("show",open);document.body.classList.toggle("sidebar-open",open);menuToggle.setAttribute("aria-expanded",String(open));menuToggle.setAttribute("aria-label",open?"Fermer le menu":"Ouvrir le menu");};
   menuToggle.addEventListener("click",()=>setOpen(!sidebar.classList.contains("show")));
   sidebar.querySelectorAll("a").forEach(link=>link.addEventListener("click",()=>setOpen(false)));
   document.addEventListener("click",event=>{if(window.innerWidth<=768&&sidebar.classList.contains("show")&&!sidebar.contains(event.target)&&!menuToggle.contains(event.target))setOpen(false);});
 }
 (async()=>{try{await loadProfile();}catch(error){listStatus.textContent=error.message;}await Promise.all([loadQuizzes(),loadHistory()]);})();
});