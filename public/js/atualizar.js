'use strict';
const volta = new URLSearchParams(location.search).get('volta');
const destino = volta && volta.startsWith('/') && !volta.startsWith('//') ? volta : '/';
document.getElementById('atualizar').addEventListener('click', async (e) => {
  e.target.disabled = true;
  document.getElementById('msg').textContent = 'Atualizando…';
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg?.waiting) return location.replace(destino);
  navigator.serviceWorker.addEventListener('controllerchange', () => location.replace(destino));
  reg.waiting.postMessage('SKIP_WAITING');
});
