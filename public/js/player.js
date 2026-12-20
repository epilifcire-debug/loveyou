'use strict';
document.querySelector('.versao').textContent = window.APP_VERSAO || '';
(async () => {
  const [, tipo, chave] = location.pathname.split('/');
  const base = tipo === 'p' ? '/api/p/' + encodeURIComponent(chave) : '/api/montagens/' + encodeURIComponent(chave);
  document.getElementById('voltar').hidden = tipo !== 'ver';
  try {
    const r = await fetch(base);
    if (r.status === 401) return location.replace('/#/login');
    if (r.status === 404) return location.replace('/404.html');
    if (!r.ok) throw 0;
    const m = await r.json();
    document.title = m.nomes + ' · Montagens';
    Animacao.iniciar(document.getElementById('c'), { nomes: m.nomes, frases: m.frases, foto: base + '/foto' });
  } catch {
    const msg = document.getElementById('msg');
    msg.textContent = 'Não foi possível carregar a montagem. Verifique a conexão e tente de novo.';
    msg.hidden = false;
  }
})();
