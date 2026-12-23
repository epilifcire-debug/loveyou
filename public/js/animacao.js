'use strict';
// Fogos → coração → fotos em faíscas intercaladas com nomes e frases, em loop. Baseado na animação de referência aprovada.
// Uso: const parar = Animacao.iniciar(canvas, { nomes, frases, fotos }); fotos = lista de URLs (até 5).
// parar.duracao = segundos de um ciclo completo; onCiclo é chamado uma vez quando o 1º ciclo termina.
// umCiclo para de lançar cenas depois do 1º ciclo e imgs aceita imagens já carregadas (usados no vídeo do servidor).
window.Animacao = {
  iniciar(cv, { nomes, frases = [], fotos = [], imgs: prontas, umCiclo = false, onCiclo }) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3); // até 3x para a foto ficar nítida no iPhone
    const PINK = ['#ff4fa3', '#ff8fc7', '#ffd1e8', '#ffffff', '#ff2d8a'];
    const ROSAS = ['#b3125f', '#e0217a', '#ff4fa3', '#ff8fc7', '#ffd1e8']; // do escuro ao claro: volume do coração
    const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches; // sem clarão nem batida
    const ESTICA = 1.5; // quanto o coração pode ficar mais alto que o normal em tela alta
    // Ritmo, em segundos: parado na tela, subida, fogos virando imagem ou texto, e o apagar (FADE + DELAY não passa de RISE).
    const SHOW = 3.2, RISE = 2.0, BURST = 3.4, FADE = 1.5, DELAY = 0.5;
    const SCENE_STEP = RISE + BURST + SHOW, LIFE = SCENE_STEP + FADE + DELAY, FIRE_LIFE = 3.2;
    const FIRE_STEP = RISE + 1.25 + FIRE_LIFE * 0.75; // a abertura passa a vez antes de a tela ficar vazia

    // Frase longa vira duas linhas, quebrando no espaço mais perto do meio.
    const linhas = (f) => {
      if (f.length <= 12 || !f.includes(' ')) return [f];
      let melhor = -1;
      for (let i = 0; i < f.length; i++) if (f[i] === ' ' && (melhor < 0 || Math.abs(i - f.length / 2) < Math.abs(melhor - f.length / 2))) melhor = i;
      return [f.slice(0, melhor), f.slice(melhor + 1)];
    };
    const SEQ = [{ type: 'fire' }, { type: 'heart' }];
    // Foto 1, nomes, foto 2, frase 1, foto 3, frase 2... (o que sobrar vai no fim).
    const imgs = prontas || fotos.map((src) => Object.assign(new Image(), { src }));
    const textos = [{ type: 'text', lines: linhas(nomes), size: 0.12 }, ...frases.map((f) => {
      const l = linhas(f);
      return { type: 'text', lines: l, size: l.length === 1 && f.length <= 10 ? 0.2 : 0.13 };
    })];
    for (let i = 0; i < Math.max(imgs.length, textos.length); i++) {
      if (imgs[i]) SEQ.push({ type: 'foto', img: imgs[i] });
      if (textos[i]) SEQ.push(textos[i]);
    }

    // Um ciclo: a abertura, as outras cenas uma a uma, e o tempo de a última sumir.
    const DURACAO = FIRE_STEP + (SEQ.length - 2) * SCENE_STEP + LIFE;
    let W, H, cell, fc, scenes, idx, nextSpawn, t0, raf, ativo = true, avisou = false;
    const lerp = (a, b, p) => a + (b - a) * p, clamp = (v) => Math.max(0, Math.min(1, v));
    const easeOut = (p) => 1 - Math.pow(1 - p, 3), easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const dot = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };

    // Faísca com brilho: um degradê pronto por cor, mais bonito e mais leve que somar vários círculos.
    const luzes = {};
    const luz = (x, y, r, c) => {
      let l = luzes[c];
      if (!l) {
        l = luzes[c] = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
        const o = l.getContext('2d'), g = o.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, c); g.addColorStop(0.35, c); g.addColorStop(0.5, c + '55'); g.addColorStop(1, c + '00');
        o.fillStyle = g; o.fillRect(0, 0, 32, 32);
      }
      ctx.drawImage(l, x - r, y - r, r * 2, r * 2);
    };
    // Clarão e anel da explosão, só em volta do ponto onde o foguete estoura.
    const estouro = (x, y, lt, tam) => {
      if (calmo || lt > 0.45) return;
      const p = lt / 0.45;
      ctx.globalAlpha = (1 - p) ** 2; luz(x, y, tam * (0.7 + p), '#ffd1e8');
      ctx.globalAlpha = (1 - p) * 0.5; ctx.strokeStyle = '#ff8fc7'; ctx.lineWidth = cell * 0.5 * (1 - p) + 1;
      ctx.beginPath(); ctx.arc(x, y, tam * 1.6 * easeOut(p), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    };

    function resize() {
      cv.width = Math.max(1, cv.clientWidth * dpr); cv.height = Math.max(1, cv.clientHeight * dpr);
      W = cv.width; H = cv.height;
      cell = Math.max(3 * dpr, Math.round(W / 170));
      fc = Math.max(2, Math.round(cell * 0.6)); // faíscas da foto menores, para o rosto aparecer
      scenes = []; idx = 0; nextSpawn = 0; t0 = performance.now();
    }

    // Pontos de destino das faíscas; com `cor`, cada ponto leva a cor do pixel (usado na foto).
    function rasterTargets(drawFn, passo = cell, cor = false) {
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const o = off.getContext('2d'); drawFn(o);
      const d = o.getImageData(0, 0, W, H).data, pts = [];
      for (let y = 0; y < H; y += passo) for (let x = 0; x < W; x += passo) {
        const i = (y * W + x) * 4;
        if (d[i + 3] > 128) pts.push({ x: x + passo / 2, y: y + passo / 2, c: cor && `rgb(${d[i]},${d[i + 1]},${d[i + 2]})` });
      }
      if (cor) Object.assign(pts, { tela: off, dados: d }); // a foto já desenhada, para mostrar nítida quando as faíscas param
      return pts;
    }

    function heartPath(o) {
      // Coração quase da tela toda: 98% da largura e até 80% da altura. Em tela alta (celular) ele pode
      // ficar até 1,5x mais alto que o normal, para a foto caber maior. O meio fica na altura dos textos.
      const sx = Math.min((W * 0.98) / 32, (H * 0.8) / 29), sy = Math.min((H * 0.8) / 29, sx * ESTICA);
      const cx = W / 2, cy = H * 0.45 - 2.5 * sy;
      o.beginPath();
      for (let t = 0; t <= Math.PI * 2 + 0.01; t += 0.01) {
        const x = cx + sx * 16 * Math.pow(Math.sin(t), 3);
        const y = cy - sy * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        t === 0 ? o.moveTo(x, y) : o.lineTo(x, y);
      }
      o.closePath();
      return { cx, cy, sx, sy };
    }
    const drawHeart = (o) => { o.fillStyle = '#fff'; heartPath(o); o.fill(); };
    // Foto dentro do coração, com as bordas se desfazendo em luz: o maior tamanho em que a foto cabe no
    // coração (as bordas esmaecidas podem encostar na curva); o resto do coração é feito de faíscas.
    const drawFotoAlvo = (img) => (o) => {
      const { cx, cy, sx, sy } = heartPath(o);
      const nw = img.naturalWidth, nh = img.naturalHeight, ar = nw / nh;
      const cabe = (w, h, yc) => {
        const x0 = cx - w / 2, y0 = yc - h / 2;
        for (let i = 3; i <= 13; i++) { // 3..13 de 16: só as pontas, que somem no esmaecido, saem do coração
          const x = x0 + (w * i) / 16, y = y0 + (h * i) / 16;
          if (!o.isPointInPath(x, y0) || !o.isPointInPath(x, y0 + h) || !o.isPointInPath(x0, y) || !o.isPointInPath(x0 + w, y)) return false;
        }
        return true;
      };
      // Maior altura que cabe, testando a foto em várias alturas do coração (ele é mais largo em cima).
      let lo = 0, hi = Math.min(30 * sy, (33 * sx) / ar), yc = cy;
      for (let it = 0; it < 16; it++) {
        const h = (lo + hi) / 2, w = h * ar;
        let achou = null;
        for (let j = 0; j <= 30 && achou === null; j++) { const y = cy - 12.5 * sy + (30 * sy * j) / 30; if (cabe(w, h, y)) achou = y; }
        if (achou === null) hi = h; else { lo = h; yc = achou; }
      }
      const w = lo * ar, h = lo, x0 = cx - w / 2, y0 = yc - h / 2, f = Math.min(w, h) * 0.12;
      const tmp = Object.assign(document.createElement('canvas'), { width: W, height: H }), t = tmp.getContext('2d');
      t.drawImage(img, x0, y0, w, h);
      // Esmaece as quatro bordas (degradê apagando), sem filtro, para funcionar em qualquer navegador.
      t.globalCompositeOperation = 'destination-out';
      for (const [gx0, gy0, gx1, gy1, rx, ry, rw, rh] of [
        [x0, 0, x0 + f, 0, x0, y0, f, h], [x0 + w, 0, x0 + w - f, 0, x0 + w - f, y0, f, h],
        [0, y0, 0, y0 + f, x0, y0, w, f], [0, y0 + h, 0, y0 + h - f, x0, y0 + h - f, w, f]]) {
        const g = t.createLinearGradient(gx0, gy0, gx1, gy1); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
        t.fillStyle = g; t.fillRect(rx, ry, rw, rh);
      }
      o.clip();
      o.drawImage(tmp, 0, 0);
    };

    // base: a letra inteira, clara e sólida, com o brilho rosa só em volta. É ela que dá a leitura.
    const drawText = (item, base = false) => (o) => {
      o.fillStyle = base ? '#ffe6f2' : '#fff'; o.textAlign = 'center'; o.textBaseline = 'middle';
      let fs = H * item.size; o.font = `bold ${fs}px "Arial Black",Arial,sans-serif`;
      const widest = Math.max(...item.lines.map((l) => o.measureText(l).width));
      const maxW = W * 0.9; if (widest > maxW) fs *= maxW / widest;
      o.font = `bold ${fs}px "Arial Black",Arial,sans-serif`;
      const lh = fs * 1.25, y0 = H * 0.45 - (item.lines.length * lh) / 2 + lh / 2;
      if (base) { o.shadowColor = '#ff2d8a'; o.shadowBlur = fs * 0.3; }
      item.lines.forEach((l, i) => o.fillText(l, W / 2, y0 + i * lh));
    };
    const telaTexto = (item) => {
      const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
      drawText(item, true)(c.getContext('2d'));
      return c;
    };

    function makeFire(start) {
      const shells = [0, 0.25, 0.5, 0.75, 1.0, 1.25].map((delay, i) => {
        const big = i === 2;
        const bx = big ? W / 2 : W * (0.25 + 0.5 * Math.random()), by = big ? H * 0.3 : H * (0.18 + 0.3 * Math.random());
        const sparks = Array.from({ length: big ? 320 : 160 }, () => {
          const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random() * 0.6) * Math.min(W, H) * (big ? 0.9 : 0.45);
          return { dx: Math.cos(a) * v, dy: Math.sin(a) * v, c: PINK[(Math.random() * PINK.length) | 0] };
        });
        return { delay, bx, by, sx: W * (0.15 + 0.7 * Math.random()), sparks, big };
      });
      return { start, type: 'fire', shells };
    }

    function makeScene(i, start) {
      const item = SEQ[i % SEQ.length];
      if (item.type === 'fire') return makeFire(start);
      const foto = item.type === 'foto';
      if (foto && !(item.img.complete && item.img.naturalWidth)) return null; // foto ainda carregando: pula esta volta
      let pts = foto ? rasterTargets(drawFotoAlvo(item.img), fc, true) : rasterTargets(item.type === 'heart' ? drawHeart : drawText(item));
      if (!pts.length) return null;
      const nitida = foto ? pts.tela : item.type === 'text' && telaTexto(item);
      if (foto) { // o contorno do coração e faíscas soltas em volta da foto, como nos fogos
        const d = pts.dados, alfa = (p) => d[((p.y | 0) * W + (p.x | 0)) * 4 + 3];
        const contorno = rasterTargets((o) => { o.strokeStyle = '#fff'; o.lineWidth = cell * 2.5; heartPath(o); o.stroke(); });
        const miolo = rasterTargets(drawHeart).filter((p) => alfa(p) < 150 && Math.random() < 0.22); // faíscas soltas, que também cobrem a borda esmaecida
        pts = pts.map((p) => ({ ...p, quad: true })).concat(contorno.map((p) => ({ ...p, volta: true })), miolo);
      }
      const bx = W / 2 + (Math.random() - 0.5) * W * 0.25, by = H * (0.22 + Math.random() * 0.08);
      const scale = Math.min(W, H) * 0.5;
      // Ordem de chegada (0 a 1): o texto se escreve da esquerda para a direita, o coração cresce da ponta
      // para cima, a foto abre do meio para fora e o contorno dela é traçado em volta.
      const lim = (k) => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
      const [x0, x1] = lim('x'), [y0, y1] = lim('y'), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, meia = Math.hypot(x1 - x0, y1 - y0) / 2;
      const ordem = (p) => (p.volta ? (Math.atan2(p.y - my, p.x - mx) / Math.PI + 1) / 2
        : p.quad ? Math.hypot(p.x - mx, p.y - my) / meia : item.type === 'text' ? (p.x - x0) / (x1 - x0 || 1) : (y1 - p.y) / (y1 - y0 || 1));
      const raio = foto ? 0.75 : 1;
      const parts = pts.map((p) => {
        const a = Math.random() * Math.PI * 2, d = ((Math.random() + Math.random() + Math.random()) / 2) * scale * raio, o = ordem(p);
        const claro = clamp(0.62 - ((p.x - mx) / (x1 - x0 || 1)) * 0.5 - ((p.y - my) / (y1 - y0 || 1)) * 0.75 + (Math.random() - 0.5) * 0.45);
        const c = p.c || (item.type === 'heart' ? ROSAS[Math.min(4, (claro * 5) | 0)] : PINK[(Math.random() * PINK.length) | 0]);
        const solto = item.type === 'heart' ? cell * 0.7 : 0; // tira a cara de grade do coração
        return { tx: p.x + (Math.random() - 0.5) * solto, ty: p.y + (Math.random() - 0.5) * solto, dx: Math.cos(a) * d, dy: Math.sin(a) * d, c, o, ini: 0.16 + o * 0.26 + Math.random() * 0.08, curva: (Math.random() - 0.5) * 0.5,
          delay: Math.random() * DELAY, tw: Math.random() * 6, quad: p.quad, volta: p.volta, cintila: Math.random() < (p.quad ? 0.006 : 0.12) };
      });
      const sparks = Array.from({ length: 60 }, () => ({ a: Math.random() * Math.PI * 2, d: (0.1 + Math.random() * 0.3) * scale, c: PINK[(Math.random() * PINK.length) | 0] }));
      return { start, bx, by, sx: W * (0.2 + 0.6 * Math.random()), parts, sparks, foto, nitida, coracao: item.type === 'heart', x0, x1, mx, my, brilho: parts.filter((q) => !q.quad), cintila: parts.filter((q) => q.cintila) };
    }

    function drawRocket(s, age) {
      const pos = (a) => { const p = easeOut(clamp(a / RISE)); return [lerp(s.sx, s.bx, p), lerp(H + cell, s.by, p)]; };
      for (let k = 26; k > 0; k--) { // rastro pelo caminho que o foguete fez, com faíscas que caem e tremem
        const a = age - k * 0.022; if (a < 0) continue;
        const [x, y] = pos(a), f = 1 - k / 27;
        ctx.globalAlpha = f * f * 0.8;
        luz(x + Math.sin(k * 7.3 + age * 9) * cell * (1 - f) * 1.4, y + (1 - f) * (1 - f) * cell * 5, cell * (0.4 + 0.7 * f), k % 3 ? '#ff8fc7' : '#ffd1e8');
      }
      const [x, y] = pos(age);
      ctx.globalAlpha = 0.5; luz(x, y, cell * 3.2, '#ff4fa3');
      ctx.globalAlpha = 1; luz(x, y, cell * 1.3, '#ffffff');
    }

    function drawFire(s, age) {
      const g = Math.min(W, H) * 0.12;
      for (const sh of s.shells) {
        const lt = age - RISE - sh.delay;
        if (lt < 0) { if (age > sh.delay) drawRocket(sh, age - sh.delay); continue; }
        if (lt > FIRE_LIFE) continue;
        const pos = (sp, tt) => { const f = (1 - Math.exp(-2.6 * tt)) / 2.2; return [sh.bx + sp.dx * f, sh.by + sp.dy * f + g * tt * tt]; };
        const v = clamp(1 - lt / FIRE_LIFE);
        // Riscos de luz: um traço por cor, em vez de um círculo por ponto do rastro.
        ctx.lineCap = 'round'; ctx.lineWidth = cell * 0.55; ctx.globalAlpha = v * 0.5;
        for (const c of PINK) {
          ctx.strokeStyle = c; ctx.beginPath();
          for (const sp of sh.sparks) if (sp.c === c) { ctx.moveTo(...pos(sp, Math.max(0, lt - 0.16))); ctx.lineTo(...pos(sp, lt)); }
          ctx.stroke();
        }
        sh.sparks.forEach((sp, i) => { // no fim, as pontas estalam antes de apagar
          ctx.globalAlpha = v * (lt > 1.3 ? 0.35 + 0.65 * Math.abs(Math.sin(lt * 14 + i)) : 1);
          luz(...pos(sp, lt), cell * (sh.big ? 1.1 : 0.9), sp.c);
        });
        estouro(sh.bx, sh.by, lt, cell * (sh.big ? 22 : 12));
      }
      ctx.globalAlpha = 1;
    }

    // Faísca da foto é um quadradinho da cor do pixel (mais leve que círculo e sem buracos entre elas).
    const pinta = (q, x, y, r) => (q.quad ? ((ctx.fillStyle = q.c), ctx.fillRect(x - fc / 2, y - fc / 2, fc, fc)) : luz(x, y, r * 1.7, q.c));

    // Primeiro explode em volta do foguete, como fogo de verdade; depois cada faísca voa em curva até o lugar dela.
    const voo = (s, q, p) => {
      const ex = 1 - Math.exp(-7 * p), e = easeIO(clamp((p - q.ini) / 0.5)), arco = Math.sin(Math.PI * e) * q.curva;
      const x = s.bx + q.dx * ex, y = s.by + q.dy * ex + p * p * cell * 14, vx = q.tx - x, vy = q.ty - y;
      return [x + vx * e - vy * arco, y + vy * e + vx * arco];
    };
    function drawBurst(s, age) {
      const p = (age - RISE) / BURST, rabo = {};
      for (const q of s.parts) {
        const [x, y] = voo(s, q, p);
        if (!q.quad && q.cintila) { const l = (rabo[q.c] ||= new Path2D()); l.moveTo(...voo(s, q, Math.max(0, p - 0.035))); l.lineTo(x, y); }
        pinta(q, x, y, cell * 0.5);
      }
      ctx.globalAlpha = 0.6 * (1 - p); ctx.lineWidth = cell * 0.5;
      for (const c in rabo) { ctx.strokeStyle = c; ctx.stroke(rabo[c]); }
      for (const sp of s.sparks) {
        const r = sp.d * 1.5 * (1 - Math.exp(-4 * p));
        ctx.globalAlpha = 1 - p; luz(s.bx + Math.cos(sp.a) * r, s.by + Math.sin(sp.a) * r + p * p * cell * 24, cell * 0.8, sp.c);
      }
      ctx.globalAlpha = 1;
      if (s.nitida && !s.foto) { // a letra fica sólida logo atrás das faíscas que a escrevem
        const m = cell * 12, lg = s.x1 - s.x0 + 2 * m;
        ctx.save(); ctx.beginPath(); ctx.rect(s.x0 - m, 0, lg * clamp((p - 0.7) / 0.28), H); ctx.clip();
        ctx.drawImage(s.nitida, 0, 0); ctx.restore();
      }
      estouro(s.bx, s.by, age - RISE, cell * 20);
    }

    // Batida do coração (tum-tum), que começa e termina parada para emendar com as outras partes.
    const batida = (h) => {
      if (calmo) return 0;
      const x = h % 1, pulso = (c, l) => Math.exp(-(((x - c) / l) ** 2));
      return (pulso(0.22, 0.07) + 0.6 * pulso(0.46, 0.08)) * clamp(h * 4) * clamp((SHOW - h) * 4);
    };

    function drawHold(s, age) {
      const h = age - RISE - BURST, k = clamp(h / 0.5);
      ctx.globalCompositeOperation = 'source-over'; // nada de somar luz sobre luz: era isso que estourava para o branco
      if (s.coracao) {
        const b = batida(h), z = 1 - b * 0.03; // contrai, para não passar da borda da tela
        ctx.save(); ctx.translate(s.mx, s.my); ctx.scale(z, z); ctx.translate(-s.mx, -s.my);
        for (const q of s.parts) {
          const t = Math.sin(age * 5 + q.tw);
          luz(q.tx, q.ty, cell * (1.2 + 0.12 * t + b * 0.25), q.cintila && t > 0.75 ? '#ffffff' : q.c);
        }
        ctx.restore();
        return;
      }
      if (!s.foto) { // texto: a letra sólida manda; por cima só uma luz que passa e poucos brilhos
        ctx.globalAlpha = 1; ctx.drawImage(s.nitida, 0, 0);
        const passa = h / 1.6 - 0.2;
        for (const q of s.parts) {
          const onda = Math.exp(-(((q.o - passa) / 0.07) ** 2)), t = q.cintila ? Math.max(0, Math.sin(age * 3 + q.tw)) ** 4 * 0.55 : 0;
          const a = k * Math.max(onda * 0.6, t);
          if (a > 0.03) { ctx.globalAlpha = a; luz(q.tx, q.ty, cell * 0.8, '#ff4fa3'); }
        }
        ctx.globalAlpha = 1;
        return;
      }
      // faíscas da foto viram a foto original, e as faíscas em volta continuam piscando
      if (k < 1) { ctx.globalAlpha = 1 - k; for (const q of s.parts) if (q.quad) pinta(q, q.tx, q.ty, 0); }
      ctx.globalAlpha = k; ctx.drawImage(s.nitida, 0, 0);
      for (const q of s.cintila) { // brilhos piscando por cima da foto
        const b = Math.max(0, Math.sin(age * 2.5 + q.tw)) ** 6;
        if (q.quad && b > 0.02) { ctx.globalAlpha = b * k * 0.8; luz(q.tx, q.ty, cell * 1.3, '#ffd1e8'); }
      }
      const cometa = (h / 1.5) % 1; // uma luz que corre pelo contorno do coração
      for (const q of s.brilho) {
        const cauda = q.volta ? Math.max(0, 1 - ((cometa - q.o + 1) % 1) * 4) * k : 0;
        ctx.globalAlpha = 0.75 + 0.25 * Math.sin(age * 5 + q.tw);
        luz(q.tx, q.ty, cell * (0.85 + cauda * 0.9), cauda > 0.55 ? '#ffffff' : q.c);
      }
      ctx.globalAlpha = 1;
    }

    function drawFade(s, fa) {
      if (s.nitida && fa < 0.3) { // foto ou texto nítido volta a ser faíscas
        ctx.globalAlpha = 1 - fa / 0.3; ctx.drawImage(s.nitida, 0, 0);
      }
      for (const q of s.parts) { // solta do lugar, abre um pouco e cai, como o fim de um fogo de artifício
        const f = clamp((fa - q.delay) / FADE); if (f >= 1) continue;
        ctx.globalAlpha = (1 - f) * (q.quad || !s.nitida ? 1 : clamp(fa / 0.3));
        pinta(q, q.tx + ((q.tx - s.mx) * 0.12 + q.dx * 0.15) * easeOut(f), q.ty + ((q.ty - s.my) * 0.08 + q.dy * 0.15) * easeOut(f) + f * f * cell * 16, cell * 0.5 * (1 - f * 0.4));
      }
      ctx.globalAlpha = 1;
    }

    function drawScene(s, age) {
      if (s.type === 'fire') return drawFire(s, age);
      if (age < RISE) return drawRocket(s, age);
      ctx.globalCompositeOperation = 'source-over'; // cores reais, sem somar brilho
      if (age < RISE + BURST) drawBurst(s, age);
      else if (age < SCENE_STEP) drawHold(s, age);
      else drawFade(s, age - SCENE_STEP);
      ctx.globalCompositeOperation = 'lighter';
    }

    function frame(now) {
      if (!ativo) return;
      const t = (now - t0) / 1000;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#120612'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      while (nextSpawn <= t && !(umCiclo && idx >= SEQ.length)) {
        const tipo = SEQ[idx % SEQ.length].type, s = makeScene(idx, nextSpawn);
        if (s) scenes.push(s);
        idx++; nextSpawn += tipo === 'fire' ? FIRE_STEP : SCENE_STEP;
      }
      if (!avisou && t >= DURACAO) { avisou = true; onCiclo?.(); }
      scenes = scenes.filter((s) => t - s.start < LIFE);
      for (const s of scenes) drawScene(s, t - s.start);
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    resize();
    raf = requestAnimationFrame(frame);
    return Object.assign(() => { ativo = false; cancelAnimationFrame(raf); ro.disconnect(); }, { duracao: DURACAO });
  },
};
