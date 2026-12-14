(() => {
  'use strict';
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  const box = document.createElement('details');
  const title = document.createElement('summary');
  const status = document.createElement('p');
  const version = document.createElement('p');
  const showVersion = () => {
    const controller = navigator.serviceWorker.controller;
    if (!controller) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({data}) => {
      version.textContent = 'Version installée · ' + data;
      channel.port1.close();
    };
    controller.postMessage({type:'PDF_PRO_VERSION'}, [channel.port2]);
  };
  const autoLabel = document.createElement('label');
  const automatic = document.createElement('input');
  const checkButton = document.createElement('button');
  const applyButton = document.createElement('button');
  title.textContent = 'Réglages · Mise à jour';
  status.setAttribute('role', 'status');
  automatic.type = 'checkbox';
  automatic.style.width = 'auto';
  const preference = 'pdf-pro:auto-update';
  try { automatic.checked = localStorage.getItem(preference) !== 'off'; }
  catch { automatic.checked = true; }
  autoLabel.append(automatic, ' Vérifier automatiquement les mises à jour');
  checkButton.type = applyButton.type = 'button';
  checkButton.textContent = 'Vérifier maintenant';
  applyButton.textContent = 'Recharger pour mettre à jour';
  applyButton.hidden = true;
  applyButton.style.display = 'none';
  checkButton.disabled = true;
  status.textContent = 'Initialisation des mises à jour…';
  box.style.cssText = 'padding:1rem;margin:1rem auto;max-width:38rem;color:inherit';
  box.append(title, version, status, autoLabel, checkButton, applyButton);
  // Integrate with a dedicated mount if present; never move app or editor controls.
  (document.querySelector('#pdfProSettings') || document.body).append(box);

  let registration, checkPending = false, changeRequested = false, lastCheck = 0;
  let hadController = Boolean(navigator.serviceWorker.controller);
  const showWaiting = () => {
    if (!registration?.waiting || !hadController) return false;
    applyButton.hidden = false;
    applyButton.style.display = '';
    box.open = true;
    status.textContent = 'Nouvelle version disponible. Enregistre ton PDF avant de recharger.';
    return true;
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    hadController = true;
    showVersion();
    if (changeRequested) {
      changeRequested = false;
      window.location.reload();
    }
  });
  const observeInstall = worker => {
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') showWaiting();
      if (worker.state === 'redundant' && !showWaiting())
        status.textContent = 'La nouvelle version n’a pas pu être préparée.';
    });
  };
  const check = async (manual = false) => {
    if (!registration || checkPending || showWaiting()) return;
    if (!manual && (!automatic.checked || Date.now() - lastCheck < 300000)) return;
    checkPending = true;
    lastCheck = Date.now();
    checkButton.disabled = true;
    status.textContent = 'Vérification en cours…';
    try {
      await registration.update();
      if (!showWaiting()) status.textContent = registration.installing
        ? 'Préparation de la mise à jour…' : 'Pas de nouvelle version détectée.';
    } catch {
      status.textContent = 'Vérification indisponible. Réessaie avec une connexion Internet.';
    } finally {
      checkPending = false;
      checkButton.disabled = false;
    }
  };
  checkButton.addEventListener('click', () => check(true));
  automatic.addEventListener('change', () => {
    try { localStorage.setItem(preference, automatic.checked ? 'on' : 'off'); } catch {}
    if (automatic.checked) check(true);
  });
  applyButton.addEventListener('click', () => {
    if (!registration?.waiting || changeRequested) return;
    if ((window.pdfProEditorHasUnsavedWork?.() || window.pdfProDossierHasWork?.()) &&
        !window.confirm('Le rechargement ferme la session en cours. As-tu enregistré tes PDF ?')) return;
    changeRequested = true;
    applyButton.disabled = true;
    registration.waiting.postMessage({type: 'PDF_PRO_APPLY_UPDATE'});
    window.setTimeout(() => {
      if (!changeRequested) return;
      changeRequested = false;
      applyButton.disabled = false;
      status.textContent = 'La mise à jour n’a pas encore répondu. Réessaie.';
    }, 10000);
  });
  navigator.serviceWorker.register('./pdf-pro-sw.js', {updateViaCache: 'none'})
    .then(result => {
      registration = result;
      showVersion();
      checkButton.disabled = false;
      registration.addEventListener('updatefound', () => observeInstall(registration.installing));
      observeInstall(registration.installing);
      if (!showWaiting()) status.textContent = 'Vérification des mises à jour disponible.';
      if (automatic.checked) check();
      window.setInterval(() => check(), 300000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) check();
      });
    }).catch(() => {
      status.textContent = 'Impossible d’activer les mises à jour sur cette page.';
    });
})();
