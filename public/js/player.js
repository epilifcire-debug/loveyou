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
    document.title = m.nomes + ' · loveyou';
    const iniciar = () => Animacao.iniciar(document.getElementById('c'), { nomes: m.nomes, frases: m.frases, fotos: Array.from({ length: m.total_fotos }, (_, i) => `${base}/foto/${i + 1}`) });
    if (!m.tem_musica) return iniciar();
    const r2 = await fetch(base + '/musica');
    if (!r2.ok) return iniciar();
    const som = Object.assign(new Audio(URL.createObjectURL(await r2.blob())), { loop: true });
    const botao = document.getElementById('som');
    // O som começa ligado (🔊). Se o navegador bloquear som sem toque, ele continua ligado e a música
    // começa no primeiro toque em qualquer lugar da tela. Só o botão desliga.
    let mudo = false;
    const GESTOS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
    const tocar = () => { if (!mudo) som.play().catch(() => {}); };
    const liberar = (e) => { if (e.target !== botao) tocar(); }; // o botão trata o próprio clique
    const mostrar = () => {
      botao.textContent = mudo ? '🔇' : '🔊';
      botao.setAttribute('aria-label', mudo ? 'Ligar o som' : 'Desligar o som');
    };
    som.addEventListener('playing', () => { GESTOS.forEach((g) => removeEventListener(g, liberar)); botao.classList.remove('dica'); });
    botao.addEventListener('click', () => {
      if (!mudo && som.paused) return tocar(); // bloqueado pelo navegador: o toque no botão liga a música
      mudo = !mudo;
      mudo ? som.pause() : tocar();
      mostrar();
    });
    mostrar();
    botao.hidden = false;
    iniciar();
    som.play().catch(() => {
      if (!som.paused) return;
      botao.classList.add('dica');
      GESTOS.forEach((g) => addEventListener(g, liberar));
    });
  } catch {
    const msg = document.getElementById('msg');
    msg.textContent = 'Não foi possível carregar a montagem. Verifique a conexão e tente de novo.';
    msg.hidden = false;
  }
})();
