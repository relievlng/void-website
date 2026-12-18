/*
 * Void particle logo: the logo as a small black hole.
 *
 * - A faint accretion disk of dots slowly orbits the logo.
 * - On load, dots spiral in out of that disk and settle into a sharp, evenly
 *   stippled logo (sampled from the full-size logo image).
 * - While idle, a few dots at a time get pulled into the centre, vanish, and
 *   spiral back in from the disk, so the logo keeps "breathing".
 * - The mouse is a small gravity well: nearby dots are pulled towards it and
 *   swirl around it, then spring back when it leaves.
 * - The whole thing tilts a little in 3D and follows the mouse.
 *
 * Usage (plain JS):
 *   import { mountParticleLogo } from './particle-logo.js';
 *   const stop = mountParticleLogo(document.querySelector('.hero-logo-wrap'), { src: '/logo.png' });
 *
 * Usage (React):
 *   const ref = useRef(null);
 *   useEffect(() => mountParticleLogo(ref.current, { src: '/logo.png' }), []);
 *   return <div className="hero-logo-wrap" ref={ref} />;
 *
 * The container sets the size (for example 460x460). The canvas fills it and is
 * rendered at devicePixelRatio, so it is never stretched or blurry.
 */

const DEFAULTS = {
  src: '/logo.png',       // use the full-size logo (372x512), not the 81x112 mark
  fill: 0.72,             // share of the box the logo takes up (the disk needs room)
  gap: 3,                 // CSS px between sampled dots: smaller = denser
  dotSize: [0.55, 1.05],  // CSS px radius range
  color: [255, 255, 255],
  tint: [190, 160, 255],  // some dots pick up the Void purple
  tintShare: 0.14,
  diskDots: 750,          // dots in the orbiting disk, 0 to turn it off
  diskColor: [170, 135, 255],
  diskTilt: -0.32,        // radians, the disk's slant
  diskFlatten: 0.3,       // how flat the disk looks (1 = circle)
  assembleMs: 2200,       // how long the spiral-in takes
  spin: 1,                // spiral direction, 1 or -1
  drainPerSecond: 0.006,  // share of logo dots pulled into the void each second
  tilt: 0.28,             // max 3D tilt in radians
  wellRadius: 70,         // CSS px reach of the mouse's pull
  wellPull: 0.55,
  wellSwirl: 0.9,
  respectReducedMotion: true, // people who turned motion off get a still logo
};

const easeOut = (u) => 1 - Math.pow(1 - u, 3);
const easeIn = (u) => u * u * u;
const TAU = Math.PI * 2;

export function mountParticleLogo(container, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const reduced = o.respectReducedMotion &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1;
  let logoR = 100;        // rough radius of the logo, sets the disk size
  let dots = [];          // logo dots
  let disk = [];          // accretion disk dots
  let img = null;
  let raf = 0, running = false, last = 0;
  const mouse = { x: -1e4, y: -1e4, inside: false, tx: 0, ty: 0, rx: 0, ry: 0 };

  // Soft round dot sprites: one drawImage per dot.
  function makeSprite(rgb) {
    const s = 16, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, `rgba(${rgb},1)`);
    grad.addColorStop(0.55, `rgba(${rgb},1)`);
    grad.addColorStop(0.75, `rgba(${rgb},0.35)`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    return c;
  }
  const sprites = [o.color, o.tint, o.diskColor].map((c) => makeSprite(c.join(',')));

  function resize() {
    const r = container.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (img) build();
  }

  // Sample the logo into dot targets, in CSS px, centred on (0, 0).
  function sample() {
    const scale = Math.min((W * o.fill) / img.width, (H * o.fill) / img.height);
    const lw = Math.round(img.width * scale), lh = Math.round(img.height * scale);
    const off = document.createElement('canvas');
    off.width = lw; off.height = lh;
    const g = off.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, lw, lh);
    const data = g.getImageData(0, 0, lw, lh).data;
    const alphaAt = (x, y) => {
      x |= 0; y |= 0;
      return x < 0 || y < 0 || x >= lw || y >= lh ? 0 : data[(y * lw + x) * 4 + 3];
    };
    const pts = [], gap = o.gap;
    // Staggered (hex) grid: an even fill with no visible rows.
    for (let y = 0, row = 0; y < lh; y += gap * 0.866, row++) {
      for (let x = (row % 2) * gap * 0.5; x < lw; x += gap) {
        const jx = x + (Math.random() - 0.5) * gap * 0.5;
        const jy = y + (Math.random() - 0.5) * gap * 0.5;
        if (alphaAt(jx, jy) < 110) continue;
        // Edge dots are drawn a touch brighter so thin strokes stay readable.
        const edge = alphaAt(jx - gap, jy) < 110 || alphaAt(jx + gap, jy) < 110 ||
          alphaAt(jx, jy - gap) < 110 || alphaAt(jx, jy + gap) < 110;
        pts.push({ x: jx - lw / 2, y: jy - lh / 2, edge });
      }
    }
    logoR = Math.max(lw, lh) / 2;
    return pts;
  }

  // Send a logo dot out to the disk's outer edge and spiral it back home.
  function spawnIn(d, now, delay) {
    d.phase = 'in';
    d.t0 = now + delay;
    d.dur = o.assembleMs * (0.55 + Math.random() * 0.45);
    d.r0 = logoR * (1.25 + Math.random() * 0.55);
    // Start 1.5 to 2.5 turns back along the spiral, in the disk's flattened plane.
    d.turns = o.spin * (Math.PI * 3 + Math.random() * Math.PI * 2);
  }

  function build() {
    const now = performance.now();
    dots = sample().map((p) => {
      const d = {
        hx: p.x, hy: p.y,
        hr: Math.hypot(p.x, p.y), ha: Math.atan2(p.y, p.x),
        hz: (Math.random() - 0.5) * 16,       // a little depth so the tilt reads as 3D
        ox: 0, oy: 0, vx: 0, vy: 0,           // mouse-well offset, springs back to 0
        r: o.dotSize[0] + Math.random() * (o.dotSize[1] - o.dotSize[0]) + (p.edge ? 0.15 : 0),
        a: p.edge ? 1 : 0.6 + Math.random() * 0.35,
        tw: Math.random() * TAU,
        sprite: Math.random() < o.tintShare ? 1 : 0,
      };
      if (reduced) d.phase = 'home';
      else spawnIn(d, now, Math.random() * o.assembleMs * 0.45);
      return d;
    });
    disk = [];
    for (let i = 0; i < o.diskDots; i++) disk.push(newDiskDot(true));
  }

  function newDiskDot(anywhere) {
    // Denser near the inner edge, like a real accretion disk.
    const u = Math.random();
    const r = logoR * (anywhere ? 0.75 + Math.pow(u, 1.8) * 0.95 : 1.6 + Math.random() * 0.1);
    return {
      r, a: Math.random() * TAU,
      size: 0.4 + Math.random() * 0.8,
      alpha: 0.25 + Math.random() * 0.55,
      fall: 0.4 + Math.random() * 0.8,  // how fast it drifts inwards
      born: anywhere ? -1e9 : performance.now(),
    };
  }

  // Position of a logo dot before the 3D rotation, in CSS px from the centre.
  function logoPos(d, now) {
    if (d.phase === 'home') return [d.hx, d.hy, d.hz, 1];
    if (d.phase === 'in') {
      const u = Math.max(0, Math.min(1, (now - d.t0) / d.dur));
      if (u >= 1) { d.phase = 'home'; return [d.hx, d.hy, d.hz, 1]; }
      const e = easeOut(u);
      const r = d.r0 + (d.hr - d.r0) * e;
      const ang = d.ha + d.turns * (1 - e);
      // Starts flat in the disk's plane, opens up into the logo as it lands.
      const flat = o.diskFlatten + (1 - o.diskFlatten) * e;
      let x = Math.cos(ang) * r, y = Math.sin(ang) * r * flat;
      const k = o.diskTilt * (1 - e), c = Math.cos(k), s = Math.sin(k);
      [x, y] = [x * c - y * s, x * s + y * c];
      return [x, y, d.hz * e, Math.min(1, u * 4)];
    }
    // 'out': pulled into the centre, spinning faster as it falls.
    const u = Math.min(1, (now - d.t0) / d.dur);
    if (u >= 1) { spawnIn(d, now, 200 + Math.random() * 1200); return [0, 0, 0, 0]; }
    const e = easeIn(u);
    const r = d.hr * (1 - e);
    const ang = d.ha - o.spin * e * Math.PI * 2.5;
    return [Math.cos(ang) * r, Math.sin(ang) * r, d.hz * (1 - e), 1 - e];
  }

  function draw(now, dt) {
    // Ease the 3D rotation towards the mouse, with a slow idle sway.
    const idleY = Math.sin(now / 2600) * o.tilt * 0.45;
    const idleX = Math.sin(now / 3400) * o.tilt * 0.18;
    const ty = mouse.inside ? mouse.tx * o.tilt : idleY;
    const tx = mouse.inside ? -mouse.ty * o.tilt * 0.6 : idleX;
    mouse.ry += (ty - mouse.ry) * Math.min(1, 0.06 * dt);
    mouse.rx += (tx - mouse.rx) * Math.min(1, 0.06 * dt);
    const cy = Math.cos(mouse.ry), sy = Math.sin(mouse.ry);
    const cx = Math.cos(mouse.rx), sx = Math.sin(mouse.rx);
    const persp = 650;
    const ox = W / 2, oy = H / 2;
    const project = (x, y, z) => {
      const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
      const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
      const s = persp / (persp + z2);
      return [ox + x1 * s, oy + y2 * s, s];
    };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // The void: a dark core with a violet rim, breathing slowly.
    const breathe = 1 + Math.sin(now / 1800) * 0.04;
    const R = logoR * 1.9 * breathe;
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, R);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.28, 'rgba(10,4,24,0.4)');
    g.addColorStop(0.42, 'rgba(120,80,230,0.13)');
    g.addColorStop(0.6, 'rgba(90,55,200,0.06)');
    g.addColorStop(1, 'rgba(60,30,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Accretion disk: Keplerian orbits (inner dots move faster), slowly falling in.
    const dc = Math.cos(o.diskTilt), ds = Math.sin(o.diskTilt);
    const front = [];
    for (let i = 0; i < disk.length; i++) {
      const p = disk[i];
      if (!reduced) {
        p.a += o.spin * 0.012 * dt * Math.pow(logoR / p.r, 1.5);
        p.r -= 0.05 * p.fall * dt;
        if (p.r < logoR * 0.55) { disk[i] = newDiskDot(false); continue; }
      }
      const fadeIn = Math.min(1, (now - p.born) / 900);
      const fadeOut = Math.min(1, (p.r - logoR * 0.55) / (logoR * 0.25), (logoR * 1.75 - p.r) / (logoR * 0.35));
      const lx = Math.cos(p.a) * p.r, ly = Math.sin(p.a) * p.r * o.diskFlatten;
      const x = lx * dc - ly * ds, y = lx * ds + ly * dc;
      const near = Math.sin(p.a) > 0; // the near half sits in front of the logo
      const [px, py, s] = project(x, y, -Math.sin(p.a) * p.r * 0.35);
      const alpha = p.alpha * fadeIn * fadeOut * (near ? 1 : 0.55);
      if (alpha < 0.02) continue;
      if (near) { front.push(px, py, p.size * s, alpha); continue; }
      const r = p.size * s * 1.45;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprites[2], px - r, py - r, r * 2, r * 2);
    }

    // Logo dots.
    const drainChance = reduced ? 0 : o.drainPerSecond * (dt / 60);
    const mx = mouse.x - ox, my = mouse.y - oy;
    const wr = o.wellRadius, wr2 = wr * wr;
    const damp = Math.pow(0.86, dt);
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      if (d.phase === 'home' && Math.random() < drainChance) {
        d.phase = 'out'; d.t0 = now; d.dur = 900 + Math.random() * 900;
      }
      const [bx, by, bz, fade] = logoPos(d, now);
      if (fade <= 0) continue;

      // Mouse gravity well: pull towards the cursor plus a swirl around it,
      // with a spring pulling each dot back to where it belongs.
      if (!reduced) {
        let fx = -d.ox * 0.05, fy = -d.oy * 0.05;
        if (mouse.inside) {
          const dx = mx - (bx + d.ox), dy = my - (by + d.oy);
          const d2 = dx * dx + dy * dy;
          if (d2 < wr2 && d2 > 1) {
            const dist = Math.sqrt(d2), f = 1 - dist / wr;
            const pull = dist > 10 ? o.wellPull * f : 0;
            fx += (dx / dist) * pull - (dy / dist) * o.wellSwirl * f * o.spin;
            fy += (dy / dist) * pull + (dx / dist) * o.wellSwirl * f * o.spin;
          }
        }
        d.vx = (d.vx + fx * dt) * damp;
        d.vy = (d.vy + fy * dt) * damp;
        d.ox += d.vx * dt; d.oy += d.vy * dt;
      }

      const [px, py, s] = project(bx + d.ox, by + d.oy, bz);
      const twinkle = reduced ? 1 : 0.8 + 0.2 * Math.sin(now / 700 + d.tw);
      const alpha = d.a * twinkle * fade;
      if (alpha < 0.02) continue;
      const r = d.r * s * 1.45;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprites[d.sprite], px - r, py - r, r * 2, r * 2);
    }

    // Near half of the disk, over the logo.
    for (let i = 0; i < front.length; i += 4) {
      const r = front[i + 2] * 1.45;
      ctx.globalAlpha = front[i + 3];
      ctx.drawImage(sprites[2], front[i] - r, front[i + 1] - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // dt in 60fps frames, capped so a throttled tab doesn't jump or blow up.
    const dt = Math.min(3, (now - (last || now)) / 16.667);
    last = now;
    draw(now, dt);
  }

  function play() {
    if (running) return;
    if (reduced) { draw(performance.now(), 0); return; }
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function pause() { running = false; cancelAnimationFrame(raf); }

  function onMove(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = e.clientX - r.left;
    mouse.y = e.clientY - r.top;
    mouse.tx = Math.max(-1, Math.min(1, (mouse.x / r.width) * 2 - 1));
    mouse.ty = Math.max(-1, Math.min(1, (mouse.y / r.height) * 2 - 1));
    // Track a little outside the canvas so the tilt starts early.
    mouse.inside = mouse.x > -r.width * 0.25 && mouse.x < r.width * 1.25 &&
      mouse.y > -r.height * 0.25 && mouse.y < r.height * 1.25;
  }
  function onLeave() { mouse.inside = false; }

  const ro = new ResizeObserver(() => { resize(); if (reduced && img) draw(performance.now(), 0); });
  const io = new IntersectionObserver(([entry]) => {
    if (img) (entry.isIntersecting ? play() : pause());
  }, { threshold: 0.05 });

  const image = new Image();
  image.decoding = 'async';
  image.onload = () => { img = image; resize(); io.observe(container); };
  image.src = o.src;

  resize();
  ro.observe(container);
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);

  return function destroy() {
    pause();
    ro.disconnect();
    io.disconnect();
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    canvas.remove();
  };
}
