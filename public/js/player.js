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
    // O navegador só deixa tocar som depois de um toque: a música e a animação começam juntas no toque.
    const r2 = await fetch(base + '/musica');
    if (!r2.ok) return iniciar();
    const som = Object.assign(new Audio(URL.createObjectURL(await r2.blob())), { loop: true });
    const botao = document.getElementById('comecar');
    botao.hidden = false;
    botao.focus();
    botao.addEventListener('click', () => { botao.hidden = true; som.play().catch(() => {}); iniciar(); }, { once: true });
  } catch {
    const msg = document.getElementById('msg');
    msg.textContent = 'Não foi possível carregar a montagem. Verifique a conexão e tente de novo.';
    msg.hidden = false;
  }
})();
