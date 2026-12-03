// 12-second launch reel, ported verbatim from dsh-theme-horo (MIT).
// It reads pixels from the artwork for the wolf silhouette, so the image is
// passed in as a data URI to keep the canvas untainted.
    export async function createIntroScene(canvas, HOLO_SRC) {

// 画面与声音共用的时间点（秒）。改这里，两边同步变化。
const FPS = 30;
// capture-only tail: the shipped launch animation stays exactly 12 s,
// the extra seconds exist purely for footage in the trailer.
const CAPTURE_TAIL = (typeof location !== 'undefined' && location.hash.indexOf('videocap=tail') !== -1) ? 5.0 : 0;
const DURATION = 12 + CAPTURE_TAIL;

const CUES = {
  ignite: 0.8,            // 黑暗中，闭着的眼睑先透出红光
  open: [1.15, 1.95],     // 缓缓睁眼（先半睁，再完全睁开）
  blinks: CAPTURE_TAIL > 0 ? [2.45, 2.92, 12.5, 13.9, 15.2, 16.4] : [2.45, 2.92],   // 两次眨眼
  blinkDur: 0.2,
  glance: [3.25, 3.6],    // 视线移向左边——那里有什么东西
  pullback: [3.4, 6.1],   // 镜头在黑暗中后拉
  wolfRim: [3.75, 5.15],  // 狼影的轮廓从背脊到吻部被红光描出
  wolfEye: 4.85,          // 狼影的眼睛亮起
  howl: [5.2, 7.0],       // 狼嚎
  glanceBack: [5.7, 6.05],
  wink: 6.35,             // 赫萝眨一只眼（与原图一致）
  reveal: [6.55, 7.95],   // 光从双眸处炸开，照亮整张画
  settle: [6.55, 8.9],    // 镜头回到全景
  title: 7.9,             // DEEPSEEK 解码出现
  harness: 8.45,
  rein: [8.55, 9.25],     // 一根“缰绳”线拉出来
  boot: [9.05, 9.45, 9.85],
  progress: [9.9, 10.45],
  ready: 10.5,            // 就绪：眼中闪光、狼影眼睛一闪
  tagline: 10.75,
  fadeOut: [11.3 + CAPTURE_TAIL, 12 + CAPTURE_TAIL],    // 只淡出声音，画面停住
};

// 眨眼曲线：0=睁开，1=闭合；闭得快、睁得慢
function blink(t, t0, dur) {
  const u = (t - t0) / dur;
  if (u <= 0 || u >= 1) return 0;
  return u < 0.38 ? Math.sin((u / 0.38) * Math.PI / 2) : Math.cos(((u - 0.38) / 0.62) * Math.PI / 2) ** 2;
}

const BOOT_LINES = [
  { text: 'wolf.awaken()', ok: 'ok' },
  { text: 'claude.code()', ok: 'ok' },
  { text: 'context', ok: 'ready' },
];


const C = CUES;
  const W = 1920, H = 1080;
const main = canvas;
const ctx = main.getContext('2d');
const mk = (w = W, h = H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// ───────── 工具 ─────────
const clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b);
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (a, b, t) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const ease = (u) => (u = clamp(u), u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const easeOut = (u) => 1 - Math.pow(1 - clamp(u), 3);
const bump = (t, t0, rise, fall) => t < t0 ? 0 : t < t0 + rise ? smooth(t0, t0 + rise, t) : 1 - smooth(t0 + rise, t0 + rise + fall, t);
const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// 平滑噪声（用于火光闪烁）
const vnoise = (x, s = 0) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash(i, s), hash(i + 1, s), u); };

// ───────── 素材 ─────────
const img = new Image();
img.src = HOLO_SRC;
await img.decode();

// 狼影遮罩：原图中暗红色（与狼影同色）的像素
const wolfMask = mk(), wolfRim = mk(), wolfFill = mk();
{
  const raw = mk(), rc = raw.getContext('2d', { willReadFrequently: true });
  rc.drawImage(img, 0, 0);
  const d = rc.getImageData(0, 0, W, H), p = d.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = p[i], g = p[i + 1], b = p[i + 2];
    const on = x < 1500 && r > 95 && r < 200 && g < 125 && b < 125 && r - g > 35 && Math.abs(g - b) < 32;
    p[i] = p[i + 1] = p[i + 2] = 255; p[i + 3] = on ? 255 : 0;
  }
  rc.putImageData(d, 0, 0);
  // 去掉 JPEG 噪点：模糊后再二值化
  const mc = wolfMask.getContext('2d', { willReadFrequently: true });
  mc.filter = 'blur(1.5px)'; mc.drawImage(raw, 0, 0); mc.filter = 'none';
  const m = mc.getImageData(0, 0, W, H), q = m.data;
  for (let i = 3; i < q.length; i += 4) q[i] = q[i] > 120 ? 255 : 0;
  mc.putImageData(m, 0, 0);

  const tint = (blur, color) => {
    const t = mk(), tc = t.getContext('2d');
    tc.filter = `blur(${blur}px)`; tc.drawImage(wolfMask, 0, 0); tc.filter = 'none';
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = color; tc.fillRect(0, 0, W, H);
    return t;
  };
  const rc2 = wolfRim.getContext('2d');
  rc2.globalCompositeOperation = 'lighter';
  rc2.drawImage(tint(18, 'rgb(150,10,18)'), 0, 0);
  rc2.drawImage(tint(5, 'rgb(255,60,36)'), 0, 0);
  rc2.drawImage(tint(1.2, 'rgb(255,150,90)'), 0, 0);
  rc2.globalCompositeOperation = 'destination-out';
  rc2.globalAlpha = .88; rc2.drawImage(wolfMask, 0, 0); rc2.globalAlpha = 1;
  // 狼影被赫萝挡住的那一侧，轮廓慢慢隐去
  const fade = rc2.createLinearGradient(1370, 0, 1490, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  rc2.fillStyle = fade; rc2.fillRect(1370, 0, W - 1370, H);

  const fc = wolfFill.getContext('2d');
  fc.drawImage(wolfMask, 0, 0);
  fc.globalCompositeOperation = 'source-in'; fc.fillStyle = 'rgb(34,6,8)'; fc.fillRect(0, 0, W, H);
  fc.globalCompositeOperation = 'destination-out'; fc.fillStyle = fade; fc.fillRect(1370, 0, W - 1370, H);
}

// 胶片颗粒
const grains = [0, 1, 2, 3].map((k) => {
  const g = mk(960, 540), gc = g.getContext('2d'), d = gc.createImageData(960, 540);
  for (let i = 0; i < d.data.length; i += 4) { const v = hash(i, k + 7) * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  gc.putImageData(d, 0, 0); return g;
});

const eyeC = mk(), tmp = mk(), tmp2 = mk();
const ec = eyeC.getContext('2d'), tc = tmp.getContext('2d'), t2 = tmp2.getContext('2d');

// ───────── 场景几何（原图坐标）─────────
const EYE_L = { cx: 1534, cy: 555, w: 30, hu: 24, hl: 22, rot: -0.10, ix: 10, iy: 1, rx: 18.5, ry: 23 };
const EYE_R = { cx: 1655, cy: 536, w: 30, hu: 23, hl: 21, rot: -0.16, ix: 6, iy: 2, rx: 18, ry: 22 };
const EYES_MID = { x: 1595, y: 546 };
const WOLF_EYE = { cx: 862, cy: 352, w: 17, hu: 6, hl: 5, rot: -0.22, ix: 0, iy: 0, rx: 9, ry: 7, wolf: true };
const MUZZLE = { x: 628, y: 432, dir: -2.78 };
const GLINT = { x: 1546, y: 546 };

// ───────── 镜头 ─────────
function camera(t) {
  const A = { z: 2.75, x: 1596, y: 548 }, B = { z: 1.2, x: 1010, y: 500 }, F = { z: 1, x: 960, y: 540 };
  let z, x, y;
  if (t < C.pullback[0]) { z = A.z + .15 * t / C.pullback[0]; x = A.x; y = A.y; }
  else if (t < C.settle[0]) {
    const u = ease((t - C.pullback[0]) / (C.pullback[1] - C.pullback[0]));
    z = Math.exp(lerp(Math.log(A.z + .15), Math.log(B.z), u)); x = lerp(A.x, B.x, u); y = lerp(A.y, B.y, u);
  } else if (t < C.settle[1]) {
    const u = ease((t - C.settle[0]) / (C.settle[1] - C.settle[0]));
    z = lerp(B.z, F.z, u); x = lerp(B.x, F.x, u); y = lerp(B.y, F.y, u);
  } else { z = F.z + .014 * (t - C.settle[1]) / (DURATION - C.settle[1]); x = F.x; y = F.y; }
  // 狼嚎时轻微震颤
  const sh = bump(t, C.howl[0], .25, 1.4) * 1.6;
  x += (vnoise(t * 22, 1) - .5) * sh; y += (vnoise(t * 22, 2) - .5) * sh;
  return { z, x, y };
}
const applyCam = (c, cam) => c.setTransform(cam.z, 0, 0, cam.z, W / 2 - cam.x * cam.z, H / 2 - cam.y * cam.z);
const toScreen = (cam, p) => ({ x: (p.x - cam.x) * cam.z + W / 2, y: (p.y - cam.y) * cam.z + H / 2 });

// ───────── 眼睛 ─────────
function almond(c, e, o) {
  const uy = lerp(-e.hu * .35, -e.hu * 1.36, o), ly = lerp(-e.hu * .3, e.hl * 1.32, o);
  c.beginPath();
  c.moveTo(-e.w, 0);
  c.bezierCurveTo(-e.w * .5, uy, e.w * .45, uy, e.w, -e.hu * .08);
  c.bezierCurveTo(e.w * .45, ly, -e.w * .5, ly, -e.w, 0);
  c.closePath();
}
function upperLid(c, e, o) {
  const uy = lerp(-e.hu * .35, -e.hu * 1.36, o);
  c.beginPath(); c.moveTo(-e.w * 1.05, .5); c.bezierCurveTo(-e.w * .5, uy, e.w * .45, uy, e.w * 1.05, -e.hu * .1);
}
function drawEye(c, e, o, I, gx, dil = 0) {
  if (I <= 0.001) return;
  c.save(); c.translate(e.cx, e.cy); c.rotate(e.rot);
  if (o > .02) {
    c.save(); almond(c, e, o); c.clip();
    c.fillStyle = `rgba(255,50,35,${.09 * I})`; c.fillRect(-e.w * 1.2, -e.hu * 2, e.w * 2.4, e.hu * 4);
    const x = e.ix + gx, y = e.iy;
    const g = c.createRadialGradient(x, y + e.ry * .12, 0, x, y, e.ry);
    if (e.wolf) {
      g.addColorStop(0, `rgba(255,230,160,${I})`); g.addColorStop(.45, `rgba(255,120,40,${I})`);
      g.addColorStop(1, `rgba(150,10,0,${.6 * I})`);
    } else {
      g.addColorStop(0, `rgba(255,150,110,${I})`); g.addColorStop(.3, `rgba(250,64,48,${I})`);
      g.addColorStop(.62, `rgba(224,22,32,${I})`); g.addColorStop(.9, `rgba(110,0,10,${.9 * I})`);
      g.addColorStop(1, `rgba(40,0,0,0)`);
    }
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, e.rx, e.ry, 0, 0, Math.PI * 2); c.fill();
    if (!e.wolf) {
      c.strokeStyle = `rgba(255,170,110,${.35 * I})`; c.lineWidth = 1.6;
      c.beginPath(); c.ellipse(x, y + 1, e.rx * .62, e.ry * .62, 0, 0, Math.PI * 2); c.stroke();
    }
    // 竖瞳——狼的眼睛
    c.fillStyle = `rgba(22,0,0,${.88 * Math.min(1, I * 1.4)})`;
    c.beginPath(); c.ellipse(x, y + 1, (e.wolf ? 1.6 : 3.4) + dil, e.wolf ? 6 : 14, 0, 0, Math.PI * 2); c.fill();
    // 上眼睑投下的阴影
    const sg = c.createLinearGradient(0, -e.hu * 1.1, 0, -e.hu * .1);
    sg.addColorStop(0, `rgba(20,0,0,${.5 * I})`); sg.addColorStop(1, 'rgba(20,0,0,0)');
    c.fillStyle = sg; c.fillRect(-e.w * 1.2, -e.hu * 1.5, e.w * 2.4, e.hu * 1.4);
    if (!e.wolf) {
      c.fillStyle = `rgba(255,250,240,${.95 * I})`;
      c.beginPath(); c.arc(x + 2, y - 10, 3.3, 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgba(255,220,200,${.6 * I})`;
      c.beginPath(); c.arc(x - 6, y + 12, 1.7, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  // 眼睑线：闭眼时像一道余烬
  upperLid(c, e, o);
  c.lineCap = 'round';
  c.strokeStyle = `rgba(255,${e.wolf ? 120 : 64},44,${(.3 + .55 * (1 - o)) * I})`;
  c.lineWidth = e.wolf ? 1.6 : 2.8; c.stroke();
  c.restore();
}

function eyeState(t) {
  const ign = smooth(C.ignite, C.ignite + .6, t);
  const flick = .88 + .24 * vnoise(t * 9, 3) * (1 - smooth(C.open[1], C.open[1] + .6, t));
  const howlBoost = 1 + .22 * bump(t, C.howl[0], .3, 1.2);
  const I = ign * flick * howlBoost;
  let o = .5 * smooth(C.open[0], C.open[0] + .4, t) + .5 * smooth(C.open[1] - .3, C.open[1], t);
  for (const b of C.blinks) o *= 1 - blink(t, b, C.blinkDur);
  const wink = smooth(C.wink, C.wink + .11, t);
  const oL = o * (1 - .1 * bump(t, C.wink, .11, .5));
  const oR = o * (1 - wink);
  const gx = -9 * ease((t - C.glance[0]) / (C.glance[1] - C.glance[0])) + 9 * ease((t - C.glanceBack[0]) / (C.glanceBack[1] - C.glanceBack[0]));
  return { I, oL, oR, gx, dil: 1.4 * bump(t, C.howl[0], .4, 1.2) };
}

// ───────── 粒子 ─────────
const EMBERS = Array.from({ length: 70 }, (_, i) => ({ x: hash(i, 11) * W, y: hash(i, 12) * H, v: 30 + hash(i, 13) * 70,
  s: .8 + hash(i, 14) * 2.4, ph: hash(i, 15) * 6.28, f: .4 + hash(i, 16), a: .3 + .7 * hash(i, 17) }));
const MOTES = Array.from({ length: 110 }, (_, i) => ({ x: hash(i, 21) * W, y: hash(i, 22) * H, v: 8 + hash(i, 23) * 26,
  s: .8 + hash(i, 24) * 2.6, ph: hash(i, 25) * 6.28, f: .2 + hash(i, 26) * .6, a: .25 + .75 * hash(i, 27) }));
function particles(c, list, t, alpha, color, drift) {
  if (alpha <= .002) return;
  c.save(); c.globalCompositeOperation = 'lighter';
  for (const p of list) {
    const y = ((p.y - p.v * t) % (H + 80) + H + 80) % (H + 80) - 40;
    const x = p.x + Math.sin(t * p.f + p.ph) * drift + t * 6;
    const tw = .55 + .45 * Math.sin(t * (2 + p.f * 3) + p.ph * 3);
    const a = alpha * p.a * tw;
    const g = c.createRadialGradient(x, y, 0, x, y, p.s * 4);
    g.addColorStop(0, color(a)); g.addColorStop(.25, color(a * .5)); g.addColorStop(1, color(0));
    c.fillStyle = g; c.fillRect(x - p.s * 4, y - p.s * 4, p.s * 8, p.s * 8);
  }
  c.restore();
}

// ───────── 标题 ─────────
const SCRAMBLE = '#%&$@01<>/\\ΛΞΣ▚▞░▒';
function title(c, t) {
  if (t < C.title) return;
  const X = 146;
  c.save();
  c.textBaseline = 'alphabetic';
  // CLAUDE：逐字解码
  c.font = '600 108px Bahnschrift';
  const word = 'CLAUDE', sp = 7;
  let x = X - 4;
  for (let i = 0; i < word.length; i++) {
    const tr = C.title + .065 * i, a = smooth(tr, tr + .12, t);
    const resolved = t > tr + .3;
    const ch = resolved ? word[i] : SCRAMBLE[Math.floor(hash(i, Math.floor(t * FPS)) * SCRAMBLE.length)];
    const wch = c.measureText(word[i]).width;
    if (a > 0) {
      c.globalAlpha = a * (resolved ? 1 : .55 + .45 * hash(i, Math.floor(t * FPS) + 99));
      c.fillStyle = resolved ? '#5a2425' : '#c4352c';
      const cw = c.measureText(ch).width;
      c.fillText(ch, x + (wch - cw) / 2, 770 + (1 - a) * 16);
    }
    x += wch + sp;
  }
  // CODE：字距收拢
  const u = smooth(C.harness, C.harness + .7, t);
  if (u > 0) {
    c.font = '300 40px Bahnschrift'; c.fillStyle = '#8f4c4c'; c.globalAlpha = u;
    let hx = X; const hs = lerp(40, 20, easeOut(u));
    for (const ch of 'CODE') { c.fillText(ch, hx, 826); hx += c.measureText(ch).width + hs; }
  }
  // 缰绳：一根线拉出来，线头是一颗红点
  const r = easeOut((t - C.rein[0]) / (C.rein[1] - C.rein[0]));
  const LEN = 476;
  if (t > C.rein[0]) {
    c.globalAlpha = 1;
    c.strokeStyle = 'rgba(143,76,76,.75)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(X, 852); c.lineTo(X + LEN * r, 852); c.stroke();
    const pulse = .75 + .25 * Math.sin((t - C.rein[1]) * 4.2) * smooth(C.rein[1], C.rein[1] + .3, t);
    const glow = 1 + 1.8 * bump(t, C.ready, .06, .6);
    c.shadowColor = 'rgba(230,40,30,.9)'; c.shadowBlur = 14 * glow;
    c.fillStyle = `rgba(214,44,34,${pulse})`;
    c.beginPath(); c.arc(X + LEN * r, 852, 4.5, 0, Math.PI * 2); c.fill();
    c.shadowBlur = 0;
  }
  // 启动日志
  c.font = '19px Consolas';
  BOOT_LINES.forEach((ln, k) => {
    const t0 = C.boot[k]; if (t < t0) return;
    const y = 900 + k * 32, full = '› ' + ln.text;
    const n = Math.min(full.length, Math.floor((t - t0) * 48));
    c.globalAlpha = .9; c.fillStyle = '#8f4c4c';
    c.fillText(full.slice(0, n), X, y);
    const typed = n >= full.length, tEnd = t0 + full.length / 48;
    const active = !typed || (k === BOOT_LINES.length - 1 && t < C.ready);
    if (!typed || (active && k < BOOT_LINES.length - 1)) {
      if (Math.floor(t * 4) % 2 === 0 || !typed) { c.fillStyle = '#c4352c'; c.fillRect(X + c.measureText(full.slice(0, n)).width + 3, y - 15, 10, 18); }
    }
    if (k < BOOT_LINES.length - 1) {
      if (t > tEnd + .08) {
        const tw = c.measureText(full).width, okw = c.measureText(ln.ok).width;
        const dots = Math.max(0, Math.floor((LEN - tw - okw - 24) / c.measureText('·').width));
        const shown = Math.min(dots, Math.floor((t - tEnd - .08) * 160));
        c.fillStyle = 'rgba(143,76,76,.45)'; c.fillText(' ' + '·'.repeat(shown), X + tw, y);
        if (shown >= dots) { c.fillStyle = '#b3302a'; c.font = 'bold 19px Consolas'; c.fillText(ln.ok, X + LEN - okw, y); c.font = '19px Consolas'; }
      }
    } else if (typed) {
      const bx = X + 120, bw = 250, p = ease((t - C.progress[0]) / (C.progress[1] - C.progress[0]));
      c.strokeStyle = 'rgba(143,76,76,.6)'; c.lineWidth = 1; c.strokeRect(bx + .5, y - 13.5, bw, 13);
      const segs = 20, seg = (bw - 4) / segs;
      for (let s = 0; s < segs * p; s++) {
        c.fillStyle = s < Math.floor(segs * p) ? '#a63a33' : 'rgba(166,58,51,.5)';
        c.fillRect(bx + 3 + s * seg, y - 11, seg - 2, 9);
      }
      if (t > C.ready) {
        const okw = (c.font = 'bold 19px Consolas', c.measureText(ln.ok).width);
        c.globalAlpha = .9 * smooth(C.ready, C.ready + .1, t);
        c.fillStyle = '#c4352c'; c.fillText(ln.ok, X + LEN - okw, y);
      }
    }
  });
  // 标语已按要求移除（tagline 时间点保留，不影响其它节拍）
  c.restore();
}

function star(c, x, y, s, rot, a) {
  c.save(); c.translate(x, y); c.rotate(rot); c.globalCompositeOperation = 'lighter';
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, s * 1.1);
  halo.addColorStop(0, `rgba(255,255,255,${a * .8})`); halo.addColorStop(.25, `rgba(255,200,180,${a * .25})`); halo.addColorStop(1, 'rgba(255,160,140,0)');
  c.fillStyle = halo; c.fillRect(-s * 1.2, -s * 1.2, s * 2.4, s * 2.4);
  c.fillStyle = `rgba(255,255,255,${a})`;
  for (let k = 0; k < 2; k++) {
    c.beginPath(); c.moveTo(0, -s); c.lineTo(s * .07, 0); c.lineTo(0, s); c.lineTo(-s * .07, 0); c.closePath(); c.fill();
    c.rotate(Math.PI / 2);
  }
  c.restore();
}

// ───────── 一帧 ─────────
function render(t) {
  t = Number.isFinite(t) ? Math.max(0, t) : 0
  const cam = camera(t), es = eyeState(t);
  const mid = toScreen(cam, EYES_MID);
  const rv = clamp((t - C.reveal[0]) / (C.reveal[1] - C.reveal[0]));
  const dark = t < C.reveal[1] + .1;   // 是否还需要画黑暗中的东西
  const eyeFade = 1 - smooth(C.reveal[0] + .1, C.reveal[0] + 1.2, t);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);

  if (dark) {
    // 眸光映在脸上的一点微光
    const spill = .26 * es.I * Math.max(es.oL, es.oR * .8) * eyeFade;
    if (spill > .003) {
      tc.setTransform(1, 0, 0, 1, 0, 0); tc.globalCompositeOperation = 'source-over'; tc.clearRect(0, 0, W, H);
      applyCam(tc, cam); tc.drawImage(img, 0, 0); tc.setTransform(1, 0, 0, 1, 0, 0);
      tc.globalCompositeOperation = 'multiply'; tc.fillStyle = 'rgb(255,60,48)'; tc.fillRect(0, 0, W, H);
      tc.globalCompositeOperation = 'destination-in';
      const R = 150 * cam.z, g = tc.createRadialGradient(mid.x, mid.y + 10 * cam.z, 0, mid.x, mid.y + 10 * cam.z, R);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.5, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      tc.fillStyle = g; tc.fillRect(0, 0, W, H);
      tc.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = spill; ctx.drawImage(tmp, 0, 0); ctx.globalAlpha = 1;
    }

    // 狼影：红色轮廓从背脊一路描到吻部
    if (t > C.wolfRim[0]) {
      const front = lerp(1520, 520, easeOut((t - C.wolfRim[0]) / (C.wolfRim[1] - C.wolfRim[0])));
      const fl = .82 + .18 * vnoise(t * 7, 5) + .35 * bump(t, C.howl[0], .2, 1.3);
      t2.setTransform(1, 0, 0, 1, 0, 0); t2.globalCompositeOperation = 'source-over'; t2.clearRect(0, 0, W, H);
      t2.drawImage(wolfFill, 0, 0);
      t2.globalCompositeOperation = 'lighter'; t2.globalAlpha = clamp(fl); t2.drawImage(wolfRim, 0, 0);
      t2.globalAlpha = 1;
      // 描边的“火线”前沿更亮
      t2.globalCompositeOperation = 'source-over';
      const band = t2.createLinearGradient(front - 70, 0, front + 120, 0);
      band.addColorStop(0, 'rgba(0,0,0,0)'); band.addColorStop(.35, 'rgba(0,0,0,1)'); band.addColorStop(1, 'rgba(0,0,0,1)');
      t2.globalCompositeOperation = 'destination-in'; t2.fillStyle = band; t2.fillRect(0, 0, W, H);
      t2.globalCompositeOperation = 'source-over';
      applyCam(ctx, cam); ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(tmp2, 0, 0);
      const hot = 1 - smooth(C.wolfRim[1] - .1, C.wolfRim[1] + .3, t);
      if (hot > 0) {
        const hg = ctx.createRadialGradient(front, 300, 0, front, 300, 420);
        hg.addColorStop(0, `rgba(255,120,60,${.10 * hot})`); hg.addColorStop(1, 'rgba(255,60,30,0)');
        ctx.fillStyle = hg; ctx.fillRect(front - 420, -120, 840, 840);
      }
      // 狼嚎的声波
      ctx.lineCap = 'round';
      for (let k = 0; k < 6; k++) {
        const age = t - (C.howl[0] + k * .3); if (age <= 0 || age > 1.7) continue;
        const r = 40 + age * 300, a = Math.pow(1 - age / 1.7, 1.6) * .8 * (1 - rv);
        ctx.strokeStyle = `rgba(255,70,45,${a})`; ctx.lineWidth = 3.2 - age;
        ctx.shadowColor = 'rgba(255,40,30,.8)'; ctx.shadowBlur = 12 * cam.z;
        ctx.beginPath(); ctx.arc(MUZZLE.x, MUZZLE.y, r, MUZZLE.dir - .42, MUZZLE.dir + .42); ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    }
  }

  // 揭幕：光从双眸处向外漫开
  if (t > C.reveal[0]) {
    const R = 2700 * Math.pow(ease(rv), 1.15), edge = 90 + 560 * rv;
    tc.setTransform(1, 0, 0, 1, 0, 0); tc.globalCompositeOperation = 'source-over'; tc.clearRect(0, 0, W, H);
    applyCam(tc, cam); tc.drawImage(img, 0, 0); tc.setTransform(1, 0, 0, 1, 0, 0);
    if (rv < 1) {
      tc.globalCompositeOperation = 'destination-in';
      const g = tc.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, R + edge);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(R / (R + edge), 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      tc.fillStyle = g; tc.fillRect(0, 0, W, H);
      tc.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(tmp, 0, 0);
    if (rv < 1) {
      // 光的前沿：一圈暖金色
      ctx.globalCompositeOperation = 'screen';
      const r0 = Math.max(0, R - 60), g = ctx.createRadialGradient(mid.x, mid.y, r0, mid.x, mid.y, R + edge * 1.1);
      g.addColorStop(0, 'rgba(255,190,120,0)'); g.addColorStop(.55, `rgba(255,176,100,${.55 * (1 - rv)})`); g.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    // 闪光与曝光回落
    const flash = bump(t, C.reveal[0], .06, .7);
    const expo = .28 * Math.pow(rv, 2) * (1 - smooth(C.reveal[1] - .3, C.settle[1], t));
    ctx.globalCompositeOperation = 'screen';
    if (flash > 0) {
      const g = ctx.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, 700);
      g.addColorStop(0, `rgba(255,240,220,${.85 * flash})`); g.addColorStop(.3, `rgba(255,170,110,${.35 * flash})`); g.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (expo > 0) { ctx.fillStyle = `rgba(255,214,170,${expo})`; ctx.fillRect(0, 0, W, H); }
    ctx.globalCompositeOperation = 'source-over';
  }

  // 双眸（以及狼影的眼睛），带辉光
  if (eyeFade > 0) {
    ec.setTransform(1, 0, 0, 1, 0, 0); ec.clearRect(0, 0, W, H);
    applyCam(ec, cam);
    drawEye(ec, EYE_L, es.oL, es.I, es.gx, es.dil);
    drawEye(ec, EYE_R, es.oR, es.I, es.gx, es.dil);
    const wI = smooth(C.wolfEye, C.wolfEye + .25, t) * (.85 + .15 * vnoise(t * 8, 9)) * (1 + .3 * bump(t, C.howl[0], .2, 1));
    const wO = smooth(C.wolfEye, C.wolfEye + .2, t) * (1 - blink(t, 6.05, .2));
    drawEye(ec, WOLF_EYE, wO, wI, 0);
    ec.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const s = cam.z / 2.75 * .6 + .4;
    ctx.globalAlpha = eyeFade; ctx.drawImage(eyeC, 0, 0);
    ctx.filter = `blur(${7 * s}px)`; ctx.globalAlpha = .9 * eyeFade; ctx.drawImage(eyeC, 0, 0);
    ctx.filter = `blur(${26 * s}px)`; ctx.globalAlpha = .75 * eyeFade; ctx.drawImage(eyeC, 0, 0);
    ctx.filter = `blur(${70 * s}px)`; ctx.globalAlpha = .55 * eyeFade; ctx.drawImage(eyeC, 0, 0);
    ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // 黑暗中飘起的火星，亮起来后是麦田的金色微尘
  particles(ctx, EMBERS, t, .8 * smooth(1.2, 2.6, t) * (1 - smooth(C.reveal[0], C.reveal[0] + .8, t)),
    (a) => `rgba(255,${80 + 40 * a | 0},40,${a})`, 30);
  particles(ctx, MOTES, t, .5 * smooth(C.reveal[0] + .3, C.reveal[1] + .6, t), (a) => `rgba(255,236,190,${a})`, 40);

  // 就绪：眼中一闪，狼影的眼睛也回应一下
  const rd = bump(t, C.ready, .1, 1.0);
  if (rd > 0) {
    const gp = toScreen(cam, GLINT);
    star(ctx, gp.x, gp.y, 64 * rd * cam.z, .3 + (t - C.ready) * 1.2, rd);
    const wp = toScreen(cam, { x: WOLF_EYE.cx, y: WOLF_EYE.cy });
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(wp.x, wp.y, 0, wp.x, wp.y, 60 * cam.z);
    g.addColorStop(0, `rgba(255,120,80,${.75 * rd})`); g.addColorStop(.2, `rgba(230,50,40,${.35 * rd})`); g.addColorStop(1, 'rgba(200,30,30,0)');
    ctx.fillStyle = g; ctx.fillRect(wp.x - 70, wp.y - 70, 140, 140);
    ctx.globalCompositeOperation = 'source-over';
  }

  title(ctx, t);

  // 暗角
  const lit = smooth(C.reveal[0], C.reveal[1], t);
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, H * 1.05);
  const vr = lerp(0, 60, lit) | 0, vgc = lerp(0, 18, lit) | 0, vb = lerp(0, 14, lit) | 0;
  vg.addColorStop(0, `rgba(${vr},${vgc},${vb},0)`); vg.addColorStop(1, `rgba(${vr},${vgc},${vb},${lerp(.85, .16, lit)})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

  // 颗粒
  const gi = ((Math.floor(t * FPS) % 4) + 4) % 4;
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = .07;
  ctx.drawImage(grains[gi], (gi * 37) % 50 - 50, (gi * 53) % 50 - 50, W + 100, H + 100);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .022 * (1 - lit);
  ctx.drawImage(grains[(gi + 1) % 4], 0, 0, W, H);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

  // 开头从全黑淡入（颗粒也是）
  const fin = smooth(0, .5, t);
  if (fin < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - fin})`; ctx.fillRect(0, 0, W, H); }
}

      await document.fonts.load('600 108px Bahnschrift');
      await document.fonts.load('19px Consolas');
      await document.fonts.load('300 22px "Microsoft YaHei"');
      render(0);
      if (typeof window !== 'undefined' && location.hash.indexOf('videocap') !== -1) {
        window.__horoCapture = { seek: (t) => render(t), duration: DURATION };
      }
      return { seek: render, duration: DURATION };

    }
