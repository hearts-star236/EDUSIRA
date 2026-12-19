document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById(id), form=$("quiz-form"), questionList=$("question-list"), pageStatus=$("page-status"), quizList=$("quiz-list");
 let questionCount=0;
 async function api(url,options={}){
   const response=await fetch(url,{credentials:"same-origin",headers:{"Accept":"application/json",...(options.headers||{})},...options});
   const data=await response.json().catch(()=>({}));
   if(response.status===401){location.assign("/connexion.html?next=%2Fgestion-quiz.html");throw new Error("Session expirée. Reconnecte-toi.");}
   if(!response.ok)throw new Error(data.erreur||"Une erreur est survenue.");
   return data;
 }
 function status(message,type=""){pageStatus.textContent=message;pageStatus.className="notice "+type;}
 function createQuestion(){
   if(questionCount>=20){status("Un quiz est limité à vingt questions.","error");return;}
   questionCount++;
   const card=document.createElement("section");card.className="question-card";card.dataset.question="1";
   const header=document.createElement("div");header.className="question-card-header";
   const title=document.createElement("strong");title.textContent="Question "+questionCount;
   const remove=document.createElement("button");remove.type="button";remove.className="remove-question";remove.textContent="Supprimer";
   remove.addEventListener("click",()=>{card.remove();renumberQuestions();});
   header.append(title,remove);
   const question=document.createElement("textarea");question.className="question-prompt";question.rows=2;question.maxLength=600;question.placeholder="Écris la question ici";question.required=true;
   card.append(header,question);
   const answers=document.createElement("div");answers.className="answer-grid";
   ["A","B","C","D"].forEach((letter,index)=>{
     const label=document.createElement("label");label.textContent="Réponse "+letter;
     const input=document.createElement("input");input.className="answer-option";input.type="text";input.maxLength=240;input.required=true;input.placeholder="Proposition "+letter;input.dataset.index=String(index);
     label.append(input);answers.append(label);
   });
   card.append(answers);
   const correctLabel=document.createElement("label");correctLabel.textContent="Bonne réponse";
   const correct=document.createElement("select");correct.className="answer-correct";
   ["A","B","C","D"].forEach((letter,index)=>{const option=document.createElement("option");option.value=String(index);option.textContent=letter;correct.append(option);});
   correctLabel.append(correct);card.append(correctLabel);
   const explainLabel=document.createElement("label");explainLabel.className="question-explanation";explainLabel.textContent="Explication (facultative)";
   const explain=document.createElement("textarea");explain.className="answer-explanation";explain.rows=2;explain.maxLength=600;explain.placeholder="Explique brièvement pourquoi la réponse est correcte.";
   explainLabel.append(explain);card.append(explainLabel);
   questionList.append(card);renumberQuestions();
 }
 function renumberQuestions(){questionCount=questionList.querySelectorAll(".question-card").length;questionList.querySelectorAll(".question-card-header strong").forEach((el,index)=>el.textContent="Question "+(index+1));}
 async function loadQuizzes(){
   try{
     const data=await api("/api/enseignant/quiz"),items=Array.isArray(data.quiz)?data.quiz:[];
     quizList.replaceChildren();
     if(!items.length){quizList.textContent="Tu n'as pas encore créé de quiz.";return;}
     items.forEach(item=>{
       const row=document.createElement("article");row.className="quiz-item";
       const details=document.createElement("div"),title=document.createElement("h3"),meta=document.createElement("p");
       title.textContent=item.titre;
       const badge=document.createElement("span");badge.className="status-pill "+(item.statut==="published"?"status-published":"status-draft");badge.textContent=item.statut==="published"?"Publié":"Brouillon";title.append(badge);
       meta.textContent=item.matiere+" · "+item.niveau_scolaire+" · "+item.nb_questions+" question(s) · "+item.nb_tentatives+" tentative(s)";
       details.append(title,meta);
       const actions=document.createElement("div");actions.className="quiz-actions";
       const toggle=document.createElement("button");toggle.className="publish";toggle.type="button";toggle.textContent=item.statut==="published"?"Dépublier":"Publier";
       toggle.addEventListener("click",async()=>{try{await api("/api/enseignant/quiz/"+item.id+"/publication",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({statut:item.statut==="published"?"draft":"published"})});status("Publication du quiz mise à jour.","success");await loadQuizzes();}catch(error){status(error.message,"error");}});
       const del=document.createElement("button");del.className="delete";del.type="button";del.textContent="Supprimer";
       del.addEventListener("click",async()=>{if(!confirm("Supprimer ce quiz ? Les quiz ayant déjà des résultats ne peuvent pas être supprimés."))return;try{await api("/api/enseignant/quiz/"+item.id,{method:"DELETE"});status("Quiz supprimé.","success");await loadQuizzes();}catch(error){status(error.message,"error");}});
       actions.append(toggle,del);row.append(details,actions);quizList.append(row);
     });
   }catch(error){quizList.textContent=error.message;status(error.message,"error");}
 }
 $("add-question").addEventListener("click",createQuestion);
 form.addEventListener("submit",async event=>{
   event.preventDefault();const cards=Array.from(questionList.querySelectorAll(".question-card"));
   if(cards.length<2){status("Ajoute au moins deux questions.","error");return;}
   const questions=cards.map(card=>({
     q:card.querySelector(".question-prompt").value.trim(),
     options:Array.from(card.querySelectorAll(".answer-option")).map(input=>input.value.trim()),
     answer:Number(card.querySelector(".answer-correct").value),
     explication:card.querySelector(".answer-explanation").value.trim()
   }));
   const button=$("save-quiz");button.disabled=true;button.textContent="Enregistrement...";
   try{
     const payload={titre:form.elements.titre.value,matiere:form.elements.matiere.value,niveau:form.elements.niveau.value,description:form.elements.description.value,statut:form.elements.statut.value,questions};
     const data=await api("/api/enseignant/quiz",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
     status("Quiz « "+data.quiz.titre+" » enregistré.","success");form.reset();questionList.replaceChildren();questionCount=0;createQuestion();createQuestion();await loadQuizzes();
   }catch(error){status(error.message,"error");}
   finally{button.disabled=false;button.innerHTML='<i class="fa-solid fa-floppy-disk"></i> Enregistrer le quiz';}
 });
 createQuestion();createQuestion();loadQuizzes();
});