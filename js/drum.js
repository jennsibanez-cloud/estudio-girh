// El "tambor" del limnígrafo: trazo de hidrograma que se dibuja con el tiempo.
const NS = 'http://www.w3.org/2000/svg';
const W = 1000, H = 80, BASE = 70;
const el = {};
let st = { kind: 'idle' };
let timer = null;

export const Drum = {
  onTick: null,
  init(root) {
    el.root = root;
    el.svg = root.querySelector('svg');
    el.marks = root.querySelector('.marks');
    el.pen = root.querySelector('.pen');
    el.read = root.querySelector('.drumread');
    Drum.idle();
  },
  idle() {
    reset();
    el.root.classList.add('idle');
    mk('M0 68 C80 68 110 64 150 56 S210 18 260 16 S330 50 380 54 S430 60 470 50 S540 12 600 10 S680 44 740 52 S820 60 860 56 S940 62 1000 64', 'tr');
    st = { kind: 'idle' };
  },
  // Simulacro: un único trazo que representa el tiempo total.
  sim(totalSec, onEnd) {
    reset();
    mk(SIM_PATH, 'ghost', false);
    const p = mk(SIM_PATH, 'tr');
    st = { kind: 'sim', total: totalSec, start: Date.now(), path: p, onEnd, ended: false };
    el.pen.hidden = false;
    run();
  },
  // Práctica: un pico por pregunta.
  practice(n) {
    reset();
    const w = W / n;
    const paths = [];
    for (let i = 0; i < n; i++) {
      const d = peak(i, w);
      mk(d, 'ghost', false);
      paths.push(mk(d, 'tr'));
    }
    st = { kind: 'prac', n, paths, cur: -1, frac: new Array(n).fill(0), frozen: true, start: 0, nominal: 60 };
  },
  question(i) {
    if (st.kind !== 'prac') return;
    Drum.freeze();
    st.cur = i; st.start = Date.now(); st.frozen = false;
    el.pen.hidden = false;
    run();
  },
  freeze() {
    if (st.kind !== 'prac' || st.cur < 0 || st.frozen) return;
    tick();
    st.frozen = true;
    stopTimer();
  },
  mark(i, resultado) {
    if (st.kind !== 'prac') return;
    const m = document.createElement('i');
    m.className = 'mk ' + resultado;
    m.style.left = ((i + 0.5) / st.n * 100) + '%';
    el.marks.append(m);
  },
  stop() { stopTimer(); },
  // Tiempo restante (s) en simulacro
  remaining() { return st.kind === 'sim' ? Math.max(0, st.total - (Date.now() - st.start) / 1000) : null; },
};

const SIM_PATH = 'M0 68 C60 68 90 64 130 54 S190 22 240 20 S300 48 350 52 S410 58 450 48 S520 16 570 14 S640 44 700 52 S790 62 840 58 S930 64 1000 66';

function peak(i, w) {
  const x0 = i * w, x1 = x0 + w;
  const hgt = 18 + ((i * 37 + 11) % 41); // altura pseudoaleatoria estable
  const py = BASE - hgt;
  const f = (v) => +v.toFixed(2);
  return `M${f(x0)} ${BASE} C${f(x0 + w * 0.3)} ${BASE} ${f(x0 + w * 0.2)} ${py} ${f(x0 + w * 0.5)} ${py} C${f(x0 + w * 0.8)} ${py} ${f(x0 + w * 0.7)} ${BASE} ${f(x1)} ${BASE}`;
}

function reset() {
  stopTimer();
  el.root.classList.remove('idle', 'alarm');
  el.svg.replaceChildren();
  el.marks.replaceChildren();
  el.pen.hidden = true;
  el.pen.classList.remove('alarm');
  el.read.textContent = '';
  if (Drum.onTick) Drum.onTick('');
}

function mk(d, cls, norm = true) {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', cls);
  if (norm) {
    p.setAttribute('pathLength', '1');
    p.style.strokeDashoffset = '1';
  }
  el.svg.appendChild(p);
  return p;
}

function draw(path, real, alarm) {
  // tramo mínimo de tinta para que el trazo y la pluma se vean desde el primer segundo
  const minF = st.kind === 'sim' ? 0.03 : 0.08;
  const frac = Math.min(1, minF + real * (1 - minF));
  path.style.strokeDashoffset = String(1 - frac);
  path.classList.toggle('alarm', alarm);
  el.pen.classList.toggle('alarm', alarm);
  const len = path.getTotalLength();
  const pt = path.getPointAtLength(len * frac);
  el.pen.style.left = (pt.x / W * 100) + '%';
  el.pen.style.top = (pt.y / H * 100) + '%';
}

const mmss = (s) => {
  s = Math.max(0, Math.round(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

function tick() {
  const now = Date.now();
  if (st.kind === 'sim') {
    const el_s = (now - st.start) / 1000;
    const frac = Math.min(1, el_s / st.total);
    draw(st.path, frac, frac > 0.9);
    const txt = mmss(st.total - el_s);
    out(txt);
    if (frac >= 1 && !st.ended) {
      st.ended = true; stopTimer();
      if (st.onEnd) st.onEnd();
    }
  } else if (st.kind === 'prac' && st.cur >= 0 && !st.frozen) {
    const s = (now - st.start) / 1000;
    const frac = Math.min(1, s / st.nominal);
    st.frac[st.cur] = frac;
    draw(st.paths[st.cur], frac, frac > 0.9);
    out(mmss(s));
  }
}

function out(txt) {
  el.read.textContent = txt;
  if (Drum.onTick) Drum.onTick(txt);
}

function run() { stopTimer(); tick(); timer = setInterval(tick, 400); }
function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
