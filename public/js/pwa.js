'use strict';
// Registra o service worker e leva para a página de atualização quando houver versão nova.
if ('serviceWorker' in navigator && location.pathname !== '/atualizar.html') {
  addEventListener('load', async () => {
    const reg = await navigator.serviceWorker.register('/sw.js').catch(() => null);
    if (!reg) return;
    const avisar = () => {
      if (reg.waiting && navigator.serviceWorker.controller)
        location.href = '/atualizar.html?volta=' + encodeURIComponent(location.pathname + location.search + location.hash);
    };
    avisar();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', avisar));
  });
}
