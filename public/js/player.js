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
    const liberar = (e) => { if (e.target !== botao) som.play().catch(() => {}); }; // o botão trata o próprio clique
    const parar = () => { removeEventListener('pointerdown', liberar); removeEventListener('keydown', liberar); };
    const mostrar = () => { botao.textContent = som.paused ? '🔇 Ligar o som' : '🔊'; botao.classList.remove('dica'); };
    som.addEventListener('playing', () => { parar(); mostrar(); });
    som.addEventListener('pause', mostrar);
    botao.addEventListener('click', () => (som.paused ? som.play().catch(() => {}) : som.pause()));
    botao.textContent = '🔊';
    botao.hidden = false;
    iniciar();
    // Tenta tocar já; se o navegador bloquear som sem toque, a música começa no primeiro toque em qualquer lugar.
    som.play().catch(() => {
      if (!som.paused) return;
      botao.textContent = '🔇 Toque para ouvir';
      botao.classList.add('dica');
      addEventListener('pointerdown', liberar); addEventListener('keydown', liberar);
    });
  } catch {
    const msg = document.getElementById('msg');
    msg.textContent = 'Não foi possível carregar a montagem. Verifique a conexão e tente de novo.';
    msg.hidden = false;
  }
})();
