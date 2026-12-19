import { api, MOCK } from './api.js?v=7782536d45';
import { Drum } from './drum.js?v=7782536d45';
import { h, fmt, fmtAuto, fmtPts, pts, icon, toast, openModal, closeModal, modalOpen, confirmModal, zoomImage } from './ui.js?v=7782536d45';

const main = document.getElementById('main');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LETRAS = 'abcd';
const TIPOS = {
  encadenada: 'Encadenada', simple: 'Simple', ninguna_todas: 'Ninguna / todas', trampa: 'Trampa', respectivamente: 'Respectivamente',
  calculo: 'Cálculo', grafica: 'Gráfica', opciones_imagen: 'Opciones en imagen', imagen: 'Imagen', caso: 'Caso', ejercicio: 'Ejercicio',
};
const dataUrl = (p) => (p ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7#' + String(p).replace(/^\/+/, '') : '');

/* ------------------------------ estado ------------------------------ */
let temas = [];
let temasMap = {};
let S = null; // sesión activa (simulacro / práctica / repaso / ejercicio test)
let casoAbierto = true;
let token = 0;
const saved = (() => { try { return JSON.parse(localStorage.getItem('girh_sel') || '{}'); } catch { return {}; } })();
const sel = { temas: new Set(saved.temas || []), n: saved.n || 30, dur: saved.dur || 45, nuevas: Boolean(saved.nuevas) };
const saveSel = () => { try { localStorage.setItem('girh_sel', JSON.stringify({ temas: [...sel.temas], n: sel.n, dur: sel.dur, nuevas: sel.nuevas })); } catch { /* sin almacenamiento */ } };

async function loadTemas() {
  temas = (await api.temas()).filter((t) => t.activo !== false);
  temasMap = {}; temas.forEach((t) => { temasMap[t.id] = t.nombre; });
  [...sel.temas].forEach((id) => { if (!temasMap[id]) sel.temas.delete(id); });
}
const temaNombre = (id) => temasMap[id] || 'Temas ya evaluados';

/* ------------------------------ router ------------------------------ */
const VIEWS = { '': viewInicio, sesion: viewSesion, resultado: viewResultado, ejercicios: viewEjercicios, ejercicio: viewEjercicio, estadisticas: viewEstadisticas };

async function route() {
  const my = ++token;
  const [, name = '', arg] = location.hash.split('/');
  if (name !== 'sesion' && S && S.activa) { abandonar(); }
  if (name !== 'sesion') Drum.idle();
  closeModal(false);
  document.getElementById('nav').hidden = name === 'sesion';
  document.getElementById('salir').hidden = true;
  document.querySelectorAll('#nav a').forEach((a) => {
    if (a.dataset.r === name || (name === 'ejercicio' && a.dataset.r === 'ejercicios')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const v = VIEWS[name] || viewInicio;
  try {
    if (!temas.length) await loadTemas().catch(() => {});
    await v(decodeURIComponent(arg || ''), () => my === token);
  } catch (e) {
    if (my === token) mostrarError(e);
  }
  if (my === token) {
    const sesionActiva = !!(S && S.activa && (name === 'sesion' || (name === 'ejercicio' && S.modo === 'ejercicio')));
    document.getElementById('salir').hidden = !sesionActiva;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}
function mostrarError(e) {
  main.replaceChildren(h('div', { class: 'msg err', role: 'alert' },
    h('h2', null, 'No se ha podido completar la operación'),
    h('p', null, String(e && e.message ? e.message : e)),
    h('div', { class: 'linea' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => route() }, 'Reintentar'),
      h('a', { class: 'btn', href: '#/' }, 'Inicio'))));
}
window.addEventListener('hashchange', route);
document.getElementById('salir').addEventListener('click', async () => {
  const ok = await confirmModal('Salir de la sesión', S && S.modo === 'simulacro' ? 'Si sales, el simulacro no se corregirá ni se guardará.' : 'Lo respondido hasta ahora ya está guardado.', 'Salir', 'Seguir');
  if (ok) { location.hash = '#/'; }
});

/* ------------------------------ inicio ------------------------------ */
async function viewInicio(_a, vivo) {
  // El contador del repaso cuenta en los mismos temas que usará la sesión (los marcados, o todos)
  const go = (label) => h('span', { class: 'go' }, label);
  const repasoLi = h('li', { class: 'modo' });
  let turno = 0;
  const pintarRepaso = async () => {
    const mio = ++turno;
    let pend = 0, total = 0;
    try { const r = await api.pendientes([...sel.temas]); pend = r.n || 0; total = r.total ?? pend; } catch { /* sin backend de repaso */ }
    if (!vivo() || mio !== turno) return;
    repasoLi.replaceChildren(pend > 0
      ? h('button', { type: 'button', onclick: () => iniciar('repaso') },
        h('span', { class: 't' }, 'Repaso de fallos ', h('span', { class: 'cnt' }, `(${pend} pendientes)`)), go('Repasar'),
        h('span', { class: 'd' }, 'Lo que fallaste o dejaste en blanco, con repetición espaciada.'))
      : h('div', null, h('span', { class: 't' }, 'Repaso de fallos'),
        h('span', { class: 'd' }, total > 0
          ? `Nada pendiente en los temas marcados; hay ${total} en otros temas. Desmárcalos o marca esos temas para repasarlos.`
          : 'Nada pendiente por ahora. Los fallos y blancos aparecerán aquí cuando toque repasarlos.')));
  };
  await pintarRepaso();
  if (!vivo()) return;

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Temas' });
  temas.forEach((t) => {
    chips.append(h('button', {
      class: 'chip', type: 'button', 'aria-pressed': sel.temas.has(t.id) ? 'true' : 'false',
      onclick: (e) => {
        const b = e.currentTarget;
        if (sel.temas.has(t.id)) sel.temas.delete(t.id); else sel.temas.add(t.id);
        b.setAttribute('aria-pressed', sel.temas.has(t.id) ? 'true' : 'false'); saveSel();
        pintarRepaso();
      },
    }, h('b', null, t.nombre), h('small', null, `${t.n_preguntas ?? 0} pregs.`)));
  });
  const inN = h('input', { id: 'f-n', type: 'number', min: 1, max: 200, value: sel.n, inputmode: 'numeric' });
  const inD = h('input', { id: 'f-d', type: 'number', min: 1, max: 240, value: sel.dur, inputmode: 'numeric' });
  const leer = () => {
    sel.n = Math.max(1, Math.min(200, parseInt(inN.value, 10) || 30));
    sel.dur = Math.max(1, Math.min(240, parseInt(inD.value, 10) || 45));
    saveSel();
  };
  inN.addEventListener('change', leer); inD.addEventListener('change', leer);

  const modos = h('ol', { class: 'modos' },
    h('li', { class: 'modo' }, h('button', { type: 'button', onclick: () => { leer(); iniciar('simulacro'); } },
      h('span', { class: 't' }, 'Simulacro de examen'), go('Empezar'),
      h('span', { class: 'd' }, 'Sin feedback, con reloj y corrección al final. Elige temas, preguntas y minutos en los ajustes.'))),
    h('li', { class: 'modo' }, h('button', { type: 'button', onclick: () => iniciar('practica') },
      h('span', { class: 't' }, 'Práctica por tema'), go('Empezar'),
      h('span', { class: 'd' }, 'Feedback completo tras cada respuesta, con los temas elegidos.'))),
    h('li', { class: 'modo' }, h('a', { href: '#/ejercicios' },
      h('span', { class: 't' }, 'Ejercicios'), go('Abrir'),
      h('span', { class: 'd' }, 'Problemas con pasos intermedios o en formato test.'))),
    repasoLi,
    h('li', { class: 'modo' }, h('a', { href: '#/estadisticas' },
      h('span', { class: 't' }, 'Estadísticas'), go('Ver'),
      h('span', { class: 'd' }, 'Nota por tema y tipo, y evolución de tus sesiones.'))));

  main.replaceChildren(
    h('section', { class: 'hero' }, h('h1', null, 'GIRH · Estudio'), h('p', null, 'Gestión Integrada de Recursos Hídricos. Tipo test, materia desde el 2 de noviembre.')),
    h('div', { class: 'home' }, modos,
      h('aside', { class: 'ajustes', 'aria-label': 'Ajustes' },
        h('div', { class: 'sec' }, h('h2', null, 'Temas'), chips,
          h('p', { class: 'hint' }, 'Sin ninguno marcado se usan todos los activos.'),
          h('label', { class: 'nuevas', for: 'f-nuevas' },
            h('input', { id: 'f-nuevas', type: 'checkbox', checked: sel.nuevas,
              onchange: (e) => { sel.nuevas = e.currentTarget.checked; saveSel(); } }),
            ' Solo preguntas que aún no he hecho'),
          h('p', { class: 'hint' }, 'Vale para práctica y simulacro. El repaso de fallos no cambia.')),
        h('div', { class: 'sec' }, h('h2', null, 'Simulacro'),
          h('div', { class: 'campos' },
            h('label', { class: 'campo', for: 'f-n' }, 'Preguntas', inN),
            h('label', { class: 'campo', for: 'f-d' }, 'Minutos', inD)),
          h('p', { class: 'hint' }, 'Por defecto 30 preguntas y 45 minutos. Práctica y repaso no usan el reloj.')))));
  if (MOCK) main.append(h('p', { class: 'hint' }, 'Modo de pruebas (?mock=1): datos de ejemplo, sin servidor.'));
}

async function iniciar(modo) {
  try {
    const body = { modo, temas: [...sel.temas], n: modo === 'simulacro' ? sel.n : modo === 'repaso' ? 50 : 20 };
    if (modo !== 'repaso' && sel.nuevas) body.solo_nuevas = true;
    if (modo === 'simulacro') body.duracion_min = sel.dur;
    const r = await api.sesion(body);
    if (!r.preguntas || !r.preguntas.length) { toast(modo === 'repaso' ? 'No hay fallos pendientes en los temas marcados.' : body.solo_nuevas ? 'Ya has hecho todas las preguntas de esos temas. Quita «Solo preguntas que aún no he hecho» o marca otros temas.' : 'No hay preguntas con esa selección.'); return; }
    S = nuevaSesion({ id: r.sesion_id, modo, dur: r.duracion_min || sel.dur, preguntas: r.preguntas, casos: r.casos || {} });
    location.hash = '#/sesion';
  } catch (e) { toast('Error: ' + e.message); }
}

function nuevaSesion(o) {
  return { ...o, i: 0, ans: o.preguntas.map(() => ({ r: null, blank: false, done: false, fb: null, t: 0, since: 0 })), dudosas: new Set(), activa: true, iniciada: false, result: null };
}

function abandonar() { if (S) S.activa = false; Drum.stop(); }

/* ------------------------------ pregunta ------------------------------ */
async function viewSesion() {
  if (!S || !S.activa) { location.hash = '#/'; return; }
  if (!S.iniciada) {
    S.iniciada = true;
    if (S.modo === 'simulacro') Drum.sim(S.dur * 60, () => entregar(true));
    else Drum.practice(S.preguntas.length);
  }
  viewPregunta();
}

function qtimeNode() {
  const s = h('span', { class: 'qt num', id: 'qtime', title: S.modo === 'simulacro' ? 'Tiempo restante' : 'Tiempo en esta pregunta' });
  return s;
}
Drum.onTick = (txt) => { const e = document.getElementById('qtime'); if (e) e.textContent = (S && S.modo === 'simulacro' ? 'Quedan ' : '') + txt; };

function casoNode(caso) {
  const d = h('details', { class: 'caso', open: casoAbierto ? true : null },
    h('summary', null, caso.titulo || 'Contexto del caso'),
    h('div', { class: 'cb' },
      caso.texto ? h('p', { style: 'white-space:pre-line;margin-top:10px' }, caso.texto) : null,
      caso.tabla ? tablaNode(caso.tabla) : null,
      caso.imagen ? zoomBtn(caso.imagen, 'Imagen del caso') : null));
  d.addEventListener('toggle', () => { casoAbierto = d.open; });
  return d;
}
function tablaNode(t) {
  return h('table', { class: 'tab' },
    t.cabecera && t.cabecera.length ? h('thead', null, h('tr', null, t.cabecera.map((c) => h('th', { scope: 'col' }, c)))) : null,
    h('tbody', null, (t.filas || []).map((f) => h('tr', null, f.map((c) => h('td', null, c))))));
}
function zoomBtn(path, alt) {
  const src = dataUrl(path);
  return h('button', { class: 'zoom', type: 'button', 'aria-label': alt + ' (clic para ampliar)', onclick: () => zoomImage(src, alt) },
    h('img', { src, alt, loading: 'lazy' }));
}

function buildOptions(q, pick) {
  const imgs = q.opciones_imagen && q.opciones_imagen.length;
  const cls = 'opts ' + (imgs ? 'imgs' : q.disposicion === 'fila' ? 'fila' : 'lista');
  const box = h('div', { class: cls, role: 'group', 'aria-label': 'Opciones de respuesta' });
  const textos = q.opciones || (imgs ? q.opciones_imagen.map(() => '') : []);
  textos.forEach((t, i) => {
    const k = h('span', { class: 'k', 'aria-hidden': 'true' }, LETRAS[i]);
    const ot = h('span', { class: 'ot' }, h('span', { class: 'sr' }, `Opción ${LETRAS[i]}. `), t);
    const b = h('button', { type: 'button', class: 'opt', 'data-i': i, onclick: pick ? () => pick(i) : null },
      imgs ? h('img', { src: dataUrl(q.opciones_imagen[i]), alt: `Opción ${LETRAS[i]}`, loading: 'lazy' }) : null,
      imgs ? h('span', { class: 'lrow' }, k, ot) : [k, ot]);
    if (!pick) b.tabIndex = -1;
    box.append(b);
  });
  return box;
}
function paint(box, resultado, elegida, correcta, animate) {
  box.classList.add('done');
  box.classList.toggle('blank', resultado === 'blanco');
  [...box.children].forEach((b, i) => {
    b.classList.remove('sel');
    b.setAttribute('aria-disabled', 'true');
    if (i === correcta) { b.classList.add('good'); b.querySelector('.ot').append(h('span', { class: 'sr' }, ' Correcta.')); }
    if (i === elegida && i !== correcta) { b.classList.add('bad'); b.querySelector('.ot').append(h('span', { class: 'sr' }, ' Tu respuesta, incorrecta.')); }
    if (animate && !REDUCED) b.classList.add('reveal');
  });
}

function viewPregunta(animar = false) {
  const q = S.preguntas[S.i];
  const a = S.ans[S.i];
  const sim = S.modo === 'simulacro';
  if (!a.since) { a.since = Date.now(); if (!sim && !a.done) Drum.question(S.i); }

  const art = h('article', { class: 'leer' });
  art.append(h('div', { class: 'meta' },
    h('span', null, h('b', null, q.tema ? temaNombre(q.tema) : (S.modo === 'ejercicio' ? 'Ejercicio' : ''))),
    h('span', null, `Pregunta ${S.i + 1} / ${S.preguntas.length}`),
    q.tipo ? h('span', null, TIPOS[q.tipo] || q.tipo) : null,
    qtimeNode()));
  const caso = q.caso_id && S.casos && S.casos[q.caso_id];
  if (caso) art.append(casoNode(caso));
  art.append(h('p', { class: 'enun' }, q.enunciado));
  if (q.imagen) art.append(zoomBtn(q.imagen, 'Imagen de la pregunta'));

  const pick = (i) => (sim ? elegirSim(i) : responder(i));
  const box = buildOptions(q, pick);
  art.append(box);
  art.append(h('p', { class: 'atajos' }, '1–4 o A, C, D responder · B en blanco · Espacio siguiente'));

  // estado previo
  if (sim && a.r != null) box.children[a.r].classList.add('sel');
  if (!sim && a.done) paint(box, a.fb.resultado, a.r, a.fb.correcta, animar);

  // formulario dudosa
  const dBtn = h('button', { class: 'btn', type: 'button', id: 'b-dud' }, 'Marcar como dudosa');
  const dOk = h('span', { class: 'ok-msg', hidden: true }, icon('check'), 'Marcada como dudosa');
  const area = h('textarea', { id: 'dud-txt', rows: 3, maxlength: 600, placeholder: 'Qué te ha parecido mal o ambiguo' });
  const dForm = h('form', { class: 'dform', hidden: true },
    h('label', { for: 'dud-txt' }, 'Comentario sobre esta pregunta'), area,
    h('div', { class: 'linea' },
      h('button', { class: 'btn primary small', type: 'submit' }, 'Enviar'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { dForm.hidden = true; dBtn.focus(); } }, 'Cancelar')));
  const marcada = () => { dBtn.hidden = true; dOk.hidden = false; dForm.hidden = true; };
  if (S.dudosas.has(q.id)) marcada();
  dBtn.addEventListener('click', () => { dForm.hidden = !dForm.hidden; if (!dForm.hidden) area.focus(); });
  dForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api.dudosa({ pregunta_id: q.id, comentario: area.value.trim() }); S.dudosas.add(q.id); marcada(); toast('Marcada como dudosa'); }
    catch (err) { toast('Error: ' + err.message); }
  });

  const blankBtn = h('button', { class: 'btn', type: 'button', id: 'b-blank', onclick: () => dejarBlanco() }, 'Dejar en blanco');
  if (!sim && a.done) blankBtn.hidden = true;
  const acc = h('div', { class: 'acciones' }, blankBtn, dBtn, dOk);

  if (sim) {
    acc.append(h('span', { class: 'push linea' },
      h('button', { class: 'btn', type: 'button', disabled: S.i === 0, onclick: () => ir(S.i - 1), 'aria-label': 'Pregunta anterior' }, 'Anterior'),
      h('button', { class: 'btn', type: 'button', disabled: S.i === S.preguntas.length - 1, onclick: () => ir(S.i + 1), 'aria-label': 'Pregunta siguiente' }, 'Siguiente')));
  }
  art.append(acc, dForm);

  if (!sim && a.done) {
    const fb = feedbackNode(q, a.fb, a.r);
    art.append(fb);
    const ultima = S.i === S.preguntas.length - 1;
    const siguiente = h('button', { class: 'btn primary', type: 'button', id: 'b-sig', onclick: () => siguiente_() },
      S.modo === 'ejercicio' ? 'Volver a ejercicios' : ultima ? 'Ver resultado' : 'Siguiente');
    art.append(h('div', { class: 'sig' }, siguiente,
      !ultima && S.modo !== 'ejercicio' ? h('button', { class: 'btn ghost', type: 'button', onclick: () => terminar() }, 'Terminar sesión') : null));
    if (animar) {
      setTimeout(() => { fb.scrollIntoView({ block: 'start', behavior: REDUCED ? 'auto' : 'smooth' }); siguiente.focus({ preventScroll: true }); }, 60);
    }
  } else if (!sim && S.modo !== 'ejercicio') {
    art.append(h('div', { class: 'sig' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => terminar() }, 'Terminar sesión')));
  }

  const parts = [art];
  if (sim) { parts.push(h('p', { class: 'leyenda' }, 'Tira inferior: relleno = respondida, discontinua = en blanco, vacía = sin ver.')); parts.push(tiraNode()); }
  main.replaceChildren(...parts);
  if (!animar) window.scrollTo({ top: 0, behavior: 'instant' });
  const t0 = document.getElementById('qtime');
  const mmss = (v) => { const s = Math.max(0, Math.round(v)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  if (t0) {
    if (sim) t0.textContent = 'Quedan ' + mmss(Drum.remaining() ?? 0);
    else if (a.done) t0.textContent = mmss(a.t);
  }
}

function tiraNode() {
  const nums = h('div', { class: 'nums', role: 'group', 'aria-label': 'Navegación entre preguntas' });
  S.preguntas.forEach((q, i) => {
    const a = S.ans[i];
    const estado = a.r != null ? 'respondida' : a.blank ? 'en blanco' : 'sin responder';
    nums.append(h('button', {
      type: 'button', class: (a.r != null ? 'resp ' : a.blank ? 'blank ' : '') + (i === S.i ? 'cur' : ''),
      'aria-label': `Pregunta ${i + 1}, ${estado}`, 'aria-current': i === S.i ? 'step' : null, onclick: () => ir(i),
    }, String(i + 1)));
  });
  const t = h('nav', { class: 'tira', 'aria-label': 'Preguntas del simulacro' }, nums,
    h('button', { class: 'btn primary', type: 'button', onclick: () => entregar(false) }, 'Entregar'));
  requestAnimationFrame(() => {
    const c = nums.querySelector('.cur');
    if (c) c.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'auto' });
    document.documentElement.style.setProperty('--tira-h', t.offsetHeight + 'px');
  });
  return t;
}
function refrescarTira() {
  const old = document.querySelector('.tira');
  if (old) old.replaceWith(tiraNode());
}

// --- simulacro ---
function acumular() { const a = S.ans[S.i]; if (a.since) { a.t += (Date.now() - a.since) / 1000; a.since = 0; } }
function ir(i) {
  if (!S || i < 0 || i >= S.preguntas.length) return;
  acumular(); S.i = i; viewPregunta();
}
function elegirSim(i) {
  const a = S.ans[S.i];
  a.r = a.r === i ? null : i; a.blank = false;
  document.querySelectorAll('.opts .opt').forEach((b, j) => b.classList.toggle('sel', a.r === j));
  refrescarTira();
}
function dejarBlanco() {
  if (S.modo === 'simulacro') {
    const a = S.ans[S.i]; a.r = null; a.blank = true;
    document.querySelectorAll('.opts .opt').forEach((b) => b.classList.remove('sel'));
    refrescarTira();
    if (S.i < S.preguntas.length - 1) ir(S.i + 1);
  } else { responder(null); }
}
async function entregar(auto) {
  if (!S || !S.activa || S.entregando) return;
  if (!auto) {
    const sin = S.ans.filter((a) => a.r == null).length;
    const ok = await confirmModal('Entregar el simulacro', sin ? `Tienes ${sin} pregunta${sin > 1 ? 's' : ''} sin responder (cuentan como blanco). ¿Entregar ahora?` : 'Has respondido todas. ¿Entregar ahora?', 'Entregar', 'Seguir');
    if (!ok) return;
  } else { closeModal(false); toast('Se acabó el tiempo: entregando.'); }
  S.entregando = true;
  acumular();
  try {
    const r = await api.corregir({
      sesion_id: S.id,
      respuestas: S.preguntas.map((q, i) => ({ pregunta_id: q.id, respuesta: S.ans[i].r, tiempo_s: +S.ans[i].t.toFixed(1) })),
    });
    Drum.stop(); S.activa = false; S.result = r; S.entregando = false;
    location.hash = '#/resultado';
  } catch (e) {
    S.entregando = false;
    toast('No se pudo entregar: ' + e.message + '. Reinténtalo.');
    if (auto) setTimeout(() => entregar(true), 4000);
  }
}

// --- práctica / repaso / ejercicio test ---
async function responder(resp) {
  const q = S.preguntas[S.i], a = S.ans[S.i];
  if (a.done || a.busy) return;
  a.busy = true;
  const t = +((Date.now() - a.since) / 1000).toFixed(1);
  try {
    const r = S.modo === 'ejercicio'
      ? await api.comprobar({ id: q.id, respuesta: resp })
      : await api.responder({ sesion_id: S.id, pregunta_id: q.id, respuesta: resp, tiempo_s: t });
    Drum.freeze(); Drum.mark(S.i, r.resultado);
    a.r = resp; a.done = true; a.fb = r; a.busy = false; a.t = t;
    viewPregunta(true);
  } catch (e) { a.busy = false; toast('Error: ' + e.message); }
}
function siguiente_() {
  if (S.modo === 'ejercicio') { location.hash = '#/ejercicios'; return; }
  if (S.i < S.preguntas.length - 1) { S.i++; viewPregunta(); } else terminar();
}
async function terminar() {
  if (!S) return;
  const hechas = S.preguntas.map((q, i) => ({ q, a: S.ans[i] })).filter((x) => x.a.done);
  if (!hechas.length) { location.hash = '#/'; return; }
  try {
    const resumen = await api.fin(S.id);
    S.result = { resumen, detalle: hechas.map(({ q, a }) => ({ pregunta_id: q.id, respuesta: a.r, ...a.fb })) };
    Drum.stop(); S.activa = false;
    location.hash = '#/resultado';
  } catch (e) { toast('Error: ' + e.message); }
}

/* ------------------------------ feedback ------------------------------ */
function feedbackNode(q, r, elegida) {
  const resultado = r.resultado;
  const puntos = typeof r.puntos === 'number' ? r.puntos : pts(resultado);
  const etiqueta = { acierto: 'Acierto', fallo: 'Fallo', blanco: 'En blanco' }[resultado] || resultado;
  const fb = h('div', { class: 'fb', id: 'fb', 'aria-live': 'polite' });
  fb.append(h('div', { class: 'res ' + resultado }, etiqueta, h('span', { class: 'pts' }, fmtPts(puntos) + (puntos === 1 ? ' punto' : ' puntos'))));

  if (r.ideas && r.ideas.length) {
    fb.append(h('h3', null, 'Las ideas, una a una'),
      h('table', { class: 'ideas' },
        h('thead', null, h('tr', null, h('th', null, 'Idea'), h('th', null, 'Texto'), h('th', null, ''), h('th', null, 'Por qué'))),
        h('tbody', null, r.ideas.map((id, i) => h('tr', null,
          h('td', { class: 'num' }, String(i + 1)), h('td', null, id.texto),
          h('td', null, h('span', { class: 'vf ' + (id.verdadera ? 'v' : 'f') }, id.verdadera ? 'Verdadera' : 'Falsa')),
          h('td', null, id.porque))))));
  }
  if (r.explicacion && r.explicacion.length) {
    fb.append(h('h3', null, 'Cada opción'));
    fb.append(h('ol', { class: 'ex' }, r.explicacion.map((t, i) => {
      const esC = i === r.correcta, esE = i === elegida;
      return h('li', { class: (esE ? 'elegida ' : '') + (esC ? 'correcta ' : '') + (esE && esC ? 'es-ok' : '') },
        h('span', { class: 'k', 'aria-hidden': 'true' }, LETRAS[i]),
        h('span', null,
          esE ? h('span', { class: 'etq ' + (esC ? 'bien' : 'mal') }, 'Tu respuesta') : null,
          esC && !esE ? h('span', { class: 'etq bien' }, 'Correcta') : null, t));
    })));
  }
  if (r.por_que_correcta) fb.append(h('h3', null, `Por qué la correcta es la ${LETRAS[r.correcta] || ''})`), h('p', null, r.por_que_correcta));
  if (r.contradiccion) fb.append(h('div', { class: 'contra' }, h('h3', null, 'Contradicción entre clase y diapositiva'), h('p', null, r.contradiccion)));
  if (r.fuente) fb.append(h('p', { class: 'fuente' }, 'Fuente: ' + r.fuente));
  return fb;
}

/* ------------------------------ resultado ------------------------------ */
async function viewResultado() {
  if (!S || !S.result) { location.hash = '#/'; return; }
  const { resumen: r, detalle } = S.result;
  const byId = {}; S.preguntas.forEach((q) => { byId[q.id] = q; });
  const nota = Number(r.nota) || 0;

  // escala 0-10 con marca
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 44'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  let inner = '<line x1="0" y1="18" x2="1000" y2="18" stroke="#1f2a52" stroke-width="2"/>';
  for (let i = 0; i <= 10; i++) {
    const x = Math.min(998, i * 100 + 1);
    inner += `<line x1="${x}" y1="${i % 5 === 0 ? 4 : 10}" x2="${x}" y2="18" stroke="#1f2a52" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    inner += `<text x="${x}" y="40" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-size="17" fill="#4a5878" text-anchor="${i === 0 ? 'start' : i === 10 ? 'end' : 'middle'}">${i}</text>`;
  }
  inner += `<rect x="0" y="14" width="${Math.min(1000, nota * 100)}" height="8" fill="${nota >= 5 ? '#2c7a5b' : '#c2323c'}"/>`;
  inner += `<line x1="${Math.min(998, nota * 100)}" y1="0" x2="${Math.min(998, nota * 100)}" y2="26" stroke="#1f2a52" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  inner += '<line x1="500" y1="10" x2="500" y2="26" stroke="#8a93a6" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>';
  svg.innerHTML = inner;

  const lista = h('ol', { class: 'lista-res' });
  detalle.forEach((d, i) => {
    const q = byId[d.pregunta_id];
    if (!q) return;
    const a = S.preguntas.indexOf(q);
    const box = buildOptions(q, null);
    paint(box, d.resultado, d.respuesta, d.correcta, false);
    const caso = q.caso_id && S.casos && S.casos[q.caso_id];
    const cuerpo = h('div', { class: 'cuerpo' },
      h('div', { class: 'meta' }, h('span', null, h('b', null, q.tema ? temaNombre(q.tema) : '')), q.tipo ? h('span', null, TIPOS[q.tipo] || q.tipo) : null),
      caso ? h('details', { class: 'caso' }, h('summary', null, caso.titulo || 'Contexto del caso'),
        h('div', { class: 'cb' }, caso.texto ? h('p', null, caso.texto) : null, caso.tabla ? tablaNode(caso.tabla) : null, caso.imagen ? zoomBtn(caso.imagen, 'Imagen del caso') : null)) : null,
      h('p', { class: 'enun' }, q.enunciado),
      q.imagen ? zoomBtn(q.imagen, 'Imagen de la pregunta') : null,
      box, feedbackNode(q, d, d.respuesta));
    const p = typeof d.puntos === 'number' ? d.puntos : pts(d.resultado);
    lista.append(h('li', null, h('details', { class: 'rq' },
      h('summary', null,
        h('span', { class: 'n' }, String(a + 1)),
        h('span', { class: 'mark ' + d.resultado, 'aria-label': d.resultado }, icon(d.resultado === 'acierto' ? 'check' : d.resultado === 'fallo' ? 'cross' : 'dash')),
        h('span', null, q.concepto || q.enunciado.slice(0, 110)),
        h('span', { class: 'pt' }, fmtPts(p))),
      cuerpo)));
  });

  main.replaceChildren(
    h('h1', { class: 'titulo' }, S.modo === 'simulacro' ? 'Resultado del simulacro' : S.modo === 'repaso' ? 'Resultado del repaso' : 'Resultado de la práctica'),
    h('p', { class: 'sub' }, `${r.n} pregunta${r.n === 1 ? '' : 's'}`),
    h('div', { class: 'res-top' },
      h('div', { class: 'nota num', 'aria-label': `Nota ${fmt(nota)} sobre 10` }, fmt(nota), h('small', null, 'sobre 10')),
      h('div', { class: 'escala' }, svg)),
    h('div', { class: 'desglose' },
      h('div', { class: 'a' }, h('b', null, fmt(r.aciertos, 0)), h('span', null, 'Aciertos')),
      h('div', { class: 'f' }, h('b', null, fmt(r.fallos, 0)), h('span', null, 'Fallos')),
      h('div', { class: 'b' }, h('b', null, fmt(r.blancos, 0)), h('span', null, 'Blancos')),
      h('div', null, h('b', null, fmt(r.puntos)), h('span', null, 'Puntos'))),
    h('div', { class: 'linea' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => iniciar('repaso') }, 'Repasar mis fallos'),
      h('a', { class: 'btn', href: '#/' }, 'Inicio'),
      h('a', { class: 'btn', href: '#/estadisticas' }, 'Estadísticas')),
    h('div', { class: 'sep' }),
    lista);
  const primerFallo = [...document.querySelectorAll('.rq')].find((e) => e.querySelector('.mark.fallo'));
  void primerFallo;
}

/* ------------------------------ ejercicios ------------------------------ */
let ejCache = [];
const FORMATO_ETQ = { test: 'test', desarrollo: 'desarrollo', demostracion: 'demostración' };
async function viewEjercicios() {
  ejCache = await api.ejercicios();
  const grupos = {};
  ejCache.forEach((e) => { (grupos[e.tema] = grupos[e.tema] || []).push(e); });
  const cont = h('div');
  const ids = Object.keys(grupos).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  ids.forEach((t) => {
    cont.append(h('section', { class: 'tema-bloque' },
      h('h2', null, temaNombre(t), h('span', null, `${grupos[t].length} ejercicio${grupos[t].length > 1 ? 's' : ''}`)),
      grupos[t].map((e) => h('a', { class: 'ej-fila', href: '#/ejercicio/' + encodeURIComponent(e.id) },
        h('span', null, e.titulo), h('span', { class: 'f' }, FORMATO_ETQ[e.formato] || 'desarrollo')))));
  });
  main.replaceChildren(h('h1', { class: 'titulo' }, 'Ejercicios'), h('p', { class: 'sub' }, 'Por tema. En los de desarrollo escribes cada resultado intermedio; en los de test se corrige como una pregunta; en las demostraciones vas viendo los pasos y te autoevalúas.'),
    ids.length ? cont : h('div', { class: 'msg' }, h('p', null, 'Todavía no hay ejercicios cargados.'), h('a', { class: 'btn', href: '#/' }, 'Inicio')));
}

function parseNum(s) {
  const t = String(s).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  return parseFloat(t);
}

async function viewEjercicio(id) {
  if (!ejCache.length) ejCache = await api.ejercicios();
  const ej = ejCache.find((e) => e.id === id);
  if (!ej) { location.hash = '#/ejercicios'; return; }
  if (ej.formato === 'test') {
    S = nuevaSesion({ id: 'ej-' + ej.id, modo: 'ejercicio', dur: 0, preguntas: [{ ...ej, tipo: 'ejercicio', disposicion: ej.disposicion || 'lista' }], casos: {} });
    S.iniciada = true;
    Drum.practice(1);
    viewPregunta();
    return;
  }
  if (ej.formato === 'demostracion') { viewDemostracion(ej); return; }
  const res = new Array(ej.pasos.length).fill(null);
  let aPrimera = 0;
  const art = h('article', { class: 'leer' });
  art.append(h('div', { class: 'meta' }, h('span', null, h('b', null, temaNombre(ej.tema))), h('span', null, 'Ejercicio de desarrollo')),
    h('h1', { class: 'titulo', style: 'font-size:30px;margin-bottom:10px' }, ej.titulo),
    h('p', { class: 'enun' }, ej.enunciado));
  if (ej.imagen) art.append(zoomBtn(ej.imagen, 'Figura del ejercicio'));
  const pasosEl = [];
  const final = h('div', { 'aria-live': 'polite' });
  ej.pasos.forEach((p, i) => {
    const inp = h('input', { id: 'p' + i, type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': 'r' + i, disabled: i > 0 });
    const btn = h('button', { class: 'btn primary', type: 'button', disabled: i > 0 }, 'Comprobar');
    const rs = h('div', { class: 'rs', id: 'r' + i, 'aria-live': 'polite' });
    const el = h('div', { class: 'paso' + (i > 0 ? ' bloq' : '') },
      h('label', { for: 'p' + i }, `${i + 1}. ${p.pregunta}`),
      h('div', { class: 'fila' }, inp, p.unidad ? h('span', { class: 'u' }, p.unidad) : null, btn), rs);
    const comprobar = async () => {
      const v = parseNum(inp.value);
      if (v == null) { rs.replaceChildren(h('p', { style: 'color:var(--rojo)' }, 'Escribe un número (vale coma o punto decimal).')); inp.focus(); return; }
      btn.disabled = true;
      try {
        const r = await api.comprobar({ id: ej.id, paso: i, valor: v });
        res[i] = r; if (r.ok) aPrimera++;
        inp.disabled = true;
        el.classList.add(r.ok ? 'ok' : 'ko');
        rs.replaceChildren(
          h('div', { class: 'v' }, icon(r.ok ? 'check' : 'cross'), r.ok ? 'Correcto' : 'No es correcto'),
          h('p', { style: 'margin:4px 0 0' }, `Esperado: ${fmtAuto(r.esperado)} ${r.unidad || p.unidad || ''}`.trim()),
          r.solucion ? h('p', { class: 'sol' }, r.solucion) : null);
        const sig = pasosEl[i + 1];
        if (sig) { sig.el.classList.remove('bloq'); sig.inp.disabled = false; sig.btn.disabled = false; sig.inp.focus(); }
        else {
          const total = r.solucion_completa || ej.pasos.map((x, k) => `${k + 1}. ${res[k] && res[k].solucion ? res[k].solucion : ''}`).join('\n');
          final.replaceChildren(
            h('p', { class: 'ok-msg', style: 'margin-top:18px' }, `${aPrimera} de ${ej.pasos.length} a la primera`),
            h('div', { class: 'sol-full' }, h('h3', null, 'Solución completa'), total, ej.fuente ? h('p', { class: 'fuente' }, 'Fuente: ' + ej.fuente) : null),
            h('div', { class: 'sig' }, h('a', { class: 'btn primary', href: '#/ejercicios' }, 'Volver a ejercicios')));
          final.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
        }
      } catch (e) { btn.disabled = false; toast('Error: ' + e.message); }
    };
    btn.addEventListener('click', comprobar);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!btn.disabled) comprobar(); } });
    pasosEl.push({ el, inp, btn });
    art.append(el);
  });
  art.append(final);
  main.replaceChildren(art);
  Drum.idle();
}

/* Demostración: pistas y desarrollos vienen enteros; el borrador y la autoevaluación no se guardan. */
function viewDemostracion(ej) {
  const pasos = ej.pasos || [];
  let vistos = 0;                      // pasos ya revelados
  let eval_ = null;                    // autoevaluación elegida (solo en pantalla)
  const art = h('article', { class: 'leer demo' });
  art.append(h('div', { class: 'meta' }, h('span', null, h('b', null, temaNombre(ej.tema))), h('span', null, 'Demostración')),
    h('h1', { class: 'titulo', style: 'font-size:30px;margin-bottom:10px' }, ej.titulo),
    h('p', { class: 'enun' }, ej.enunciado));
  if (ej.datos) art.append(h('p', { class: 'datos' }, ej.datos));
  if (ej.imagen) art.append(zoomBtn(ej.imagen, 'Figura del ejercicio'));
  art.append(h('div', { class: 'borrador' },
    h('label', { for: 'demo-borrador' }, 'Tu borrador'),
    h('textarea', { id: 'demo-borrador', rows: 5, placeholder: 'Intenta la demostración aquí antes de mirar los pasos.', 'aria-describedby': 'demo-borrador-n' }),
    h('p', { class: 'nota-peq', id: 'demo-borrador-n' }, 'Es solo para ti: no se guarda en ningún sitio y se borra al salir de esta pantalla.')));
  const lista = h('div', { class: 'demo-pasos' });
  const acciones = h('div', { class: 'fila demo-acc' });
  const final = h('div', { 'aria-live': 'polite' });
  art.append(lista, acciones, final);
  const mostrar = (hasta, enfocar) => {
    vistos = Math.max(vistos, Math.min(hasta, pasos.length));
    render(enfocar);
  };
  const render = (enfocar) => {
    lista.replaceChildren(...pasos.slice(0, Math.min(vistos + 1, pasos.length)).map((p, i) => {
      const abierto = i < vistos;
      return h('div', { class: 'paso' + (abierto ? ' ok' : '') },
        h('p', { class: 'pista' }, h('b', null, `${i + 1}. `), p.pregunta),
        abierto ? h('div', { class: 'rs' }, h('p', { class: 'sol' }, p.solucion)) : null);
    }));
    acciones.replaceChildren();
    if (vistos < pasos.length) {
      const bPaso = h('button', { class: 'btn primary', type: 'button', id: 'demo-ver' }, vistos ? `Ver el paso ${vistos + 1}` : 'Ver el paso');
      bPaso.addEventListener('click', () => mostrar(vistos + 1, true));
      const bTodo = h('button', { class: 'btn', type: 'button' }, 'Ver toda la demostración');
      bTodo.addEventListener('click', () => mostrar(pasos.length, true));
      acciones.append(bPaso, bTodo);
      if (enfocar) bPaso.focus({ preventScroll: true });
    }
    final.replaceChildren();
    if (vistos >= pasos.length) {
      const opciones = [['bien', 'Me salió'], ['medias', 'A medias'], ['mal', 'No me salió']];
      const msg = h('p', { class: 'nota-peq', id: 'demo-eval-msg' }, eval_ ? 'Anotado solo para ti en esta pantalla; no cuenta en las estadísticas.' : '');
      const grupo = h('div', { class: 'fila demo-eval', role: 'group', 'aria-label': 'Autoevaluación' },
        opciones.map(([k, t]) => {
          const b = h('button', { class: 'btn' + (eval_ === k ? ' primary' : ''), type: 'button', 'aria-pressed': String(eval_ === k) }, t);
          b.addEventListener('click', () => { eval_ = k; render(false); const n = final.querySelectorAll('.demo-eval .btn')[opciones.findIndex((o) => o[0] === k)]; if (n) n.focus({ preventScroll: true }); });
          return b;
        }));
      final.append(
        h('div', { class: 'sol-full' }, h('h3', null, 'Demostración completa'), ej.solucion_completa || '',
          ej.fuente ? h('p', { class: 'fuente' }, 'Fuente: ' + ej.fuente) : null),
        h('h3', { style: 'margin:18px 0 6px;font-size:20px' }, '¿Cómo te ha ido?'), grupo, msg,
        h('div', { class: 'sig' }, h('a', { class: 'btn', href: '#/ejercicios' }, 'Volver a ejercicios')));
      if (enfocar) final.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
    }
  };
  render(false);
  main.replaceChildren(art);
  Drum.idle();
}

/* ------------------------------ estadísticas ------------------------------ */
function notaDe(o) {
  if (!o) return 0;
  if (typeof o.nota === 'number') return o.nota;
  return o.n ? Math.max(0, ((o.aciertos || 0) - (o.fallos || 0) / 3) / o.n * 10) : 0;
}
function mira(nota) {
  // escala de mira topográfica: 10 unidades alternas
  let s = '<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width="100" height="10" fill="#f6f9f6" stroke="#1f2a52" stroke-width="1" vector-effect="non-scaling-stroke"/>';
  for (let k = 0; k < 10; k++) {
    const w = Math.max(0, Math.min(1, nota - k));
    if (w > 0) s += `<rect x="${k * 10}" y="0" width="${w * 10}" height="10" fill="${k % 2 ? '#6d7ca3' : '#1f2a52'}"/>`;
  }
  for (let k = 1; k < 10; k++) s += `<line x1="${k * 10}" y1="${k === 5 ? 0 : 6}" x2="${k * 10}" y2="10" stroke="#f6f9f6" stroke-opacity=".0" />`;
  s += `<line x1="50" y1="0" x2="50" y2="10" stroke="#c2323c" stroke-width="1" stroke-dasharray="1.5 1.5" vector-effect="non-scaling-stroke"/></svg>`;
  const d = document.createElement('div'); d.innerHTML = s; return d.firstChild;
}
function miraFila(nombre, o, sub) {
  const n = notaDe(o);
  return h('div', { class: 'mira' }, h('div', { class: 'nm' }, nombre, sub ? h('small', null, sub) : null), mira(n), h('div', { class: 'vl' }, fmt(n)));
}
function escalaEj() {
  return h('div', { class: 'escala-ej', 'aria-hidden': 'true' }, h('div', null, [0, 2, 4, 6, 8, 10].map((v) => h('span', null, String(v)))));
}
function limnigrama(ev) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 640, H = 240, L = 34, R = 14, T = 12, B = 34;
  const x = (i) => (ev.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (ev.length - 1));
  const y = (v) => T + (H - T - B) * (1 - Math.max(0, Math.min(10, v)) / 10);
  let s = '';
  for (let v = 0; v <= 10; v++) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v % 5 === 0 ? '#9fb6c8' : '#cfe0d6'}" stroke-width="1"/>`;
    if (v % 2 === 0) s += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  s += `<line x1="${L}" x2="${W - R}" y1="${y(5)}" y2="${y(5)}" stroke="#c2323c" stroke-width="1" stroke-dasharray="4 4"/>`;
  s += `<line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#1f2a52" stroke-width="1.5"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#1f2a52" stroke-width="1.5"/>`;
  if (ev.length > 1) s += `<path d="M${ev.map((e, i) => `${x(i).toFixed(1)} ${y(e.nota).toFixed(1)}`).join(' L')}" fill="none" stroke="#1f2a52" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const paso = Math.max(1, Math.ceil(ev.length / 6));
  ev.forEach((e, i) => {
    const col = e.nota >= 5 ? '#2c7a5b' : '#c2323c';
    s += `<circle cx="${x(i)}" cy="${y(e.nota)}" r="4.5" fill="${col}" stroke="#f6f9f6" stroke-width="1.5"><title>${String(e.fecha).slice(0, 10)} · ${e.modo || ''} · ${fmt(e.nota)} (${e.n ?? '?'} preg.)</title></circle>`;
    if (i % paso === 0 || i === ev.length - 1) {
      const f = String(e.fecha).slice(0, 10).split('-');
      s += `<text x="${x(i)}" y="${H - 14}" text-anchor="middle">${f.length === 3 ? f[2] + '/' + f[1] : e.fecha}</text>`;
    }
  });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'limn'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Evolución de la nota de las sesiones, de 0 a 10');
  svg.innerHTML = s;
  return svg;
}

async function viewEstadisticas() {
  const st = await api.estadisticas();
  const g = st.global || {};
  if (!g.n) {
    main.replaceChildren(h('h1', { class: 'titulo' }, 'Estadísticas'),
      h('div', { class: 'msg' }, h('p', null, 'Todavía no hay datos. Haz un simulacro o una práctica por tema y aquí verás tu nota por tema, por tipo y cómo evoluciona.'),
        h('div', { class: 'linea' }, h('a', { class: 'btn primary', href: '#/' }, 'Ir al inicio'))));
    return;
  }
  const porTema = Object.entries(st.por_tema || {}).filter(([id, o]) => temasMap[id] || o.n).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  const porTipo = Object.entries(st.por_tipo || {}).sort((a, b) => notaDe(a[1]) - notaDe(b[1]));
  const ev = (st.evolucion || []).filter((e) => typeof e.nota === 'number');
  main.replaceChildren(
    h('h1', { class: 'titulo' }, 'Estadísticas'),
    h('p', { class: 'sub' }, 'La línea discontinua roja marca el 5.'),
    h('div', { class: 'stats' },
      h('section', { class: 'ancho' },
        h('div', { class: 'grande' },
          h('div', null, h('b', null, fmt(notaDe(g))), 'nota global'),
          h('div', null, h('b', null, fmt(g.n, 0)), 'respuestas'),
          h('div', null, h('b', { style: 'color:var(--verde)' }, fmt(g.aciertos || 0, 0)), 'aciertos'),
          h('div', null, h('b', { style: 'color:var(--rojo)' }, fmt(g.fallos || 0, 0)), 'fallos'),
          h('div', null, h('b', { style: 'color:var(--gris)' }, fmt(g.blancos || 0, 0)), 'blancos'),
          h('div', null, h('b', null, fmt(st.repaso_pendientes || 0, 0)), 'en repaso ', st.repaso_pendientes ? h('a', { href: '#/' }, '(repasar)') : null),
          h('div', null, h('b', null, fmt(st.dudosas_abiertas || 0, 0)), 'dudosas abiertas'))),
      h('section', null, h('h2', null, 'Nota por tema'),
        porTema.length ? [porTema.map(([id, o]) => miraFila(temaNombre(id), o, `${o.n ?? 0} resp.`)), escalaEj()] : h('p', { class: 'hint' }, 'Sin datos por tema.')),
      h('section', null, h('h2', null, 'Nota por tipo'),
        porTipo.length ? [porTipo.map(([id, o]) => miraFila(TIPOS[id] || id, o, `${o.n ?? 0} resp.`)), escalaEj()] : h('p', { class: 'hint' }, 'Sin datos por tipo.')),
      h('section', { class: 'ancho' }, h('h2', null, 'Evolución de las sesiones'),
        ev.length ? limnigrama(ev) : h('p', { class: 'hint' }, 'Aún no hay sesiones completas. Termina un simulacro o una práctica para dibujar el registro.'))));
}

/* ------------------------------ teclado ------------------------------ */
const enSesion = () => !!(S && S.activa && (location.hash.startsWith('#/sesion') || (S.modo === 'ejercicio' && location.hash.startsWith('#/ejercicio/'))));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (closeModal()) { e.preventDefault(); return; }
    const f = document.querySelector('.dform:not([hidden])');
    if (f) { f.hidden = true; const b = document.getElementById('b-dud'); if (b) b.focus(); e.preventDefault(); }
    return;
  }
  if (!enSesion() || modalOpen()) return;
  const t = e.target;
  if (t && t.matches && t.matches('input, textarea, select')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const sim = S.modo === 'simulacro';
  const a = S.ans[S.i];
  const k = e.key.toLowerCase();
  const letraIdx = { a: 0, c: 2, d: 3, 1: 0, 2: 1, 3: 2, 4: 3 }[k];
  if (letraIdx !== undefined) {
    const q = S.preguntas[S.i];
    if (letraIdx < (q.opciones || q.opciones_imagen || []).length) { e.preventDefault(); if (sim) elegirSim(letraIdx); else responder(letraIdx); }
  } else if (k === 'b') { e.preventDefault(); if (sim || !a.done) dejarBlanco(); }
  else if (k === ' ') {
    e.preventDefault();
    if (sim) { if (S.i < S.preguntas.length - 1) ir(S.i + 1); }
    else if (a.done) siguiente_();
  } else if (sim && k === 'arrowright') { e.preventDefault(); ir(S.i + 1); }
  else if (sim && k === 'arrowleft') { e.preventDefault(); ir(S.i - 1); }
});
// Evita que la barra espaciadora "pulse" el botón enfocado al soltarla
document.addEventListener('keyup', (e) => {
  if (e.key === ' ' && enSesion() && !modalOpen() && e.target.matches && e.target.matches('button, summary')) e.preventDefault();
});

/* ------------------------------ arranque ------------------------------ */
Drum.init(document.getElementById('drum'));
route();
