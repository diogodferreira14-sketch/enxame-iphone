'use strict';

(function () {
  const openButton = document.getElementById('pwaInstallOpen');
  const closeButton = document.getElementById('installClose');
  const dialog = document.getElementById('installDialog');
  const status = document.getElementById('installStatus');
  const offlineStatus = document.getElementById('offlineStatus');
  let previousFocus = null;

  const userAgent = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(userAgent) &&
    !/(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA)/.test(userAgent);

  function isStandalone() {
    return window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }

  function showInstructions() {
    previousFocus = document.activeElement;
    status.textContent = isStandalone()
      ? 'O Enxame já está aberto como app independente.'
      : isIOS && isSafari
        ? 'No iPhone, o Safari não permite que um site abra automaticamente o menu de instalação. Segue os passos abaixo.'
        : 'Para instalar no iPhone, abre esta página no Safari através de um endereço HTTPS e segue os passos abaixo.';
    dialog.hidden = false;
    closeButton.focus();
  }

  function closeInstructions() {
    dialog.hidden = true;
    if (previousFocus) previousFocus.focus();
  }

  openButton.addEventListener('click', showInstructions);
  closeButton.addEventListener('click', closeInstructions);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) closeInstructions();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !dialog.hidden) closeInstructions();
  });

  openButton.hidden = !isIOS;
  if (isIOS && isStandalone()) openButton.textContent = 'Enxame instalado';

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./service-worker.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        offlineStatus.textContent = 'Os ficheiros do jogo estão guardados neste dispositivo para utilização offline.';
      })
      .catch(error => {
        offlineStatus.textContent = 'Não foi possível preparar o modo offline neste endereço. Usa alojamento HTTPS.';
        console.error('Falha ao registar o service worker do Enxame.', error);
      });
  } else {
    offlineStatus.textContent = 'O modo offline e a instalação no iPhone requerem um endereço HTTPS.';
  }
})();
