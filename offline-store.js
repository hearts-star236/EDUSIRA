/* Stockage local EDUSIRA : cours, PDF, quiz et tentatives en attente.
   Les données sont isolées par identifiant de compte et supprimées à la déconnexion. */
(() => {
  "use strict";
  const DB_NAME = "edusira-offline";
  const DB_VERSION = 1;
  let dbPromise;
  let accountId = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
        if (!db.objectStoreNames.contains("courses")) db.createObjectStore("courses", { keyPath: ["accountId", "id"] });
        if (!db.objectStoreNames.contains("pdfs")) db.createObjectStore("pdfs", { keyPath: ["accountId", "courseId"] });
        if (!db.objectStoreNames.contains("quizzes")) db.createObjectStore("quizzes", { keyPath: ["accountId", "id"] });
        if (!db.objectStoreNames.contains("quizLists")) db.createObjectStore("quizLists", { keyPath: "accountId" });
        if (!db.objectStoreNames.contains("history")) db.createObjectStore("history", { keyPath: "accountId" });
        if (!db.objectStoreNames.contains("pendingAttempts")) db.createObjectStore("pendingAttempts", { keyPath: "clientId" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Stockage local indisponible."));
    });
    return dbPromise;
  }

  async function run(store, mode, action) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const objectStore = tx.objectStore(store);
      let result;
      try { result = action(objectStore); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error("Erreur de stockage local."));
      tx.onabort = () => reject(tx.error || new Error("Enregistrement local annulé."));
    });
  }

  async function ensureAccount() {
    if (accountId !== null) return accountId;
    try {
      const db = await openDB();
      const saved = await new Promise((resolve, reject) => {
        const req = db.transaction("meta").objectStore("meta").get("accountId");
        req.onsuccess = () => resolve(req.result?.value ?? null);
        req.onerror = () => reject(req.error);
      });
      if (saved !== null) accountId = String(saved);
    } catch (_) {}
    if (navigator.onLine) {
      try {
        const response = await fetch("/api/session", { credentials: "same-origin", headers: { Accept: "application/json" } });
        if (response.ok) {
          const data = await response.json();
          if (data.id !== undefined && data.id !== null) {
            const newAccountId = String(data.id);
            if (accountId !== null && accountId !== newAccountId) await clearAll();
            accountId = newAccountId;
            await run("meta", "readwrite", s => s.put({ key: "accountId", value: accountId }));
          }
        }
      } catch (_) {}
    }
    return accountId;
  }

  async function requireAccount() {
    const id = await ensureAccount();
    if (id === null) throw new Error("Connecte-toi une première fois à EDUSIRA pour préparer tes contenus hors connexion.");
    return id;
  }

  async function saveCourses(courses) {
    const id = await requireAccount();
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("courses", "readwrite");
      const store = tx.objectStore("courses");
      (courses || []).forEach(course => store.put({ ...course, accountId: id, savedAt: Date.now() }));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  }

  async function getCourses() {
    const id = await requireAccount();
    const all = await run("courses", "readonly", s => s.getAll());
    return (all || []).filter(item => item.accountId === id).sort((a,b) => String(b.cree_le||"").localeCompare(String(a.cree_le||"")));
  }

  async function saveCourse(course) {
    const id = await requireAccount();
    return run("courses", "readwrite", s => s.put({ ...course, accountId: id, savedAt: Date.now() }));
  }

  async function downloadCourse(course) {
    await saveCourse(course);
    if (!course.document_url) return { pdf: false };
    const response = await fetch(course.document_url, { credentials: "same-origin" });
    if (!response.ok) throw new Error("Le PDF n'a pas pu être téléchargé. Vérifie ta connexion et tes droits d'accès.");
    const blob = await response.blob();
    if (blob.type && blob.type !== "application/pdf" && !blob.type.includes("octet-stream")) {
      throw new Error("Le document reçu n'est pas un PDF valide.");
    }
    const id = await requireAccount();
    await run("pdfs", "readwrite", s => s.put({ accountId: id, courseId: course.id, blob, name: course.pdf_nom || "cours.pdf", savedAt: Date.now() }));
    return { pdf: true };
  }

  async function getPdf(courseId) {
    const id = await requireAccount();
    return run("pdfs", "readonly", s => s.get([id, Number(courseId)]));
  }

  async function saveQuizList(list) {
    const id = await requireAccount();
    return run("quizLists", "readwrite", s => s.put({ accountId: id, list: list || [], savedAt: Date.now() }));
  }

  async function getQuizList() {
    const id = await requireAccount();
    const item = await run("quizLists", "readonly", s => s.get(id));
    return item?.list || [];
  }

  async function saveQuiz(quiz) {
    const id = await requireAccount();
    return run("quizzes", "readwrite", s => s.put({ ...quiz, accountId: id, savedAt: Date.now() }));
  }

  async function getQuiz(quizId) {
    const id = await requireAccount();
    return run("quizzes", "readonly", s => s.get([id, Number(quizId)]));
  }

  async function saveHistory(rows) {
    const id = await requireAccount();
    return run("history", "readwrite", s => s.put({ accountId: id, rows: rows || [], savedAt: Date.now() }));
  }

  async function getHistory() {
    const id = await requireAccount();
    const item = await run("history", "readonly", s => s.get(id));
    return item?.rows || [];
  }

  async function queueAttempt(quizId, answers, existingClientId = null) {
    const id = await requireAccount();
    const clientId = existingClientId || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(16).slice(2));
    await run("pendingAttempts", "readwrite", s => s.put({ clientId, accountId: id, quizId: Number(quizId), answers, createdAt: Date.now() }));
    return clientId;
  }

  async function pendingAttempts() {
    const id = await requireAccount();
    const all = await run("pendingAttempts", "readonly", s => s.getAll());
    return (all || []).filter(item => item.accountId === id).sort((a,b) => a.createdAt - b.createdAt);
  }

  async function removePendingAttempt(clientId) {
    return run("pendingAttempts", "readwrite", s => s.delete(clientId));
  }

  async function syncPendingAttempts() {
    if (!navigator.onLine) return { sent: 0, remaining: (await pendingAttempts()).length };
    const pending = await pendingAttempts();
    let sent = 0;
    for (const attempt of pending) {
      try {
        const response = await fetch("/api/eleve/quiz/" + encodeURIComponent(attempt.quizId) + "/tentatives", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ reponses: attempt.answers, client_id: attempt.clientId })
        });
        if (response.ok) { await removePendingAttempt(attempt.clientId); sent++; }
        else if (response.status === 401) break;
        else break;
      } catch (_) { break; }
    }
    return { sent, remaining: (await pendingAttempts()).length };
  }

  async function clearAll() {
    accountId = null;
    if (dbPromise) { try { (await dbPromise).close(); } catch (_) {} dbPromise = null; }
    await new Promise(resolve => {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
  }

  window.EDUSIRAOffline = {
    ensureAccount, saveCourses, getCourses, saveCourse, downloadCourse, getPdf,
    saveQuizList, getQuizList, saveQuiz, getQuiz, saveHistory, getHistory,
    queueAttempt, pendingAttempts, syncPendingAttempts, clearAll
  };

  window.addEventListener("online", () => {
    syncPendingAttempts().then(result => {
      if (result.sent) window.dispatchEvent(new CustomEvent("edusira:offline-sync", { detail: result }));
    }).catch(() => {});
  });
  ensureAccount().then(() => { if (navigator.onLine) return syncPendingAttempts(); }).catch(() => {});
})();