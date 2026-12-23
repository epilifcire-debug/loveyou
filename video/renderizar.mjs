// Gera o vídeo da montagem (MP4 9:16, 1080x1920, um ciclo completo, com a música se houver), rodando a
// mesma animação do navegador (public/js/animacao.js) num canvas do Node, quadro a quadro.
import { createCanvas, loadImage, GlobalFonts, Path2D, ImageData, DOMMatrix } from '@napi-rs/canvas';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { accessSync, chmodSync, copyFileSync, constants as fsc } from 'node:fs';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const LARGURA = 1080, ALTURA = 1920, FPS = 30;
const ANIMACAO = readFileSync(new URL('../public/js/animacao.js', import.meta.url), 'utf8');
// O servidor não tem Arial Black: a Liberation Sans Bold (mesmas medidas da Arial) faz o papel dela.
const FONTE = new URL('./fonte/LiberationSans-Bold.ttf', import.meta.url).pathname;
for (const nome of ['Arial Black', 'Arial', 'sans-serif']) GlobalFonts.registerFromPath(FONTE, nome);

// Monta um "navegador" mínimo para a animação: relógio, quadros e canvas controlados aqui.
function prepararAnimacao() {
  const g = globalThis;
  const relogio = { agora: 0, quadro: null };
  g.window = g;
  Object.assign(g, { Path2D, ImageData, DOMMatrix });
  g.devicePixelRatio = 1;
  g.matchMedia = () => ({ matches: false });
  Object.defineProperty(g, 'performance', { value: { now: () => relogio.agora }, configurable: true, writable: true });
  g.requestAnimationFrame = (cb) => { relogio.quadro = cb; return 1; };
  g.cancelAnimationFrame = () => { relogio.quadro = null; };
  g.ResizeObserver = class { observe() {} disconnect() {} };
  g.document = { createElement: () => createCanvas(1, 1) };
  new Function(ANIMACAO)();
  return relogio;
}

// { nomes, frases, fotos: [Buffer JPEG], musica: Buffer|null } -> Buffer MP4
export async function renderizar({ nomes, frases = [], fotos, musica = null }, aoProgredir = () => {}) {
  const relogio = prepararAnimacao();
  // Fotos reduzidas para no máximo 1400 px: o coração do vídeo não passa disso e economiza memória.
  const imgs = [];
  for (const f of fotos) {
    const img = await loadImage(f), k = Math.min(1, 1400 / Math.max(img.width, img.height));
    if (k === 1) { imgs.push(img); continue; }
    const c = createCanvas(Math.round(img.width * k), Math.round(img.height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    imgs.push(await loadImage(c.toBuffer('image/jpeg', 92)));
  }
  const cv = createCanvas(LARGURA, ALTURA);
  Object.defineProperties(cv, { clientWidth: { value: LARGURA }, clientHeight: { value: ALTURA } });
  const parar = globalThis.Animacao.iniciar(cv, { nomes, frases, imgs, umCiclo: true });
  const duracao = parar.duracao, total = Math.ceil(duracao * FPS);

  const pasta = mkdtempSync(join(tmpdir(), 'loveyou-'));
  try {
    const saida = join(pasta, 'video.mp4'), args = ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${LARGURA}x${ALTURA}`, '-r', String(FPS), '-thread_queue_size', '4', '-i', 'pipe:0'];
    if (musica) {
      writeFileSync(join(pasta, 'musica.mp3'), musica);
      args.push('-i', join(pasta, 'musica.mp3'));
    }
    // threads 1, lookahead curto e teto de bitrate: cabe nos 512 MB do app e o arquivo fica bom para o WhatsApp.
    args.push('-map', '0:v', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-maxrate', '3M', '-bufsize', '6M',
      '-pix_fmt', 'yuv420p', '-threads', '1', '-x264-params', 'rc-lookahead=8:ref=2:bframes=2', '-r', String(FPS), '-t', duracao.toFixed(2));
    // A música termina com 2 s de fade e o vídeo nunca passa do ciclo.
    if (musica) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '128k', '-af', `afade=t=out:st=${Math.max(0, duracao - 2).toFixed(2)}:d=2`);
    args.push('-movflags', '+faststart', saida);

    const proc = spawn(ffmpegExecutavel(), args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let erroFfmpeg = '';
    proc.stderr.on('data', (d) => { erroFfmpeg += d; });
    const fim = new Promise((ok, falha) => {
      proc.on('error', falha);
      proc.on('close', (code) => (code === 0 ? ok() : falha(new Error(`ffmpeg saiu com ${code}: ${erroFfmpeg.slice(-500)}`))));
    });
    proc.stdin.on('error', () => {}); // se o ffmpeg cair, o erro vem pelo "close"

    for (let q = 0; q < total; q++) {
      relogio.agora = (q * 1000) / FPS;
      relogio.quadro?.(relogio.agora);
      if (!proc.stdin.write(cv.data())) await new Promise((ok) => proc.stdin.once('drain', ok));
      if (q % 10 === 0) {
        aoProgredir(q / total);
        globalThis.gc?.(); // canvases velhos guardam memória fora do JS: limpa a cada 10 quadros (node --expose-gc)
      }
    }
    proc.stdin.end();
    await fim;
    parar();
    aoProgredir(1);
    return readFileSync(saida);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

// O npm da Shard bloqueia o postinstall que dá permissão de execução ao ffmpeg, então garantimos aqui.
function ffmpegExecutavel() {
  const p = ffmpeg.path;
  try { accessSync(p, fsc.X_OK); return p; } catch {}
  try { chmodSync(p, 0o755); accessSync(p, fsc.X_OK); return p; } catch {}
  const copia = join(tmpdir(), 'loveyou-ffmpeg');
  copyFileSync(p, copia); chmodSync(copia, 0o755);
  return copia;
}
