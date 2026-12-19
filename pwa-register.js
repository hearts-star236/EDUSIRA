/* Enregistrement PWA EDUSIRA et indicateur de connexion. */
(function () {
  "use strict";
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function (err) {
        console.warn("[EDUSIRA] Service worker non enregistré :", err);
      });
    });
  }
  var deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    if (document.getElementById("edusira-install-btn")) return;
    var button = document.createElement("button");
    button.id = "edusira-install-btn";
    button.type = "button";
    button.textContent = "Installer l'application";
    button.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;padding:11px 18px;border:0;border-radius:999px;background:#0c2054;color:white;font:600 14px system-ui;box-shadow:0 6px 20px #0004";
    button.addEventListener("click", function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.finally(function () { deferredPrompt = null; button.remove(); });
    });
    document.body.appendChild(button);
  });
  window.addEventListener("appinstalled", function () {
    var button = document.getElementById("edusira-install-btn");
    if (button) button.remove();
    deferredPrompt = null;
  });
  function updateNetworkBanner() {
    var id = "edusira-offline-banner", banner = document.getElementById(id);
    if (navigator.onLine) { if (banner) banner.remove(); return; }
    if (banner) return;
    banner = document.createElement("div");
    banner.id = id;
    banner.textContent = "Mode hors ligne — les comptes et SENKU nécessitent Internet.";
    banner.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:9999;padding:8px 12px;background:#b45309;color:white;text-align:center;font:600 13px system-ui";
    document.body.appendChild(banner);
  }
  window.addEventListener("online", updateNetworkBanner);
  window.addEventListener("offline", updateNetworkBanner);
  window.addEventListener("load", updateNetworkBanner);
})();