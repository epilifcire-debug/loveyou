'use strict';
// Fogos → coração → fotos em faíscas intercaladas com nomes e frases, em loop. Baseado na animação de referência aprovada.
// Uso: const parar = Animacao.iniciar(canvas, { nomes, frases, fotos }); fotos = lista de URLs (até 5).
window.Animacao = {
  iniciar(cv, { nomes, frases = [], fotos = [] }) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3); // até 3x para a foto ficar nítida no iPhone
    const PINK = ['#ff4fa3', '#ff8fc7', '#ffd1e8', '#ffffff', '#ff2d8a'];
    const ESTICA = 1.5; // quanto o coração pode ficar mais alto que o normal em tela alta
    const SHOW = 3.0, RISE = 1.6, BURST = 2.0, FADE = 1.0, DELAY = 0.4;
    const SCENE_STEP = RISE + BURST + SHOW, LIFE = SCENE_STEP + FADE + DELAY, FIRE_LIFE = 2.8;

    // Frase longa vira duas linhas, quebrando no espaço mais perto do meio.
    const linhas = (f) => {
      if (f.length <= 12 || !f.includes(' ')) return [f];
      let melhor = -1;
      for (let i = 0; i < f.length; i++) if (f[i] === ' ' && (melhor < 0 || Math.abs(i - f.length / 2) < Math.abs(melhor - f.length / 2))) melhor = i;
      return [f.slice(0, melhor), f.slice(melhor + 1)];
    };
    const SEQ = [{ type: 'fire' }, { type: 'heart' }];
    // Foto 1, nomes, foto 2, frase 1, foto 3, frase 2... (o que sobrar vai no fim).
    const imgs = fotos.map((src) => Object.assign(new Image(), { src }));
    const textos = [{ type: 'text', lines: linhas(nomes), size: 0.12 }, ...frases.map((f) => {
      const l = linhas(f);
      return { type: 'text', lines: l, size: l.length === 1 && f.length <= 10 ? 0.2 : 0.13 };
    })];
    for (let i = 0; i < Math.max(imgs.length, textos.length); i++) {
      if (imgs[i]) SEQ.push({ type: 'foto', img: imgs[i] });
      if (textos[i]) SEQ.push(textos[i]);
    }

    let W, H, cell, fc, scenes, idx, nextSpawn, t0, raf, ativo = true;
    const lerp = (a, b, p) => a + (b - a) * p, clamp = (v) => Math.max(0, Math.min(1, v));
    const easeOut = (p) => 1 - Math.pow(1 - p, 3), easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const dot = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };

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
      if (cor) pts.tela = off; // a foto já desenhada, para mostrar nítida quando as faíscas param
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
    // Foto inteira dentro do coração: o maior tamanho em que a foto toda cabe no coração; o resto do
    // coração é a mesma foto ampliada, desfocada e escura, para ele continuar cheio.
    const drawFotoAlvo = (img) => (o) => {
      const { cx, cy, sx, sy } = heartPath(o);
      const nw = img.naturalWidth, nh = img.naturalHeight, ar = nw / nh;
      const cabe = (w, h, yc) => {
        const x0 = cx - w / 2, y0 = yc - h / 2;
        for (let i = 0; i <= 16; i++) {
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
      o.clip();
      const k = Math.max((sx * 33) / nw, (sy * 30) / nh), bw = nw * k, bh = nh * k;
      o.filter = `blur(${Math.round(sx * 0.8)}px)`;
      o.drawImage(img, cx - bw / 2, cy + 2.5 * sy - bh / 2, bw, bh);
      o.filter = 'none';
      o.fillStyle = 'rgba(18,6,18,0.55)'; o.fillRect(cx - bw / 2, cy + 2.5 * sy - bh / 2, bw, bh);
      o.drawImage(img, cx - (lo * ar) / 2, yc - lo / 2, lo * ar, lo);
    };

    const drawText = (item) => (o) => {
      o.fillStyle = '#fff'; o.textAlign = 'center'; o.textBaseline = 'middle';
      let fs = H * item.size; o.font = `bold ${fs}px "Arial Black",Arial,sans-serif`;
      const widest = Math.max(...item.lines.map((l) => o.measureText(l).width));
      const maxW = W * 0.86; if (widest > maxW) fs *= maxW / widest;
      o.font = `bold ${fs}px "Arial Black",Arial,sans-serif`;
      const lh = fs * 1.25, y0 = H * 0.45 - (item.lines.length * lh) / 2 + lh / 2;
      item.lines.forEach((l, i) => o.fillText(l, W / 2, y0 + i * lh));
    };

    function makeFire(start) {
      const shells = [0, 0.25, 0.5, 0.75, 1.0, 1.25].map((delay, i) => {
        const big = i === 2;
        const bx = big ? W / 2 : W * (0.25 + 0.5 * Math.random()), by = big ? H * 0.3 : H * (0.18 + 0.3 * Math.random());
        const sparks = Array.from({ length: big ? 320 : 160 }, () => {
          const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random() * 0.6) * Math.min(W, H) * (big ? 0.9 : 0.45);
          return { dx: Math.cos(a) * v, dy: Math.sin(a) * v, c: PINK[(Math.random() * PINK.length) | 0] };
        });
        return { delay, bx, by, sparks, big };
      });
      return { start, type: 'fire', sx: W * (0.2 + 0.6 * Math.random()), bx: shells[0].bx, by: shells[0].by, shells };
    }

    function makeScene(i, start) {
      const item = SEQ[i % SEQ.length];
      if (item.type === 'fire') return makeFire(start);
      const foto = item.type === 'foto';
      if (foto && !(item.img.complete && item.img.naturalWidth)) return null; // foto ainda carregando: pula esta volta
      const pts = foto ? rasterTargets(drawFotoAlvo(item.img), fc, true) : rasterTargets(item.type === 'heart' ? drawHeart : drawText(item));
      if (!pts.length) return null;
      const bx = W / 2 + (Math.random() - 0.5) * W * 0.25, by = H * (0.22 + Math.random() * 0.08);
      const scale = Math.min(W, H) * 0.5;
      const parts = pts.map((p) => {
        const a = Math.random() * Math.PI * 2, d = (0.15 + Math.random() * 0.35) * scale;
        return { tx: p.x, ty: p.y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, c: p.c || PINK[(Math.random() * PINK.length) | 0], delay: Math.random() * DELAY, tw: Math.random() * 6 };
      });
      const sparks = Array.from({ length: 60 }, () => ({ a: Math.random() * Math.PI * 2, d: (0.1 + Math.random() * 0.3) * scale, c: PINK[(Math.random() * PINK.length) | 0] }));
      return { start, bx, by, sx: W * (0.2 + 0.6 * Math.random()), parts, sparks, foto, nitida: foto && pts.tela };
    }

    function drawRocket(s, age) {
      const p = easeOut(age / RISE);
      const x = lerp(s.sx, s.bx, p), y = lerp(H + cell, s.by, p);
      for (let k = 0; k < 14; k++) { ctx.globalAlpha = 1 - k / 14; dot(x, y + k * cell * 0.9, cell * 0.5 * (1 - k / 20), '#ffd1e8'); }
      ctx.globalAlpha = 0.25; dot(x, y, cell * 2.2, '#ff8fc7');
      ctx.globalAlpha = 1;
    }

    function drawFire(s, age) {
      const g = Math.min(W, H) * 0.12;
      for (const sh of s.shells) {
        const lt = age - sh.delay;
        if (lt < 0) continue;
        for (const sp of sh.sparks) {
          for (let k = 0; k < 4; k++) {
            const tt = lt - k * 0.05;
            if (tt < 0 || tt > FIRE_LIFE) continue;
            const f = (1 - Math.exp(-2.2 * tt)) / 2.2;
            ctx.globalAlpha = clamp((1 - tt / FIRE_LIFE) * (k === 0 ? 1 : 0.35));
            dot(sh.bx + sp.dx * f, sh.by + sp.dy * f + g * tt * tt, cell * (k === 0 ? 0.5 : 0.4), sp.c);
          }
        }
        if (lt < 0.15) { ctx.globalAlpha = 1 - lt / 0.15; dot(sh.bx, sh.by, (sh.big ? cell * 10 : cell * 4) * (1 + lt * 4), '#ffffff'); }
      }
      ctx.globalAlpha = 1;
    }

    // Faísca da foto é um quadradinho da cor do pixel (mais leve que círculo e sem buracos entre elas).
    const pinta = (s, x, y, r, c) => (s.foto ? ((ctx.fillStyle = c), ctx.fillRect(x - fc / 2, y - fc / 2, fc, fc)) : dot(x, y, r, c));

    function drawBurst(s, age) {
      const p = (age - RISE) / BURST, e = easeIO(p);
      for (const q of s.parts) pinta(s, lerp(s.bx, q.tx, e) + q.dx * Math.sin(Math.PI * p), lerp(s.by, q.ty, e) + q.dy * Math.sin(Math.PI * p), cell * 0.5, q.c);
      for (const sp of s.sparks) {
        const r = sp.d * p;
        ctx.globalAlpha = 1 - p; dot(s.bx + Math.cos(sp.a) * r, s.by + Math.sin(sp.a) * r + p * p * cell * 20, cell * 0.4, sp.c);
      }
      ctx.globalAlpha = 1;
    }

    function drawHold(s, age) {
      if (s.foto) { // foto parada e nítida, com o contorno do coração brilhando
        for (const q of s.parts) pinta(s, q.tx, q.ty, 0, q.c);
        ctx.globalAlpha = clamp((age - RISE - BURST) / 0.5); ctx.drawImage(s.nitida, 0, 0); // faíscas viram a foto original
        ctx.globalAlpha = 0.75 + 0.25 * Math.sin(age * 4); ctx.strokeStyle = '#ff8fc7'; ctx.lineWidth = cell * 0.8; heartPath(ctx); ctx.stroke();
        ctx.globalAlpha = 1;
        return;
      }
      ctx.globalAlpha = 0.12;
      for (const q of s.parts) dot(q.tx, q.ty, cell * 1.8, q.c);
      for (const q of s.parts) {
        ctx.globalAlpha = 0.8 + 0.2 * Math.sin(age * 5 + q.tw);
        dot(q.tx, q.ty, cell * 0.5 * (0.85 + 0.15 * Math.sin(age * 5 + q.tw)), q.c);
      }
      ctx.globalAlpha = 1;
    }

    function drawFade(s, fa) {
      for (const q of s.parts) {
        const f = clamp((fa - q.delay) / FADE); if (f >= 1) continue;
        ctx.globalAlpha = 1 - f; pinta(s, q.tx + q.dx * 0.35 * f, q.ty + q.dy * 0.35 * f + f * f * cell * 6, cell * 0.5, q.c);
      }
      if (s.foto && fa < 0.3) { ctx.globalAlpha = 1 - fa / 0.3; ctx.drawImage(s.nitida, 0, 0); } // foto nítida volta a ser faíscas
      ctx.globalAlpha = 1;
    }

    function drawScene(s, age) {
      if (s.type === 'fire') return age < RISE ? drawRocket(s, age) : drawFire(s, age - RISE);
      if (age < RISE) return drawRocket(s, age);
      if (s.foto) ctx.globalCompositeOperation = 'source-over'; // cores reais da foto, sem somar brilho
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
      while (nextSpawn <= t) { const s = makeScene(idx, nextSpawn); if (s) scenes.push(s); idx++; nextSpawn += SCENE_STEP; }
      scenes = scenes.filter((s) => t - s.start < LIFE);
      for (const s of scenes) drawScene(s, t - s.start);
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    resize();
    raf = requestAnimationFrame(frame);
    return () => { ativo = false; cancelAnimationFrame(raf); ro.disconnect(); };
  },
};
