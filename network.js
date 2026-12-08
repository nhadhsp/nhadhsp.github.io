/* A soft ribbon of dotted waves behind the header. At rest the strands flow slowly like silk;
   when the pointer enters the header (or the header is tapped on a phone), dots lift off the waves
   and spell "UNUC" in shifting colours, then settle back into the waves when the pointer leaves. Colours come from the page's own --muted and --link variables, so it follows
   light/dark mode. It stops when off screen and does not animate for visitors who ask for
   reduced motion. */
(function () {
  const WORD = "UNUC";
  const canvas = document.querySelector("canvas.net");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const host = canvas.parentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const scheme = matchMedia("(prefers-color-scheme: dark)");

  let w = 0, h = 0, nodes = [], letters = [], rows = 0, cols = 0, wordLinks = [], pointer = null, raf = 0, onScreen = true;
  let base = [91, 100, 112], accent = [23, 114, 208], palette = [];
  let form = 0, target = 0, last = performance.now(), formedAt = 0, touchTimer = 0;
  let word = { left: 0, right: 0, cap: 40 };
  let wave = { dx: 14, gap: 11, amp: 22, k: 0.013, k2: 0.01, yL: 0, yR: 0 };

  /* Colours the word moves through: blue, violet, pink, amber (brighter set for dark mode). */
  const PALETTE_LIGHT = ["#1772d0", "#7b5cff", "#e0457b", "#f08c2c"];
  const PALETTE_DARK = ["#62adf2", "#a98bff", "#ff7aa8", "#ffb35c"];

  /* Letter strokes in a box 1 unit tall; x grows right, y grows down. */
  const arc = (cx, cy, rx, ry, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
  const GLYPHS = {
    U: { width: 0.74, strokes: [[[0, 0], [0, 0.62], ...arc(0.37, 0.62, 0.37, 0.38, Math.PI, 0, 24).slice(1, -1), [0.74, 0.62], [0.74, 0]]] },
    N: { width: 0.76, strokes: [[[0, 1], [0, 0]], [[0, 0], [0.76, 1]], [[0.76, 1], [0.76, 0]]] },
    C: { width: 0.8, strokes: [arc(0.44, 0.5, 0.44, 0.5, -0.78, -Math.PI * 2 + 0.78, 40)] }
  };
  const GAP = 0.36;

  function hexToRgb(value, fallback) {
    const m = /^#?([0-9a-f]{6})$/i.exec((value || "").trim());
    if (!m) return fallback;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a))})`;
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const clamp01 = (t) => Math.max(0, Math.min(1, t));

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const muted = hexToRgb(cs.getPropertyValue("--muted"), base);
    accent = hexToRgb(cs.getPropertyValue("--link"), accent);
    base = muted.map((c, i) => Math.round(c * 0.6 + accent[i] * 0.4)); // slate tinted toward the link blue
    const bg = hexToRgb(cs.getPropertyValue("--bg"), [255, 255, 255]);
    const dark = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] < 128;
    palette = (dark ? PALETTE_DARK : PALETTE_LIGHT).map((c) => hexToRgb(c, accent));
  }
  function wordColor(x, now) { // a gradient across the word that drifts back and forth slowly
    const u = (x - word.left) / Math.max(1, word.right - word.left);
    const v = u * 0.8 + (still.matches ? 0 : now / 7000);
    const t = 1 - Math.abs((((v % 2) + 2) % 2) - 1); // 0 → 1 → 0, so neighbouring colours only ever blend with each other
    const k = t * (palette.length - 1), i = Math.min(palette.length - 2, Math.floor(k));
    return mix(palette[i], palette[i + 1], k - i);
  }

  /* Walk a polyline at even spacing. */
  function resample(points, step) {
    const out = [];
    let carry = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, y1] = points[i], [x2, y2] = points[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (!len) continue;
      for (let d = carry; d <= len; d += step) out.push([x1 + ((x2 - x1) * d) / len, y1 + ((y2 - y1) * d) / len]);
      carry = step - ((len - carry) % step);
      if (carry >= step - 1e-6) carry = 0;
    }
    const end = points[points.length - 1], prev = out[out.length - 1];
    if (!prev || Math.hypot(prev[0] - end[0], prev[1] - end[1]) > step * 0.4) out.push([end[0], end[1]]);
    return out;
  }

  /* Where the word forms and where the ribbon runs. Desktop: the word beside the name, right-aligned
     with the photo, the ribbon along the name's line. Phones: the word above the photo, the ribbon
     across the photo. */
  function layout() {
    const box = canvas.getBoundingClientRect();
    const rel = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }; };
    const name = rel(host.querySelector("h1")), photo = rel(host.querySelector(".photo"));
    const units = WORD.split("").reduce((s, ch) => s + GLYPHS[ch].width, 0) + GAP * (WORD.length - 1);
    const narrow = matchMedia("(max-width: 600px)").matches;
    let cap, x, y;
    if (!name || !photo) { cap = Math.min(70, (w * 0.5) / units); x = (w - cap * units) / 2; y = h * 0.15; }
    else if (narrow) { cap = Math.min(40, (w * 0.5) / units); x = (w - cap * units) / 2; y = photo.y - cap - 20; }
    else { cap = name.h * 1.2; x = photo.x + photo.w - cap * units; y = name.y + name.h / 2 - cap / 2; }
    word = { left: x, right: x + cap * units, cap };

    wave = narrow
      ? { dx: 12, gap: 8, amp: 12, k: (Math.PI * 2) / 300, k2: (Math.PI * 2) / 420,
          yL: photo ? photo.y - 8 : h * 0.1, yR: photo ? photo.y - 40 : h * 0.06 }
      : { dx: 14, gap: 10, amp: 18, k: (Math.PI * 2) / 480, k2: (Math.PI * 2) / 640,
          yL: name ? name.y + name.h * 0.7 : h * 0.3, yR: name ? name.y + name.h * 0.25 : h * 0.2 };
    rows = narrow ? 5 : 6;
    cols = Math.ceil(w / wave.dx) + 1;

    /* the letters, as targets and the links between them */
    const targets = [], links = [];
    for (const ch of WORD) {
      const g = GLYPHS[ch];
      for (const stroke of g.strokes) {
        const pts = resample(stroke.map(([px, py]) => [x + px * cap, y + py * cap]), cap * 0.16);
        pts.forEach(([px, py], i) => {
          if (i > 0) links.push([targets.length - 1, targets.length]);
          targets.push({ x: px, y: py, end: i === 0 || i === pts.length - 1 });
        });
      }
      x += (g.width + GAP) * cap;
    }

    /* the ribbon: rows × cols dots, which never leave it */
    nodes = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) nodes.push({ r, c, x: 0, y: 0, fade: 0, g: 0 });
    /* the letters: dots that lift off the ribbon from places spread along it */
    const pool = nodes.filter((n) => n.c * wave.dx > w * 0.16 && n.c * wave.dx < w * 0.96);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    letters = targets.map((t, i) => ({
      from: pool[i % pool.length], to: t, x: 0, y: 0, p: 0, g: 0,
      delay: Math.random() * 0.35, phase: Math.random() * Math.PI * 2,
      size: t.end ? Math.min(2.6, word.cap * 0.045) : 1.3
    }));
    wordLinks = links;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    w = r.width; h = r.height;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    readColors();
    layout();
    draw(performance.now());
  }

  const fadeX = (x) => clamp01(x / (w * 0.14)) * clamp01((w - x) / (w * 0.14));
  function wavePos(r, c, t) {
    const x0 = c * wave.dx;
    const yc = wave.yL + (wave.yR - wave.yL) * (x0 / w);
    const pinch = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(x0 * wave.k2 + t * 0.35)); // the ribbon narrows and widens as it twists
    const offset = (r - (rows - 1) / 2) * wave.gap * pinch;
    return [x0 + 2.5 * Math.sin(t * 0.5 + r * 0.9 + c * 0.2), yc + wave.amp * Math.sin(x0 * wave.k + t * 0.6 + r * 0.22) + offset];
  }
  function glowAt(x, y, now, inWord) {
    let g = 0;
    if (pointer) { const d = Math.hypot(x - pointer.x, y - pointer.y); if (d < 140) g = (1 - d / 140) * 0.8; }
    if (inWord && form > 0.95 && !still.matches) { // a soft light crossing the word every few seconds
      const cycle = ((now - formedAt) / 3200) % 1;
      const band = word.left - 80 + (word.right - word.left + 160) * cycle;
      g = Math.max(g, Math.exp(-(((x - band) / 55) ** 2)));
    }
    return g;
  }

  function draw(now) {
    const dt = Math.min(64, now - last); last = now;
    const moving = !still.matches;
    const before = form;
    if (!moving) form = target;
    else form = target > form ? Math.min(target, form + dt / 1000) : Math.max(target, form - dt / 1300);
    if (before <= 0.95 && form > 0.95) formedAt = now;
    const t = moving ? now / 1000 : 0;

    for (const n of nodes) {
      [n.x, n.y] = wavePos(n.r, n.c, t);
      n.fade = fadeX(n.x);
      n.g = glowAt(n.x, n.y, now, false);
    }
    for (const L of letters) {
      L.p = ease(clamp01((form - L.delay) / 0.65));
      const s = t + L.phase, breathe = 0.8 * L.p;
      L.x = L.from.x + (L.to.x - L.from.x) * L.p + Math.sin(s) * breathe;
      L.y = L.from.y + (L.to.y - L.from.y) * L.p + Math.cos(s * 1.3) * breathe;
      L.g = glowAt(L.x, L.y, now, L.p > 0.9);
    }

    ctx.clearRect(0, 0, w, h);
    const dim = 1 - 0.35 * form;
    const at = (r, c) => nodes[r * cols + c];
    const strand = (a, b, strength) => {
      const alpha = strength * Math.min(a.fade, b.fade) * dim;
      if (alpha < 0.004) return;
      const g = (a.g + b.g) / 2;
      ctx.strokeStyle = g > 0.02 ? rgba(accent, alpha * (1 + 2 * g)) : rgba(base, alpha);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    };
    ctx.lineWidth = 0.8;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) strand(at(r, c), at(r, c + 1), 0.48);
    ctx.lineWidth = 0.6;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) {
      strand(at(r, c), at(r + 1, c), 0.14);
      if (c < cols - 1) strand(at(r, c), at(r + 1, c + 1), 0.08);
    }

    ctx.lineWidth = 1.3;
    for (const [i, j] of wordLinks) {
      const a = letters[i], b = letters[j], p = Math.min(a.p, b.p);
      if (p < 0.01) continue;
      ctx.strokeStyle = rgba(wordColor((a.x + b.x) / 2, now), p * p * p * (0.7 + 0.3 * (a.g + b.g) / 2)); // faint while the dots travel
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    for (const n of nodes) {
      if (n.fade < 0.01) continue;
      ctx.fillStyle = n.g > 0.02 ? rgba(accent, (0.45 + 0.4 * n.g) * n.fade * dim) : rgba(base, 0.5 * n.fade * dim);
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r === Math.floor(rows / 2) ? 1.3 : 1.05, 0, Math.PI * 2); ctx.fill();
    }
    for (const L of letters) {
      if (L.p < 0.01) continue;
      const tint = wordColor(L.x, now), color = mix(base, tint, L.p);
      if (L.to.end) {
        ctx.fillStyle = rgba(tint, (0.12 + 0.15 * L.g) * L.p);
        ctx.beginPath(); ctx.arc(L.x, L.y, L.size * 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = rgba(color, (0.4 + 0.55 * Math.max(L.g, L.p)) * Math.max(L.p, L.from.fade));
      ctx.beginPath(); ctx.arc(L.x, L.y, 1.1 + (L.size - 1.1) * L.p, 0, Math.PI * 2); ctx.fill();
    }
  }

  function frame(now) { draw(now); raf = requestAnimationFrame(frame); }
  function start() { if (!raf && onScreen && !still.matches && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  function setTarget(v) { target = v; if (raf) return; draw(performance.now()); }

  host.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") setTarget(1); });
  host.addEventListener("pointerleave", (e) => { pointer = null; if (e.pointerType !== "touch") setTarget(0); });
  host.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    pointer = e.pointerType === "touch" ? null : { x: e.clientX - r.left, y: e.clientY - r.top };
    if (!raf) draw(performance.now());
  });
  host.addEventListener("pointerdown", (e) => { // phones: a tap shows the word for a few seconds
    if (e.pointerType !== "touch") return;
    clearTimeout(touchTimer);
    setTarget(1);
    touchTimer = setTimeout(() => setTarget(0), 4000);
  });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; onScreen ? start() : stop(); }).observe(host);
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  still.addEventListener("change", () => { stop(); start(); draw(performance.now()); });
  scheme.addEventListener("change", () => { readColors(); draw(performance.now()); });
  host.classList.add("has-mark");
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);

  resize();
  start();
})();
