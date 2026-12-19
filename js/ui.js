// Utilidades de interfaz: creación de nodos, formato numérico, iconos, modales, avisos.
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

const NB = ' ';
// Punto decimal y miles con espacio: 12 500.25
export function fmt(n, d = 2) {
  if (n == null || Number.isNaN(Number(n))) return '–';
  const s = Math.abs(Number(n)).toFixed(d);
  const [i, f] = s.split('.');
  const ii = i.replace(/\B(?=(\d{3})+(?!\d))/g, NB);
  return (Number(n) < 0 && Number(s) !== 0 ? '−' : '') + ii + (f ? '.' + f : '');
}
export function fmtAuto(n) {
  if (n == null || Number.isNaN(Number(n))) return '–';
  const v = Number(n);
  const d = Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 10 ? 2 : 3;
  return fmt(+v.toFixed(d), 0 + (String(+v.toFixed(d)).split('.')[1] || '').length);
}
export function fmtPts(p) {
  if (p == null) return '';
  if (p === 0) return '0';
  return (p > 0 ? '+' : '') + fmt(p, Number.isInteger(p) ? 0 : 2);
}
export function pts(resultado) { return resultado === 'acierto' ? 1 : resultado === 'fallo' ? -0.33 : 0; }

const ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>',
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 3"><path d="M4 12h16"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M14 6l6 6-6 6"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4M6 5h12l-3 4 3 4H6"/></svg>',
};
export function icon(name, cls = '') {
  const s = document.createElement('span');
  s.className = 'ic ' + cls;
  s.style.display = 'inline-flex';
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name];
  return s;
}

let toastT = null;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 3200);
}

// ---- modales ----
let prevFocus = null;
export function modalOpen() { return !!document.getElementById('modal-root').firstElementChild; }
export function openModal(content, label, cls = '') {
  closeModal(false);
  prevFocus = document.activeElement;
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) closeModal(); } },
    h('div', { class: 'modal ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, content));
  document.getElementById('modal-root').append(back);
  const f = back.querySelector('button, [href], input, textarea');
  if (f) f.focus();
}
export function closeModal(restore = true) {
  const root = document.getElementById('modal-root');
  if (!root.firstElementChild) return false;
  root.replaceChildren();
  if (restore && prevFocus && prevFocus.focus) prevFocus.focus();
  return true;
}
export function confirmModal(titulo, texto, okLabel, cancelLabel) {
  return new Promise((resolve) => {
    const done = (v) => { closeModal(); resolve(v); };
    openModal(h('div', null,
      h('h2', null, titulo), h('p', null, texto),
      h('div', { class: 'linea' },
        h('button', { class: 'btn', type: 'button', onclick: () => done(false) }, cancelLabel),
        h('button', { class: 'btn primary', type: 'button', onclick: () => done(true) }, okLabel))), titulo);
    // Esc / clic fuera cierran sin confirmar
    const root = document.getElementById('modal-root');
    const obs = new MutationObserver(() => { if (!root.firstElementChild) { obs.disconnect(); resolve(false); } });
    obs.observe(root, { childList: true });
  });
}
export function zoomImage(src, alt) {
  openModal(h('img', { src, alt: alt || 'Imagen ampliada' }), 'Imagen ampliada', 'img');
}
