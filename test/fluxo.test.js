// Teste ponta a ponta da API. Precisa do app rodando com o banco:
//   TEST_URL=http://localhost:3999 DATABASE_URL=... npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';

const BASE = process.env.TEST_URL;
const FOTO = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 0xff, 0xd9]).toString('base64');

function cliente() {
  let cookie = '';
  return async (metodo, caminho, corpo, extra = {}) => {
    const r = await fetch(BASE + caminho, {
      method: metodo, redirect: 'manual',
      headers: { 'Content-Type': Buffer.isBuffer(corpo) ? 'audio/mpeg' : 'application/json', 'X-Requested-With': 'fetch', cookie, ...extra },
      body: Buffer.isBuffer(corpo) ? corpo : corpo && JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, dados: await r.json().catch(() => null), local: r.headers.get('location') };
  };
}

test('fluxo completo', { skip: !BASE && 'defina TEST_URL' }, async () => {
  const sufixo = crypto.randomBytes(3).toString('hex');
  const a = cliente(), b = cliente();

  // CSRF: sem o cabeçalho do app, recusa.
  assert.equal((await a('POST', '/api/login', { login: 'x', senha: 'y' }, { 'X-Requested-With': '' })).status, 403);

  // Cadastro: senhas diferentes, depois ok; usuário repetido.
  assert.equal((await a('POST', '/api/cadastro', { usuario: 'ana' + sufixo, senha: '12345678', senha2: '12345679' })).status, 400);
  assert.equal((await a('POST', '/api/cadastro', { usuario: 'Ana' + sufixo, email: `ana${sufixo}@x.com`, senha: '12345678', senha2: '12345678' })).status, 201);
  assert.equal((await b('POST', '/api/cadastro', { usuario: 'ana' + sufixo, senha: '12345678', senha2: '12345678' })).status, 409);
  assert.equal((await b('POST', '/api/cadastro', { usuario: 'bia' + sufixo, senha: '12345678', senha2: '12345678' })).status, 201);
  assert.equal((await a('GET', '/api/eu')).dados.usuario, 'ana' + sufixo);

  // Login por e-mail e senha errada.
  const a2 = cliente();
  assert.equal((await a2('POST', '/api/login', { login: `ANA${sufixo}@x.com`, senha: 'errada00' })).status, 401);
  assert.equal((await a2('POST', '/api/login', { login: `ana${sufixo}@x.com`, senha: '12345678' })).status, 200);

  // Montagem nasce privada e só o dono vê.
  assert.equal((await a('POST', '/api/montagens', { nomes: 'X', fotos: [] })).status, 400);
  assert.equal((await a('POST', '/api/montagens', { nomes: 'X', fotos: Array(6).fill(FOTO) })).status, 400);
  assert.equal((await a('POST', '/api/montagens', { nomes: 'X', fotos: [FOTO, 'data:image/jpeg;base64,AAAA'] })).status, 400);
  const criada = await a('POST', '/api/montagens', { nomes: 'Ana & Bia', frases: ['eu te amo', 'quer casar comigo?'], fotos: [FOTO, FOTO] });
  assert.equal(criada.status, 201);
  const id = criada.dados.id;
  const lista = (await a('GET', '/api/montagens')).dados;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].publica, false);
  assert.equal(lista[0].total_fotos, 2);
  assert.equal((await b('GET', '/api/montagens')).dados.length, 0);
  assert.equal((await b('GET', `/api/montagens/${id}`)).status, 404);
  assert.equal((await b('GET', `/api/montagens/${id}/foto/1`)).status, 404);
  assert.equal((await b('DELETE', `/api/montagens/${id}`)).status, 404);
  assert.equal((await b('POST', `/api/montagens/${id}/publicar`)).status, 404);
  assert.equal((await a('GET', `/api/montagens/${id}/foto/2`)).status, 200);
  assert.equal((await a('GET', `/api/montagens/${id}/foto/3`)).status, 404);

  // Música MP3 opcional.
  const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
  assert.equal((await a('PUT', `/api/montagens/${id}/musica`, Buffer.from('não é mp3'))).status, 400);
  assert.equal((await b('PUT', `/api/montagens/${id}/musica`, MP3)).status, 404);
  assert.equal((await a('GET', `/api/montagens/${id}/musica`)).status, 404);
  assert.equal((await a('PUT', `/api/montagens/${id}/musica`, MP3)).status, 200);
  assert.equal((await a('GET', `/api/montagens/${id}`)).dados.tem_musica, true);
  assert.equal((await b('GET', `/api/montagens/${id}/musica`)).status, 404);

  // Publicar, acessar sem login, privar de novo.
  const { slug } = (await a('POST', `/api/montagens/${id}/publicar`)).dados;
  assert.match(slug, /^[A-Za-z0-9_-]{32}$/); // link longo, impossível de adivinhar
  const anonimo = cliente();
  assert.deepEqual((await anonimo('GET', `/api/p/${slug}`)).dados, { nomes: 'Ana & Bia', frases: ['eu te amo', 'quer casar comigo?'], total_fotos: 2, tem_musica: true, video: 'gerando' });
  assert.equal((await fetch(`${BASE}/p/${slug}`)).headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  assert.equal((await anonimo('GET', `/api/p/${slug}/video`)).status, 404); // vídeo ainda não está pronto
  const somPublico = await fetch(`${BASE}/api/p/${slug}/musica`);
  assert.equal(somPublico.status, 200);
  assert.equal(somPublico.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await somPublico.arrayBuffer()).byteLength, MP3.length);
  assert.equal((await anonimo('GET', `/api/p/${slug}/foto/1`)).status, 200);
  assert.equal((await a('POST', `/api/montagens/${id}/publicar`)).dados.slug, slug);
  assert.equal((await a('POST', `/api/montagens/${id}/privar`)).status, 200);
  assert.equal((await anonimo('GET', `/api/p/${slug}`)).status, 404);
  assert.equal((await fetch(`${BASE}/p/${slug}`)).status, 200); // página carrega e mostra 404 pelo próprio player

  // Apagar.
  assert.equal((await a('DELETE', `/api/montagens/${id}/musica`)).status, 200);
  assert.equal((await anonimo('GET', `/api/p/${slug}/musica`)).status, 404);
  assert.equal((await a('DELETE', `/api/montagens/${id}`)).status, 200);
  assert.equal((await a('GET', '/api/montagens')).dados.length, 0);

  // Redefinir senha: token gravado no banco (o e-mail não é testado aqui).
  assert.equal((await anonimo('POST', '/api/senha/esqueci', { login: 'ana' + sufixo })).status, 200);
  assert.equal((await anonimo('POST', '/api/senha/esqueci', { login: 'ninguem' + sufixo })).status, 200);
  if (process.env.DATABASE_URL) {
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL, options: '-c search_path=loveyou' });
    await db.connect();
    const t = 'token-de-teste-' + sufixo;
    await db.query(`insert into redefinicoes_senha select $1, id, now() + interval '1 hour' from usuarios where usuario = $2`,
      [crypto.createHash('sha256').update(t).digest('hex'), 'ana' + sufixo]);
    const admin = (await db.query(`select papel from usuarios where usuario = 'eric'`)).rows[0];
    await db.end();
    assert.equal(admin.papel, 'admin_master');
    assert.equal((await anonimo('POST', '/api/senha/redefinir', { token: t, senha: 'novasenha1', senha2: 'novasenha2' })).status, 400);
    assert.equal((await anonimo('POST', '/api/senha/redefinir', { token: t, senha: 'novasenha1', senha2: 'novasenha1' })).status, 200);
    assert.equal((await anonimo('POST', '/api/senha/redefinir', { token: t, senha: 'novasenha1', senha2: 'novasenha1' })).status, 400);
    assert.equal((await a('GET', '/api/eu')).status, 401); // sessões antigas encerradas
    assert.equal((await a('POST', '/api/login', { login: 'ana' + sufixo, senha: 'novasenha1' })).status, 200);
  }

  // Páginas de erro.
  assert.equal((await fetch(`${BASE}/nao-existe`)).status, 404);
  assert.equal((await anonimo('GET', '/api/nao-existe')).status, 404);
});
