import express from 'express';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const env = process.env;
const VERSAO = 'v' + JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version;
const PUB = new URL('./public/', import.meta.url).pathname;
const PROD = env.NODE_ENV === 'production';
const SESSAO_DIAS = 30;
const HASH_FALSO = bcrypt.hashSync('nenhuma-senha', 12);

const db = new pg.Pool({ connectionString: env.DATABASE_URL, options: '-c search_path=loveyou' });

// Fotos ficam no próprio Postgres (bytea), como no sistema PCD.
function enviarFoto(res, foto, cache) {
  if (!foto) return erro(res, 404, 'Foto não encontrada.');
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': cache }).send(foto);
}

const smtp = env.SMTP_HOST && nodemailer.createTransport({
  host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), secure: Number(env.SMTP_PORT || 465) === 465,
  auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
});

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const erro = (res, status, msg) => res.status(status).json({ erro: msg });

// ---------- vídeo do link público ----------
// Um vídeo por vez, num processo separado (video/gerar.mjs), para não travar o servidor.
const fila = [];
let gerando = null; // id do vídeo em produção
// refazer: algo mudou (a música) enquanto o vídeo era feito, então ele entra de novo na fila.
function pedirVideo(id, refazer = false) {
  if ((id === gerando && !refazer) || fila.includes(id)) return proximoVideo();
  fila.push(id);
  proximoVideo();
}
function proximoVideo() {
  if (gerando || !fila.length) return;
  const id = (gerando = fila.shift());
  const filho = spawn(process.execPath, ['--expose-gc', '--max-old-space-size=160', new URL('./video/gerar.mjs', import.meta.url).pathname, id], {
    env: { ...env, MALLOC_ARENA_MAX: '2' }, stdio: ['ignore', 'inherit', 'inherit'],
  });
  const limite = setTimeout(() => filho.kill('SIGKILL'), 20 * 60e3); // nunca deveria passar de alguns minutos
  let acabou = false;
  const terminar = async (code) => {
    if (acabou) return;
    acabou = true;
    clearTimeout(limite);
    if (code !== 0) await db.query("update montagens set video_estado = 'erro' where id = $1 and video_estado = 'gerando'", [id]).catch(() => {});
    gerando = null;
    proximoVideo();
  };
  filho.on('error', (e) => { console.error('loveyou: não abriu o gerador de vídeo:', e); terminar(1); });
  filho.on('exit', terminar);
}

// ---------- validação ----------
const RE_USUARIO = /^[a-z0-9._-]{3,30}$/;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function validarSenha(senha, senha2) {
  if (typeof senha !== 'string' || senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (Buffer.byteLength(senha) > 72) return 'A senha é longa demais.';
  if (senha !== senha2) return 'As senhas não são iguais.';
}

// ---------- limite de tentativas (por IP, em memória) ----------
// shortcut: contador em memória por instância, trocar por tabela/Redis se houver mais de uma instância.
const tentativas = new Map();
function limitar(req, res, next) {
  const chave = req.ip + req.path, agora = Date.now();
  const t = tentativas.get(chave);
  if (!t || t.fim < agora) tentativas.set(chave, { n: 1, fim: agora + 15 * 60e3 });
  else if (++t.n > 10) return erro(res, 429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  next();
}

// ---------- sessão ----------
async function criarSessao(res, usuarioId) {
  const t = token();
  await db.query(`insert into sessoes values ($1, $2, now() + interval '${SESSAO_DIAS} days')`, [sha(t), usuarioId]);
  res.cookie('sid', t, { httpOnly: true, secure: PROD, sameSite: 'lax', maxAge: SESSAO_DIAS * 864e5, path: '/' });
}
async function lerUsuario(req, _res, next) {
  const t = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  if (t) {
    const { rows } = await db.query(
      `select u.id, u.usuario, u.email, u.papel from sessoes s join usuarios u on u.id = s.usuario_id
       where s.token_hash = $1 and s.expira_em > now()`, [sha(t)]);
    req.usuario = rows[0];
    req.sid = t;
  }
  next();
}
const exigirLogin = (req, res, next) => (req.usuario ? next() : erro(res, 401, 'Entre na sua conta para continuar.'));

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  });
  next();
});
app.use(express.json({ limit: '20mb' })); // até 5 fotos em base64
// CSRF: chamadas que alteram dados precisam do cabeçalho que só o fetch do próprio app envia.
app.use('/api', (req, res, next) =>
  req.method === 'GET' || req.get('x-requested-with') === 'fetch' ? next() : erro(res, 403, 'Requisição recusada.'));
app.use(lerUsuario);

app.get('/health', (_req, res) => res.send('ok'));
app.get('/versao.js', (_req, res) => res.type('js').set('Cache-Control', 'no-cache').send(`window.APP_VERSAO=${JSON.stringify(VERSAO)};`));
app.get('/sw.js', (_req, res) =>
  res.type('js').set('Cache-Control', 'no-cache').send(readFileSync(PUB + 'sw.src.js', 'utf8').replaceAll('__VERSAO__', VERSAO)));

// ----- conta -----
app.post('/api/cadastro', limitar, async (req, res) => {
  const usuario = String(req.body.usuario || '').trim().toLowerCase();
  const email = String(req.body.email || '').trim().toLowerCase() || null;
  if (!RE_USUARIO.test(usuario)) return erro(res, 400, 'Usuário: 3 a 30 caracteres, só letras minúsculas, números, ponto, hífen ou sublinhado.');
  if (email && !RE_EMAIL.test(email)) return erro(res, 400, 'E-mail inválido.');
  const falha = validarSenha(req.body.senha, req.body.senha2);
  if (falha) return erro(res, 400, falha);
  try {
    const { rows } = await db.query('insert into usuarios (usuario, email, senha_hash) values ($1, $2, $3) returning id',
      [usuario, email, await bcrypt.hash(req.body.senha, 12)]);
    await criarSessao(res, rows[0].id);
    res.status(201).json({ ok: true });
  } catch (e) {
    if (e.code === '23505') return erro(res, 409, e.constraint?.includes('email') ? 'Este e-mail já está em uso.' : 'Este usuário já existe.');
    throw e;
  }
});

app.post('/api/login', limitar, async (req, res) => {
  const login = String(req.body.login || '').trim().toLowerCase();
  const { rows } = await db.query('select id, senha_hash from usuarios where usuario = $1 or email = $1', [login]);
  const u = rows[0];
  // Compara mesmo sem conta, para o tempo de resposta não revelar quais usuários existem.
  const certa = await bcrypt.compare(String(req.body.senha || ''), u?.senha_hash || HASH_FALSO);
  if (!u?.senha_hash || !certa)
    return erro(res, 401, 'Usuário, e-mail ou senha incorretos.');
  await criarSessao(res, u.id);
  res.json({ ok: true });
});

app.post('/api/sair', async (req, res) => {
  if (req.sid) await db.query('delete from sessoes where token_hash = $1', [sha(req.sid)]);
  res.clearCookie('sid', { path: '/' }).json({ ok: true });
});

app.get('/api/eu', exigirLogin, (req, res) => res.json({ usuario: req.usuario.usuario, papel: req.usuario.papel }));

app.post('/api/senha/esqueci', limitar, async (req, res) => {
  const login = String(req.body.login || '').trim().toLowerCase();
  const { rows } = await db.query('select id, email from usuarios where (usuario = $1 or email = $1) and email is not null', [login]);
  if (rows[0]) {
    const t = token();
    await db.query(`insert into redefinicoes_senha values ($1, $2, now() + interval '1 hour')`, [sha(t), rows[0].id]);
    const link = `${env.APP_URL}/#/redefinir?token=${t}`;
    if (!smtp) console.error('SMTP não configurado: link de redefinição não enviado.');
    else await smtp.sendMail({
      from: env.SMTP_FROM, to: rows[0].email, subject: 'loveyou: criar senha nova',
      text: `Para criar uma senha nova, abra o link abaixo (vale por 1 hora):\n\n${link}\n\nSe não foi você, ignore este e-mail.`,
    }).catch((e) => console.error('Falha ao enviar e-mail de redefinição:', e.message));
  }
  // Mesma resposta sempre, para não revelar quais contas existem.
  res.json({ ok: true });
});

app.post('/api/senha/redefinir', limitar, async (req, res) => {
  const falha = validarSenha(req.body.senha, req.body.senha2);
  if (falha) return erro(res, 400, falha);
  const hash = await bcrypt.hash(req.body.senha, 12);
  const { rows } = await db.query(
    `update redefinicoes_senha set usado_em = now()
     where token_hash = $1 and usado_em is null and expira_em > now() returning usuario_id`, [sha(String(req.body.token || ''))]);
  if (!rows[0]) return erro(res, 400, 'Este link expirou ou já foi usado. Peça um link novo.');
  await db.query('update usuarios set senha_hash = $1 where id = $2', [hash, rows[0].usuario_id]);
  await db.query('delete from sessoes where usuario_id = $1', [rows[0].usuario_id]);
  res.json({ ok: true });
});

// ----- montagens (só do dono) -----
const CAMPOS = 'id, nomes, frases, cardinality(fotos) as total_fotos, musica is not null as tem_musica, publica, slug, video_estado, criado_em';
const minha = async (req) =>
  (await db.query(`select ${CAMPOS} from montagens where id = $1 and usuario_id = $2`, [req.params.id, req.usuario.id])).rows[0];
const RE_UUID = /^[0-9a-f-]{36}$/;
app.param('id', (req, res, next, id) => (RE_UUID.test(id) ? next() : erro(res, 404, 'Montagem não encontrada.')));

app.get('/api/montagens', exigirLogin, async (req, res) => {
  const { rows } = await db.query(`select ${CAMPOS} from montagens where usuario_id = $1 order by criado_em desc`, [req.usuario.id]);
  res.json(rows);
});

app.post('/api/montagens', exigirLogin, async (req, res) => {
  const nomes = String(req.body.nomes || '').trim();
  const frases = (Array.isArray(req.body.frases) ? req.body.frases : []).map((f) => String(f).trim()).filter(Boolean);
  if (!nomes || nomes.length > 60) return erro(res, 400, 'Informe os nomes do casal (até 60 caracteres).');
  if (frases.length > 3 || frases.some((f) => f.length > 60)) return erro(res, 400, 'Use até 3 frases, cada uma com até 60 caracteres.');
  const lista = Array.isArray(req.body.fotos) ? req.body.fotos : [];
  if (lista.length < 1 || lista.length > 5) return erro(res, 400, 'Escolha de 1 a 5 fotos.');
  const fotos = lista.map((f) => {
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(String(f));
    const b = m && Buffer.from(m[1], 'base64');
    return b && b[0] === 0xff && b[1] === 0xd8 && b.length <= 3e6 ? b : null;
  });
  if (fotos.includes(null)) return erro(res, 400, 'Uma das fotos não é válida. Escolha outra.');

  const { rows } = await db.query('insert into montagens (usuario_id, nomes, frases, fotos) values ($1, $2, $3, $4) returning id',
    [req.usuario.id, nomes, frases, fotos]);
  res.status(201).json({ id: rows[0].id });
});

app.get('/api/montagens/:id', exigirLogin, async (req, res) => {
  const m = await minha(req);
  if (!m) return erro(res, 404, 'Montagem não encontrada.');
  res.json(m);
});

// :n = posição da foto, de 1 a 5
app.get('/api/montagens/:id/foto/:n', exigirLogin, async (req, res) => {
  const { rows } = await db.query('select fotos[$3::int] as foto from montagens where id = $1 and usuario_id = $2',
    [req.params.id, req.usuario.id, Number(req.params.n) || 0]);
  rows[0] ? enviarFoto(res, rows[0].foto, 'private, max-age=86400') : erro(res, 404, 'Montagem não encontrada.');
});

// Link longo (32 caracteres aleatórios), impossível de adivinhar. Links curtos antigos viram longos ao publicar de novo.
app.post('/api/montagens/:id/publicar', exigirLogin, async (req, res) => {
  const { rows } = await db.query(
    `update montagens set publica = true,
       slug = case when slug is null or length(slug) < 32 then $3 else slug end,
       video_estado = case when video_estado = 'pronto' and video is not null then 'pronto' else 'gerando' end
     where id = $1 and usuario_id = $2 returning slug, video_estado`, [req.params.id, req.usuario.id, crypto.randomBytes(24).toString('base64url')]);
  if (!rows[0]) return erro(res, 404, 'Montagem não encontrada.');
  if (rows[0].video_estado === 'gerando') pedirVideo(req.params.id);
  res.json({ slug: rows[0].slug });
});

app.post('/api/montagens/:id/privar', exigirLogin, async (req, res) => {
  const { rowCount } = await db.query('update montagens set publica = false where id = $1 and usuario_id = $2', [req.params.id, req.usuario.id]);
  rowCount ? res.json({ ok: true }) : erro(res, 404, 'Montagem não encontrada.');
});

// Música opcional (MP3), enviada crua no corpo depois de criar a montagem.
const ehMp3 = (b) => b.length > 3 && (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));
app.put('/api/montagens/:id/musica', exigirLogin, express.raw({ type: () => true, limit: '15mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !ehMp3(req.body)) return erro(res, 400, 'Escolha um arquivo de música MP3.');
  const { rows } = await db.query(`update montagens set musica = $3, video = null, video_estado = case when publica then 'gerando' end
    where id = $1 and usuario_id = $2 returning publica`, [req.params.id, req.usuario.id, req.body]);
  if (!rows[0]) return erro(res, 404, 'Montagem não encontrada.');
  if (rows[0].publica) pedirVideo(req.params.id, true); // a música mudou: o vídeo é refeito
  res.json({ ok: true });
});
app.delete('/api/montagens/:id/musica', exigirLogin, async (req, res) => {
  const { rows } = await db.query(`update montagens set musica = null, video = null, video_estado = case when publica then 'gerando' end
    where id = $1 and usuario_id = $2 returning publica`, [req.params.id, req.usuario.id]);
  if (!rows[0]) return erro(res, 404, 'Montagem não encontrada.');
  if (rows[0].publica) pedirVideo(req.params.id, true);
  res.json({ ok: true });
});
const enviarMusica = (res, musica, cache) =>
  musica ? res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': cache }).send(musica) : erro(res, 404, 'Sem música.');
app.get('/api/montagens/:id/musica', exigirLogin, async (req, res) => {
  const { rows } = await db.query('select musica from montagens where id = $1 and usuario_id = $2', [req.params.id, req.usuario.id]);
  enviarMusica(res, rows[0]?.musica, 'private, max-age=86400');
});

app.delete('/api/montagens/:id', exigirLogin, async (req, res) => {
  const { rowCount } = await db.query('delete from montagens where id = $1 and usuario_id = $2', [req.params.id, req.usuario.id]);
  rowCount ? res.json({ ok: true }) : erro(res, 404, 'Montagem não encontrada.');
});

// ----- link público -----
// Nada do link público vai para buscadores.
app.use(['/p/', '/api/p/'], (_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow, noarchive'); next(); });
app.get('/api/p/:slug', async (req, res) => {
  const { rows } = await db.query(`select nomes, frases, cardinality(fotos) as total_fotos, musica is not null as tem_musica,
    case when video_estado = 'pronto' and video is not null then 'pronto' when video_estado = 'erro' then 'erro' else 'gerando' end as video
    from montagens where slug = $1 and publica`, [req.params.slug]);
  rows[0] ? res.json(rows[0]) : erro(res, 404, 'Montagem não encontrada.');
});
// Vídeo MP4, com pedaços (Range) para o iPhone. Some na hora em que o dono desativa o link.
app.get('/api/p/:slug/video', async (req, res) => {
  const { rows } = await db.query(`select nomes, octet_length(video) as tamanho from montagens
    where slug = $1 and publica and video_estado = 'pronto' and video is not null`, [req.params.slug]);
  if (!rows[0]) return erro(res, 404, 'Vídeo não encontrado.');
  const total = Number(rows[0].tamanho);
  const nome = 'loveyou-' + (rows[0].nomes.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'video') + '.mp4';
  res.set({
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
    'Content-Disposition': `${req.query.baixar ? 'attachment' : 'inline'}; filename="${nome}"`,
  });
  const faixa = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
  let ini = 0, fim = total - 1;
  if (faixa) {
    ini = faixa[1] ? Number(faixa[1]) : Math.max(0, total - Number(faixa[2]));
    fim = faixa[1] && faixa[2] ? Math.min(Number(faixa[2]), total - 1) : total - 1;
    if (ini > fim || ini >= total) return res.status(416).set('Content-Range', `bytes */${total}`).end();
    res.status(206).set('Content-Range', `bytes ${ini}-${fim}/${total}`);
  }
  const { rows: r2 } = await db.query('select substring(video from $2 for $3) as parte from montagens where slug = $1 and publica',
    [req.params.slug, ini + 1, fim - ini + 1]);
  if (!r2[0]?.parte) return erro(res, 404, 'Vídeo não encontrado.');
  res.set('Content-Length', String(r2[0].parte.length)).end(r2[0].parte);
});
app.get('/api/p/:slug/musica', async (req, res) => {
  const { rows } = await db.query('select musica from montagens where slug = $1 and publica', [req.params.slug]);
  enviarMusica(res, rows[0]?.musica, 'no-cache');
});
app.get('/api/p/:slug/foto/:n', async (req, res) => {
  const { rows } = await db.query('select fotos[$2::int] as foto from montagens where slug = $1 and publica', [req.params.slug, Number(req.params.n) || 0]);
  // no-cache: se o dono deixar privada, a foto para de aparecer na hora.
  rows[0] ? enviarFoto(res, rows[0].foto, 'no-cache') : erro(res, 404, 'Montagem não encontrada.');
});

// ----- páginas -----
app.get(['/p/:slug', '/ver/:id'], (_req, res) => res.sendFile(PUB + 'player.html'));
app.use(express.static(PUB, { index: 'index.html' }));
app.use('/api', (_req, res) => erro(res, 404, 'Não encontrado.'));
app.use((_req, res) => res.status(404).sendFile(PUB + '404.html'));
app.use((err, req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  if (err.type === 'entity.too.large') return erro(res, 413, 'O arquivo é grande demais (fotos até 3 MB cada, música até 15 MB).');
  req.path.startsWith('/api') ? erro(res, 500, 'Algo deu errado. Tente de novo.') : res.status(500).sendFile(PUB + 'erro.html');
});

await db.query(readFileSync(new URL('./db/schema.sql', import.meta.url), 'utf8'));
await db.query('delete from sessoes where expira_em < now()');
// Vídeos que ficaram por fazer (app reiniciou no meio, ou links publicados antes desta versão).
for (const { id } of (await db.query(`select id from montagens where publica and (video is null or video_estado is distinct from 'pronto')
  order by criado_em`)).rows) pedirVideo(id);
const porta = Number(env.PORT || 80);
app.listen(porta, () => console.log(`loveyou ${VERSAO} na porta ${porta}`));
