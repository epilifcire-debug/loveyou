'use strict';
document.querySelector('.versao').textContent = window.APP_VERSAO || '';
const $ = (s) => document.querySelector(s);
(async () => {
  const [, tipo, chave] = location.pathname.split('/');
  const publico = tipo === 'p';
  const base = publico ? '/api/p/' + encodeURIComponent(chave) : '/api/montagens/' + encodeURIComponent(chave);
  $('#voltar').hidden = tipo !== 'ver';
  try {
    const r = await fetch(base);
    if (r.status === 401) return location.replace('/#/login');
    if (r.status === 404) return location.replace('/404.html');
    if (!r.ok) throw 0;
    const m = await r.json();
    document.title = m.nomes + ' · loveyou';

    let parar = null, recomecarSom = () => {};
    const acoes = publico ? prepararAcoes(base, m, () => { iniciar(); recomecarSom(); }) : null;
    function iniciar() {
      parar?.();
      acoes?.esconder();
      parar = Animacao.iniciar($('#c'), {
        nomes: m.nomes, frases: m.frases, fotos: Array.from({ length: m.total_fotos }, (_, i) => `${base}/foto/${i + 1}`),
        onCiclo: () => acoes?.mostrar(), // botões só depois do 1º ciclo completo
      });
    }
    if (!m.tem_musica) return iniciar();
    const r2 = await fetch(base + '/musica');
    if (!r2.ok) return iniciar();
    const som = Object.assign(new Audio(URL.createObjectURL(await r2.blob())), { loop: true });
    const botao = $('#som');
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
    recomecarSom = () => { som.currentTime = 0; tocar(); };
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
    const msg = $('#msg');
    msg.textContent = 'Não foi possível carregar a montagem. Verifique a conexão e tente de novo.';
    msg.hidden = false;
  }
})();

// Botões do link público: Compartilhar (menu do celular com o arquivo), Baixar vídeo e Assistir de novo.
function prepararAcoes(base, m, assistirDeNovo) {
  const barra = $('#acoes'), bCompartilhar = $('#compartilhar'), aBaixar = $('#baixar'), status = $('#acoes-status');
  const aviso = $('#aviso'), urlVideo = base + '/video';
  const nomeArquivo = 'loveyou-' + (m.nomes.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'video') + '.mp4';
  const ua = navigator.userAgent;
  // Navegadores de dentro de apps (Instagram, Facebook, WhatsApp no Android...) costumam não deixar baixar arquivos.
  const interno = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\/|Snapchat|TikTok|musical_ly|Bytedance|Twitter|LinkedInApp|WhatsApp|; wv\)/i.test(ua)
    || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua));
  let compartilhavel = false;
  try { compartilhavel = !!navigator.canShare?.({ files: [new File([''], nomeArquivo, { type: 'video/mp4' })] }); } catch {}
  let estado = m.video, arquivo = null, buscando = null, visivel = false, espera = null;

  aBaixar.href = urlVideo + '?baixar=1';
  aBaixar.download = nomeArquivo;
  $('#denovo').addEventListener('click', assistirDeNovo);
  $('#copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#copiar').textContent = 'Link copiado'; } catch { prompt('Copie o link:', location.href); }
  });

  const buscar = () => (buscando ||= fetch(urlVideo)
    .then((r) => { if (!r.ok) throw new Error('video'); return r.blob(); })
    .then((b) => (arquivo = new File([b], nomeArquivo, { type: 'video/mp4' })))
    .catch((e) => { buscando = null; throw e; }));

  const desenhar = () => {
    const pronto = estado === 'pronto';
    bCompartilhar.hidden = !pronto || !compartilhavel;
    aBaixar.hidden = !pronto || interno;
    aviso.hidden = !pronto || !interno;
    status.hidden = pronto;
    status.textContent = estado === 'erro' ? 'Não foi possível preparar o vídeo.' : 'Preparando o vídeo…';
    // Já busca o arquivo, para o menu de compartilhar abrir na hora do toque (o iPhone exige isso).
    if (pronto && compartilhavel && visivel) buscar().catch(() => {});
  };
  // Enquanto o vídeo é feito no servidor, pergunta de novo a cada 8 s.
  const acompanhar = async () => {
    clearTimeout(espera);
    if (estado !== 'gerando') return;
    try { estado = (await (await fetch(base)).json()).video; } catch {}
    desenhar();
    if (estado === 'gerando' && visivel) espera = setTimeout(acompanhar, 8000);
  };

  bCompartilhar.addEventListener('click', async () => {
    try {
      if (!arquivo) { bCompartilhar.textContent = 'Preparando…'; await buscar(); }
      bCompartilhar.textContent = 'Compartilhar';
      await navigator.share({ files: [arquivo], title: m.nomes });
    } catch (e) {
      bCompartilhar.textContent = 'Compartilhar';
      if (e?.name === 'AbortError') return; // a pessoa fechou o menu
      status.hidden = false;
      if (interno) status.textContent = 'Abra este link no Safari ou no Chrome para compartilhar o vídeo.';
      else if (e?.name === 'NotAllowedError' && arquivo) status.textContent = 'Vídeo pronto. Toque de novo em Compartilhar.';
      else status.textContent = 'Não deu para compartilhar. Use Baixar vídeo.';
    }
  });

  return {
    mostrar() { visivel = true; barra.hidden = false; desenhar(); acompanhar(); },
    esconder() { visivel = false; barra.hidden = true; clearTimeout(espera); },
  };
}
