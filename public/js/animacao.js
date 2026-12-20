'use strict';
// Fogos → coração → foto → nomes → frases, em loop. Baseado na animação de referência aprovada.
// Uso: const parar = Animacao.iniciar(canvas, { nomes, frases, foto }); foto = URL da imagem.
window.Animacao = {
  iniciar(cv, { nomes, frases = [], foto }) {
    const ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const PINK = ['#ff4fa3', '#ff8fc7', '#ffd1e8', '#ffffff', '#ff2d8a'];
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
    const img = foto && Object.assign(new Image(), { src: foto });
    if (img) SEQ.push({ type: 'foto' });
    SEQ.push({ type: 'text', lines: linhas(nomes), size: 0.12 });
    for (const f of frases) { const l = linhas(f); SEQ.push({ type: 'text', lines: l, size: l.length === 1 && f.length <= 10 ? 0.2 : 0.13 }); }

    let W, H, cell, scenes, idx, nextSpawn, t0, raf, ativo = true;
    const lerp = (a, b, p) => a + (b - a) * p, clamp = (v) => Math.max(0, Math.min(1, v));
    const easeOut = (p) => 1 - Math.pow(1 - p, 3), easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const dot = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };

    function resize() {
      cv.width = Math.max(1, cv.clientWidth * dpr); cv.height = Math.max(1, cv.clientHeight * dpr);
      W = cv.width; H = cv.height;
      cell = Math.max(3 * dpr, Math.round(W / 170));
      scenes = []; idx = 0; nextSpawn = 0; t0 = performance.now();
    }

    function rasterTargets(drawFn) {
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const o = off.getContext('2d'); drawFn(o);
      const d = o.getImageData(0, 0, W, H).data, pts = [];
      for (let y = 0; y < H; y += cell) for (let x = 0; x < W; x += cell) if (d[(y * W + x) * 4 + 3] > 128) pts.push({ x: x + cell / 2, y: y + cell / 2 });
      return pts;
    }

    function heartPath(o) {
      const cx = W / 2, cy = H * 0.42, s = Math.min((W * 0.7) / 32, (H * 0.38) / 29);
      o.beginPath();
      for (let t = 0; t <= Math.PI * 2 + 0.01; t += 0.01) {
        const x = cx + s * 16 * Math.pow(Math.sin(t), 3);
        const y = cy - s * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        t === 0 ? o.moveTo(x, y) : o.lineTo(x, y);
      }
      o.closePath();
      return { cx, cy, s };
    }
    const drawHeart = (o) => { o.fillStyle = '#fff'; heartPath(o); o.fill(); };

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
      if (item.type === 'foto') return { start, type: 'foto' };
      const pts = rasterTargets(item.type === 'heart' ? drawHeart : drawText(item));
      if (!pts.length) return null;
      const bx = W / 2 + (Math.random() - 0.5) * W * 0.25, by = H * (0.22 + Math.random() * 0.08);
      const scale = Math.min(W, H) * 0.5;
      const parts = pts.map((p) => {
        const a = Math.random() * Math.PI * 2, d = (0.15 + Math.random() * 0.35) * scale;
        return { tx: p.x, ty: p.y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, c: PINK[(Math.random() * PINK.length) | 0], delay: Math.random() * DELAY, tw: Math.random() * 6 };
      });
      const sparks = Array.from({ length: 60 }, () => ({ a: Math.random() * Math.PI * 2, d: (0.1 + Math.random() * 0.3) * scale, c: PINK[(Math.random() * PINK.length) | 0] }));
      return { start, bx, by, sx: W * (0.2 + 0.6 * Math.random()), parts, sparks };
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

    // Foto recortada em coração: aparece, fica e some no mesmo ritmo das outras cenas.
    function drawFoto(age) {
      if (!img.complete || !img.naturalWidth) return;
      const a = age < RISE ? age / RISE : age < SCENE_STEP ? 1 : 1 - (age - SCENE_STEP) / FADE;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = clamp(a);
      const { cx, cy, s } = heartPath(ctx);
      ctx.clip();
      const bw = s * 34, bh = s * 32, k = Math.max(bw / img.naturalWidth, bh / img.naturalHeight);
      const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
      ctx.drawImage(img, cx - iw / 2, cy - s * 3 - ih / 2, iw, ih);
      ctx.restore();
      ctx.save(); ctx.globalAlpha = clamp(a) * 0.9; ctx.strokeStyle = '#ff8fc7'; ctx.lineWidth = cell * 0.8; heartPath(ctx); ctx.stroke(); ctx.restore();
    }

    function drawBurst(s, age) {
      const p = (age - RISE) / BURST, e = easeIO(p);
      for (const q of s.parts) dot(lerp(s.bx, q.tx, e) + q.dx * Math.sin(Math.PI * p), lerp(s.by, q.ty, e) + q.dy * Math.sin(Math.PI * p), cell * 0.5, q.c);
      for (const sp of s.sparks) {
        const r = sp.d * p;
        ctx.globalAlpha = 1 - p; dot(s.bx + Math.cos(sp.a) * r, s.by + Math.sin(sp.a) * r + p * p * cell * 20, cell * 0.4, sp.c);
      }
      ctx.globalAlpha = 1;
    }

    function drawHold(s, age) {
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
        ctx.globalAlpha = 1 - f; dot(q.tx + q.dx * 0.35 * f, q.ty + q.dy * 0.35 * f + f * f * cell * 6, cell * 0.5, q.c);
      }
      ctx.globalAlpha = 1;
    }

    function drawScene(s, age) {
      if (s.type === 'foto') return drawFoto(age);
      if (s.type === 'fire') return age < RISE ? drawRocket(s, age) : drawFire(s, age - RISE);
      if (age < RISE) drawRocket(s, age);
      else if (age < RISE + BURST) drawBurst(s, age);
      else if (age < SCENE_STEP) drawHold(s, age);
      else drawFade(s, age - SCENE_STEP);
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
