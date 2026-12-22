'use strict';
const $ = (s) => document.querySelector(s);
const PUBLICAS = ['login', 'cadastro', 'esqueci', 'enviado', 'redefinir'];
const ABA = { inicio: 'inicio', montagem: 'inicio', nova: 'nova', nova2: 'nova', nova3: 'nova' };
let eu = null;
const rascunho = { fotos: [], nomes: '', frases: [], musica: null }; // fotos: data URLs JPEG já reduzidas, até 5; musica: File MP3
let pararPrevia = null;
const somPrevia = new Audio();
somPrevia.loop = true;

async function api(caminho, opcoes = {}) {
  const r = await fetch('/api' + caminho, {
    ...opcoes,
    // Blob (a música) vai cru; o resto, em JSON.
    headers: { 'Content-Type': opcoes.body instanceof Blob ? 'audio/mpeg' : 'application/json', 'X-Requested-With': 'fetch' },
    body: opcoes.body instanceof Blob ? opcoes.body : opcoes.body && JSON.stringify(opcoes.body),
  });
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && !PUBLICAS.includes(telaAtual())) { eu = null; location.hash = '#/login'; }
  if (!r.ok) throw new Error(dados.erro || 'Não foi possível concluir. Verifique a conexão e tente de novo.');
  return dados;
}

const telaAtual = () => location.hash.replace(/^#\/?/, '').split(/[?/]/)[0] || 'inicio';
const param = (n) => new URLSearchParams(location.hash.split('?')[1] || '').get(n);

async function rota() {
  let tela = telaAtual();
  const id = location.hash.split('/')[2];
  if (!document.querySelector(`[data-tela="${tela}"]`)) return location.replace('/404.html');
  if (!PUBLICAS.includes(tela) && !eu) {
    try { eu = await api('/eu'); } catch { return; }
  }
  if (tela === 'login' && eu) return (location.hash = '#/inicio');
  if (tela === 'nova2' && !rascunho.fotos.length) return (location.hash = '#/nova');
  if (tela === 'nova3' && !rascunho.nomes) return (location.hash = '#/nova2');

  pararPrevia?.(); pararPrevia = null; somPrevia.pause();
  document.querySelectorAll('[data-tela]').forEach((s) => (s.hidden = s.dataset.tela !== tela));
  document.querySelectorAll('[data-tela] .msg').forEach((m) => { if (!m.closest(`[data-tela="${tela}"]`)) m.textContent = ''; });
  $('#abas').hidden = PUBLICAS.includes(tela);
  document.querySelectorAll('[data-aba]').forEach((a) => a.classList.toggle('on', a.dataset.aba === ABA[tela]));
  window.scrollTo(0, 0);

  if (tela === 'inicio') carregarLista();
  if (tela === 'nova3') {
    pararPrevia = iniciarPrevia();
    $('#previa-musica').hidden = !rascunho.musica;
  }
  if (tela === 'montagem') carregarMontagem(id);
}

function aviso(el, texto, tipo = 'erro') { el.textContent = texto; el.className = 'msg ' + tipo; }

// Formulários: valida no navegador e envia ao servidor (que valida de novo).
function aoEnviar(nome, acao) {
  const form = $(`[data-form="${nome}"]`);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button'), msg = form.querySelector('.msg');
    const dados = Object.fromEntries(new FormData(form));
    if ('senha2' in dados && dados.senha !== dados.senha2) return aviso(msg, 'As senhas não são iguais.');
    btn.disabled = true; msg.textContent = '';
    try { await acao(dados, msg, form); } catch (err) { aviso(msg, err.message); } finally { btn.disabled = false; }
  });
}

aoEnviar('login', async (d, _m, f) => { await api('/login', { method: 'POST', body: d }); f.reset(); eu = null; location.hash = '#/inicio'; });
aoEnviar('cadastro', async (d, _m, f) => { await api('/cadastro', { method: 'POST', body: d }); f.reset(); eu = null; location.hash = '#/inicio'; });
aoEnviar('esqueci', async (d, _m, f) => { await api('/senha/esqueci', { method: 'POST', body: d }); f.reset(); location.hash = '#/enviado'; });
aoEnviar('redefinir', async (d, msg, f) => {
  await api('/senha/redefinir', { method: 'POST', body: { ...d, token: param('token') } });
  f.reset();
  aviso(msg, 'Senha salva. Entre com a senha nova.', 'ok');
  setTimeout(() => (location.hash = '#/login'), 1500);
});
aoEnviar('nova2', async (d) => {
  rascunho.musica = validarMusica($('#musica').files[0]);
  rascunho.nomes = d.nomes.trim();
  rascunho.frases = d.frases.split('\n').map((s) => s.trim()).filter(Boolean);
  if (rascunho.frases.length > 3) throw new Error('Use no máximo 3 frases.');
  location.hash = '#/nova3';
});

$('#sair').addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  eu = null; location.hash = '#/login';
});

// ----- passo 1: fotos (reduzidas no aparelho para no máximo 1280 px, que basta para as faíscas) -----
async function reduzir(arq) {
  const img = await createImageBitmap(arq);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
function mostrarFotos() {
  $('#miniaturas').replaceChildren(...rascunho.fotos.map((f, i) => el('div', { className: 'miniatura' },
    el('img', { src: f, alt: `Foto ${i + 1}` }), el('span', { textContent: i + 1 }),
    el('button', { type: 'button', textContent: '×', ariaLabel: `Remover foto ${i + 1}`, onclick: () => { rascunho.fotos.splice(i, 1); mostrarFotos(); } }))));
  $('#foto-escolher').hidden = rascunho.fotos.length >= 5;
  $('#foto-texto').textContent = rascunho.fotos.length ? `Adicionar mais fotos (${rascunho.fotos.length} de 5)` : 'Toque para escolher as fotos (até 5)';
  $('#passo1').disabled = !rascunho.fotos.length;
}
$('#foto').addEventListener('change', async (e) => {
  const arqs = [...e.target.files];
  e.target.value = '';
  $('#foto-msg').textContent = '';
  const vagas = 5 - rascunho.fotos.length;
  if (arqs.length > vagas) $('#foto-msg').textContent = `Só cabem mais ${vagas} foto(s); usei as primeiras.`;
  for (const arq of arqs.slice(0, vagas)) {
    try { rascunho.fotos.push(await reduzir(arq)); } catch { $('#foto-msg').textContent = 'Não foi possível abrir uma das fotos. Tente outra (JPG ou PNG).'; }
  }
  mostrarFotos();
});
$('#passo1').addEventListener('click', () => (location.hash = '#/nova2'));

// ----- passo 2/3: música -----
const MUSICA_MAX = 15e6;
function validarMusica(arq) {
  if (!arq) return null;
  if (arq.size > MUSICA_MAX) throw new Error('A música passa de 15 MB. Escolha um MP3 menor.');
  if (!/\.mp3$/i.test(arq.name) && arq.type !== 'audio/mpeg') throw new Error('A música precisa ser um arquivo MP3.');
  return arq;
}
const iniciarPrevia = () => Animacao.iniciar($('#previa'), { nomes: rascunho.nomes, frases: rascunho.frases, fotos: rascunho.fotos });
$('#previa-musica').addEventListener('click', () => {
  pararPrevia?.(); pararPrevia = iniciarPrevia();
  if (somPrevia.dataset.arq !== rascunho.musica.name + rascunho.musica.size) {
    URL.revokeObjectURL(somPrevia.src);
    somPrevia.src = URL.createObjectURL(rascunho.musica);
    somPrevia.dataset.arq = rascunho.musica.name + rascunho.musica.size;
  }
  somPrevia.currentTime = 0;
  somPrevia.play().catch(() => aviso($('#criar-msg'), 'Não foi possível tocar esta música no seu aparelho.'));
});

$('#criar').addEventListener('click', async (e) => {
  e.target.disabled = true;
  try {
    const { id } = await api('/montagens', { method: 'POST', body: { nomes: rascunho.nomes, frases: rascunho.frases, fotos: rascunho.fotos } });
    const musica = rascunho.musica;
    Object.assign(rascunho, { fotos: [], nomes: '', frases: [], musica: null });
    $('[data-form="nova2"]').reset();
    mostrarFotos();
    let falhaMusica = null;
    if (musica) await api(`/montagens/${id}/musica`, { method: 'PUT', body: musica }).catch((err) => (falhaMusica = err.message));
    location.hash = '#/montagem/' + id;
    if (falhaMusica) setTimeout(() => aviso($('#g-msg'), 'A montagem foi criada, mas a música não foi enviada: ' + falhaMusica + ' Tente de novo em "Música".'), 600);
  } catch (err) { aviso($('#criar-msg'), err.message); } finally { e.target.disabled = false; }
});

// ----- lista -----
const dataBR = (s) => new Date(s).toLocaleDateString('pt-BR');
function el(tag, props = {}, ...filhos) { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; }

async function carregarLista() {
  const lista = $('#lista');
  lista.replaceChildren(el('p', { className: 'vazio', textContent: 'Carregando…' }));
  try {
    const itens = await api('/montagens');
    if (!itens.length) {
      return lista.replaceChildren(el('div', { className: 'vazio' }, 'Você ainda não tem montagens.',
        el('a', { className: 'btn', href: '#/nova', textContent: 'Criar minha primeira montagem' })));
    }
    lista.replaceChildren(...itens.map((m) => el('div', { className: 'card' },
      el('h3', { textContent: m.nomes }),
      el('small', { textContent: 'Criada em ' + dataBR(m.criado_em) }), el('br'),
      el('span', { className: 'tag' + (m.publica ? '' : ' off'), textContent: m.publica ? 'Link público' : 'Privada (só você)' }),
      el('div', { className: 'row' },
        el('a', { className: 'btn', href: '#/montagem/' + m.id, textContent: 'Gerenciar' }),
        el('a', { className: 'btn ghost', href: '/ver/' + m.id, textContent: 'Ver' })))));
  } catch (err) { lista.replaceChildren(el('p', { className: 'msg erro', textContent: err.message })); }
}

// ----- gerenciar -----
let atual = null;
async function carregarMontagem(id) {
  aviso($('#g-msg'), '');
  try { atual = await api('/montagens/' + id); } catch (err) { $('#g-nomes').textContent = ''; return aviso($('#g-msg'), err.message); }
  $('#g-nomes').textContent = atual.nomes;
  $('#g-ver').href = '/ver/' + atual.id;
  const url = atual.slug && location.origin + '/p/' + atual.slug;
  $('#g-estado').textContent = atual.publica
    ? 'Link público: qualquer pessoa com o link consegue ver.'
    : 'Privada: só você consegue ver. Publique o link quando quiser enviar à pessoa.';
  $('#g-publica').hidden = !atual.publica;
  $('#g-publicar').hidden = atual.publica;
  if (atual.publica) { $('#g-url').textContent = url; $('#g-abrir').href = url; }
  $('#g-musica-estado').textContent = atual.tem_musica ? 'Esta montagem tem música.' : 'Sem música.';
  $('#g-musica-texto').textContent = atual.tem_musica ? 'Trocar música (MP3)' : 'Adicionar música (MP3)';
  $('#g-musica-remover').hidden = !atual.tem_musica;
}
async function acaoMontagem(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (err) { aviso($('#g-msg'), err.message); } finally { btn.disabled = false; }
}
$('#g-publicar').addEventListener('click', (e) => acaoMontagem(e.target, async () => {
  await api(`/montagens/${atual.id}/publicar`, { method: 'POST' }); await carregarMontagem(atual.id);
}));
$('#g-privar').addEventListener('click', (e) => acaoMontagem(e.target, async () => {
  await api(`/montagens/${atual.id}/privar`, { method: 'POST' }); await carregarMontagem(atual.id);
}));
$('#g-copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#g-url').textContent); aviso($('#g-msg'), 'Link copiado.', 'ok'); }
  catch { aviso($('#g-msg'), 'Não deu para copiar automaticamente. Selecione o link e copie.'); }
});
$('#g-musica').addEventListener('change', (e) => {
  const arq = e.target.files[0];
  e.target.value = '';
  if (!arq) return;
  aviso($('#g-msg'), 'Enviando música…', 'ok');
  acaoMontagem($('#g-musica-remover'), async () => {
    await api(`/montagens/${atual.id}/musica`, { method: 'PUT', body: validarMusica(arq) });
    await carregarMontagem(atual.id);
    aviso($('#g-msg'), 'Música salva.', 'ok');
  });
});
$('#g-musica-remover').addEventListener('click', (e) => acaoMontagem(e.target, async () => {
  await api(`/montagens/${atual.id}/musica`, { method: 'DELETE' }); await carregarMontagem(atual.id);
}));
$('#g-apagar').addEventListener('click', (e) => {
  if (!confirm(`Apagar a montagem "${atual.nomes}"? Isso não pode ser desfeito.`)) return;
  acaoMontagem(e.target, async () => { await api('/montagens/' + atual.id, { method: 'DELETE' }); location.hash = '#/inicio'; });
});

document.querySelectorAll('.versao').forEach((v) => (v.textContent = window.APP_VERSAO || ''));
addEventListener('hashchange', rota);
rota();
