// Motor de la app GIRH sin DOM: réplica de girh/banco.py, girh/progreso.py y los manejadores HTTP de server.py.
// Todo se inyecta (banco, almacén {leer, escribir}, reloj, azar) para poder probarlo en Node.

const MODOS = ['simulacro', 'practica', 'repaso'];
const PRIVADOS = ['correcta', 'ideas', 'explicacion', 'por_que_correcta', 'contradiccion', 'fuente'];
const PRIVADOS_EJ = ['correcta', 'explicacion', 'por_que_correcta', 'solucion_completa'];
const DIAS_RACHA = { 1: 1, 2: 3, 3: 7 };
const RACHA_SALIDA = 3;
const CLAVE_RESULTADO = { acierto: 'aciertos', fallo: 'fallos', blanco: 'blancos' };

export class ErrorApi extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}

// ---------------------------------------------------------------- utilidades tipo Python
const g = (o, k, def = null) => (o && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : def);
const esObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** round(x, d) de Python (mitad al par en empates exactos). */
export function redondea(x, d) {
  const f = 10 ** d, s = x * f, fl = Math.floor(s);
  if (s - fl === 0.5 && (fl + 0.5) / f === x) return (fl % 2 === 0 ? fl : fl + 1) / f;
  return Number(x.toFixed(d));
}

/** int(v) de Python; null si lanzaría ValueError/TypeError. */
function pyInt(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : null;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  return null;
}

/** float(v) de Python para números y cadenas; null si no se puede. */
function pyFloat(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return Number(s);
  if (/^[+-]?(inf|infinity)$/i.test(s)) return s.startsWith('-') ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(s)) return NaN;
  return null;
}

const enteroPos = (v, def) => { const n = pyInt(v); return n !== null && n > 0 ? n : def; };

function parseRespuesta(v) {
  if (v === null || v === undefined || v === '') return [null, true];
  if (typeof v === 'boolean') return [null, false];
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) v = parseInt(v, 10);
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3) return [v, true];
  return [null, false];
}

function parseTiempo(v) {
  const x = typeof v === 'boolean' ? Number(v) : typeof v === 'number' ? v : typeof v === 'string' ? pyFloat(v) : null;
  return x === null || !Number.isFinite(x) ? null : redondea(x, 2);
}

const evaluar = (correcta, r) => (r === null ? 'blanco' : r === correcta ? 'acierto' : 'fallo');
const puntosResultado = (res) => (res === 'acierto' ? 1 : res === 'fallo' ? -1 / 3 : 0);

export function resumen(a, f, b, n = a + f + b) {
  const puntos = a - f / 3;
  const nota = n ? Math.max(0, puntos / n * 10) : 0;
  return { n, aciertos: a, fallos: f, blancos: b, puntos: redondea(puntos, 4), nota: redondea(nota, 2) };
}

// Tiempo "ingenuo" como datetime sin zona de Python: ms con los componentes locales leídos como UTC.
const naivo = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
const iso = (t) => new Date(t).toISOString().slice(0, 19);
function parseIso(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d)(?::(\d\d)(?::(\d\d)(?:\.\d+)?)?)?)?$/.exec(String(s ?? ''));
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null;
}

export const publica = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !PRIVADOS.includes(k)));
export function publicaEjercicio(e) {
  const out = Object.fromEntries(Object.entries(e).filter(([k]) => !PRIVADOS_EJ.includes(k)));
  if (e.formato === 'demostracion') {   // va entera: no hay nada que ocultar
    out.pasos = (e.pasos || []).map((p) => ({ ...p }));
    out.solucion_completa = e.solucion_completa ?? null;
    return out;
  }
  out.pasos = (e.pasos || []).map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'respuesta' && k !== 'solucion')));
  return out;
}

// ------------------------------------------------------------------------------ motor
export function crearMotor({ banco, almacen, reloj = () => new Date(), azar = Math.random }) {
  const datos = {
    temas: banco.temas || [], casos: banco.casos || {},
    preguntas: banco.preguntas || [], ejercicios: banco.ejercicios || [],
  };
  const porId = new Map(datos.preguntas.filter((p) => 'id' in p).map((p) => [p.id, p]));
  const ejPorId = new Map(datos.ejercicios.filter((e) => 'id' in e).map((e) => [e.id, e]));
  const sesiones = new Map();       // sesion_id -> sesión en memoria
  const ejEnCurso = new Map();      // id de ejercicio -> {fallo}
  const ahora = () => naivo(reloj());

  const baraja = (a) => {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  // ------------------------------------------------------------- progreso (almacén)
  const vacio = () => ({ intentos: [], sesiones: [], repaso: {}, dudosas: [] });
  function leer() {
    const base = vacio();
    let d = null;
    try { d = almacen.leer(); } catch { d = null; }
    if (!esObj(d)) return base;
    for (const [k, v] of Object.entries(base)) {
      if (Array.isArray(v) ? !Array.isArray(d[k]) : !esObj(d[k])) d[k] = v;
    }
    return d;
  }
  const escribir = (d) => almacen.escribir(d);

  function aplicar(d, it, t) {
    const res = it.resultado;
    d.intentos.push({
      ts: iso(t), sesion_id: it.sesion_id ?? null, modo: it.modo ?? null, pregunta_id: it.pregunta_id,
      tema: it.tema ?? null, tipo: it.tipo ?? null, respuesta: it.respuesta ?? null, resultado: res,
      tiempo_s: it.tiempo_s ?? null,
    });
    if (it.repaso === false) return;
    const pid = it.pregunta_id, rep = d.repaso;
    if (res === 'fallo' || res === 'blanco') {
      const ent = Object.hasOwn(rep, pid) ? rep[pid] : { racha: 0, proxima: iso(t), veces_fallada: 0 };
      ent.racha = 0;
      ent.proxima = iso(t);
      ent.veces_fallada = (pyInt(g(ent, 'veces_fallada', 0)) ?? 0) + 1;
      rep[pid] = ent;
    } else if (res === 'acierto' && it.modo === 'repaso' && Object.hasOwn(rep, pid)) {
      const racha = (pyInt(g(rep[pid], 'racha', 0)) ?? 0) + 1;
      if (racha >= RACHA_SALIDA) delete rep[pid];
      else { rep[pid].racha = racha; rep[pid].proxima = iso(t + DIAS_RACHA[racha] * 86400000); }
    }
  }
  function registrarLote(items) {
    const d = leer(), t = ahora();
    items.forEach((it) => aplicar(d, it, t));
    escribir(d);
  }
  function registrarSesion(s) { const d = leer(); d.sesiones.push(s); escribir(d); }

  function pendientes(t = ahora()) {
    const out = {};
    for (const [pid, ent] of Object.entries(leer().repaso)) {
      const prox = parseIso(g(ent, 'proxima', '')) ?? t;
      if (prox <= t) out[pid] = ent;
    }
    return out;
  }
  function vistas() {
    const out = {};
    for (const it of leer().intentos) {
      if (!esObj(it) || it.tipo === 'ejercicio' || it.pregunta_id === undefined) continue;
      const v = out[it.pregunta_id] ??= { n: 0, fallos: 0 };
      v.n++;
      if (it.resultado === 'fallo' || it.resultado === 'blanco') v.fallos++;
    }
    return out;
  }

  // ----------------------------------------------------------------- banco (selección)
  const temasActivos = () => datos.temas.filter((t) => Boolean(g(t, 'activo', true))).map((t) => t.id);
  function peso(id) {
    const t = datos.temas.find((x) => x.id === id);
    const w = t && g(t, 'peso', 1) !== null ? Number(g(t, 'peso', 1)) : 1;
    return Number.isNaN(w) ? 1 : w;
  }
  const candidatas = (temas, tipos, excluir) => {
    const ts = new Set(temas), tp = new Set(tipos || []), ex = excluir || new Set();
    return datos.preguntas.filter((p) => ts.has(p.tema) && (!tp.size || tp.has(p.tipo)) && !ex.has(p.id));
  };
  function unidades(ps) {
    const grupos = new Map(), out = [];
    for (const p of ps) {
      if (p.caso_id) {
        if (!grupos.has(p.caso_id)) { const u = []; grupos.set(p.caso_id, u); out.push(u); }
        grupos.get(p.caso_id).push(p);
      } else out.push([p]);
    }
    return out;
  }
  function repartoMayorResto(total, pesos) {
    const ks = [...pesos.keys()];
    let s = [...pesos.values()].reduce((a, b) => a + b, 0);
    if (total <= 0 || !ks.length) return new Map(ks.map((k) => [k, 0]));
    if (s <= 0) { pesos = new Map(ks.map((k) => [k, 1])); s = ks.length; }
    const info = ks.map((k) => {
      const exacto = total * pesos.get(k) / s;
      return { k, base: Math.trunc(exacto), fr: exacto - Math.trunc(exacto), r: azar() };
    });
    const resto = total - info.reduce((a, x) => a + x.base, 0);
    [...info].sort((a, b) => (b.fr - a.fr) || (b.r - a.r)).slice(0, resto).forEach((x) => { x.base++; });
    return new Map(info.map((x) => [x.k, x.base]));
  }
  function repartoConLimites(n, pesos, caps) {
    const asign = new Map([...pesos.keys()].map((k) => [k, 0]));
    let restante = Math.min(n, [...caps.values()].reduce((a, b) => a + b, 0));
    const libres = new Set([...pesos.keys()].filter((k) => caps.get(k) > 0));
    while (restante > 0 && libres.size) {
      const cuotas = repartoMayorResto(restante, new Map([...libres].map((k) => [k, pesos.get(k)])));
      let dado = 0;
      for (const k of [...libres]) {
        const t = Math.min(cuotas.get(k), caps.get(k) - asign.get(k));
        asign.set(k, asign.get(k) + t);
        dado += t;
        if (asign.get(k) >= caps.get(k)) libres.delete(k);
      }
      if (dado === 0) break;
      restante -= dado;
    }
    return asign;
  }
  function seleccionarSimulacro(temas, n, tipos, excluir) {
    temas = [...new Set(temas)];
    const porTema = new Map(temas.map((t) => [t, []]));
    candidatas(temas, tipos, excluir).forEach((p) => porTema.get(p.tema).push(p));
    const us = new Map([...porTema].map(([t, ps]) => [t, unidades(ps)]));
    const caps = new Map([...us].map(([t, u]) => [t, u.reduce((a, x) => a + x.length, 0)]));
    const pesos = new Map(temas.map((t) => [t, Math.max(peso(t), 0)]));
    const cuotas = repartoConLimites(n, pesos, caps);
    const elegidas = [], sobrantes = [];
    for (const t of temas) {
      let resto = cuotas.get(t) ?? 0;
      for (const u of baraja(us.get(t))) {
        if (u.length <= resto) { elegidas.push(u); resto -= u.length; } else sobrantes.push(u);
      }
    }
    let total = elegidas.reduce((a, u) => a + u.length, 0);
    for (const u of baraja(sobrantes)) {
      if (total + u.length <= n) { elegidas.push(u); total += u.length; }
    }
    baraja(elegidas);
    return elegidas.flatMap((u) => [...u].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  }
  function seleccionarPractica(temas, n, tipos, vs, excluir) {
    const clave = (p) => { const v = vs[p.id] || {}; return [(v.n || 0) > 0 ? 1 : 0, -(v.fallos || 0), azar()]; };
    let cand = candidatas(temas, tipos, excluir).map((p) => [clave(p), p]);
    cand.sort(([a], [b]) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]));
    cand = cand.map(([, p]) => p);
    if (n > 0) cand = cand.slice(0, n);
    return baraja(unidades(cand)).flat();
  }
  function seleccionarRepaso(temas, n, tipos, pend) {
    const cand = candidatas(temas, tipos).filter((p) => Object.hasOwn(pend, p.id));
    const prox = (p) => g(pend[p.id], 'proxima', '');
    cand.sort((a, b) => (prox(a) < prox(b) ? -1 : prox(a) > prox(b) ? 1 : 0));
    return n > 0 ? cand.slice(0, n) : cand;
  }
  const casosDe = (ps) => {
    const out = {};
    for (const p of ps) if (p.caso_id && Object.hasOwn(datos.casos, p.caso_id)) out[p.caso_id] = datos.casos[p.caso_id];
    return out;
  };

  // --------------------------------------------------------------------- helpers API
  const feedback = (p) => ({
    correcta: g(p, 'correcta'), ideas: g(p, 'ideas', []), explicacion: g(p, 'explicacion', []),
    por_que_correcta: g(p, 'por_que_correcta'), fuente: g(p, 'fuente'), contradiccion: g(p, 'contradiccion'),
  });
  const itemIntento = (sid, modo, p, respuesta, resultado, tiempo_s, esEj = false) => ({
    sesion_id: sid, modo, pregunta_id: p.id, tema: g(p, 'tema'), tipo: esEj ? 'ejercicio' : g(p, 'tipo'),
    respuesta, resultado, tiempo_s, repaso: !esEj,
  });
  const cuerpo = (d) => (esObj(d) ? d : {});
  const nuevoId = () => Array.from({ length: 12 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

  function cerrarSesion(sid, n = null) {
    const s = sesiones.get(sid);
    if (!s) return null;
    sesiones.delete(sid);
    const res = [...s.respondidas.values()];
    const cuenta = (x) => res.filter((r) => r === x).length;
    const r = resumen(cuenta('acierto'), cuenta('fallo'), cuenta('blanco'), n ?? res.length);
    if (r.n > 0) registrarSesion({ id: sid, modo: s.modo, temas: s.temas, ts_inicio: s.ts_inicio, ts_fin: iso(ahora()), ...r });
    return r;
  }

  function sesionYPregunta(d) {
    const s = sesiones.get(d.sesion_id);
    if (!s) throw new ErrorApi('Sesión no encontrada o ya cerrada', 404);
    const p = porId.get(d.pregunta_id);
    if (!p || !s.pregunta_ids.includes(d.pregunta_id)) throw new ErrorApi('La pregunta no pertenece a la sesión');
    return [s, p];
  }

  // ------------------------------------------------------------------------- API
  return {
    sesiones,   // solo para pruebas

    temas() {
      const excl = []; // el exportador ya quitó los temas excluidos
      return datos.temas.map((t) => ({
        id: t.id, nombre: g(t, 'nombre', t.id),
        activo: Boolean(g(t, 'activo', true)) && !excl.includes(t.id), peso: g(t, 'peso', 1),
        n_preguntas: datos.preguntas.filter((p) => p.tema === t.id).length,
        n_ejercicios: datos.ejercicios.filter((e) => e.tema === t.id).length,
      }));
    },

    sesion(b) {
      const d = cuerpo(b);
      if (!MODOS.includes(d.modo)) throw new ErrorApi('modo debe ser simulacro, practica o repaso');
      const activos = temasActivos();
      const pedidos = Array.isArray(d.temas) && d.temas.length ? d.temas : activos;
      const temas = pedidos.filter((t) => activos.includes(t));
      const tipos = Array.isArray(d.tipos) ? d.tipos : [];
      const n = enteroPos(d.n, 30);
      let preguntas, duracion = null;
      const vs = vistas();
      // "Solo preguntas que no he hecho": quita las ya contestadas alguna vez (no afecta al repaso)
      const excluir = d.solo_nuevas ? new Set(Object.keys(vs).filter((pid) => (vs[pid].n || 0) > 0)) : null;
      if (d.modo === 'simulacro') { preguntas = seleccionarSimulacro(temas, n, tipos, excluir); duracion = enteroPos(d.duracion_min, 45); }
      else if (d.modo === 'practica') preguntas = seleccionarPractica(temas, n, tipos, vs, excluir);
      else preguntas = seleccionarRepaso(temas, n, tipos, pendientes());
      const sid = nuevoId();
      sesiones.set(sid, { id: sid, modo: d.modo, temas, ts_inicio: iso(ahora()), pregunta_ids: preguntas.map((p) => p.id), respondidas: new Map() });
      return { sesion_id: sid, modo: d.modo, duracion_min: duracion, preguntas: preguntas.map(publica), casos: casosDe(preguntas) };
    },

    responder(b) {
      const d = cuerpo(b);
      const [s, p] = sesionYPregunta(d);
      const [respuesta, ok] = parseRespuesta(d.respuesta);
      if (!ok) throw new ErrorApi('respuesta debe ser 0-3 o null');
      const previo = s.respondidas.get(p.id);
      const resultado = previo ?? evaluar(p.correcta, respuesta);
      if (previo === undefined) {
        s.respondidas.set(p.id, resultado);
        registrarLote([itemIntento(s.id, s.modo, p, respuesta, resultado, parseTiempo(d.tiempo_s))]);
      }
      return { resultado, puntos: redondea(puntosResultado(resultado), 4), ...feedback(p) };
    },

    corregir(b) {
      const d = cuerpo(b);
      const s = sesiones.get(d.sesion_id);
      if (!s) throw new ErrorApi('Sesión no encontrada o ya cerrada', 404);
      const enviadas = new Map();
      for (const r of Array.isArray(d.respuestas) ? d.respuestas : []) {
        if (esObj(r) && s.pregunta_ids.includes(r.pregunta_id)) enviadas.set(r.pregunta_id, r);
      }
      const detalle = [], lote = [];
      for (const pid of s.pregunta_ids) {
        const p = porId.get(pid);
        if (!p) continue;
        const r = enviadas.get(pid) || {};
        let [respuesta, ok] = parseRespuesta(r.respuesta);
        if (!ok) respuesta = null;
        let resultado;
        if (s.respondidas.has(pid)) resultado = s.respondidas.get(pid);
        else {
          resultado = evaluar(p.correcta, respuesta);
          s.respondidas.set(pid, resultado);
          lote.push(itemIntento(s.id, s.modo, p, respuesta, resultado, parseTiempo(r.tiempo_s)));
        }
        detalle.push({ pregunta_id: pid, respuesta, resultado, ...feedback(p) });
      }
      if (lote.length) registrarLote(lote);
      return { resumen: cerrarSesion(s.id, detalle.length), detalle };
    },

    fin(sid) {
      const r = cerrarSesion(sid);
      if (r === null) throw new ErrorApi('Sesión no encontrada o ya cerrada', 404);
      const { n, aciertos, fallos, blancos, puntos, nota } = r;
      return { n, aciertos, fallos, blancos, puntos, nota };
    },

    ejercicios(tema) {
      return datos.ejercicios.filter((e) => !tema || e.tema === tema).map(publicaEjercicio);
    },

    comprobar(b) {
      const d = cuerpo(b);
      const e = ejPorId.get(d.id);
      if (!e) throw new ErrorApi('Ejercicio no encontrado', 404);
      if (e.formato === 'test') {
        const [respuesta, ok] = parseRespuesta(d.respuesta);
        if (!ok) throw new ErrorApi('respuesta debe ser 0-3 o null');
        const resultado = evaluar(e.correcta, respuesta);
        registrarLote([itemIntento(null, 'ejercicio', e, respuesta, resultado, null, true)]);
        return { resultado, puntos: redondea(puntosResultado(resultado), 4), ...feedback(e) };
      }
      if (e.formato === 'demostracion') throw new ErrorApi('Las demostraciones no se comprueban: se autoevalúan en pantalla');
      const pasos = e.pasos || [];
      const i = pyInt(d.paso);
      if (i === null || i < 0 || i >= pasos.length) throw new ErrorApi('paso fuera de rango');
      const v = d.valor;
      const valor = typeof v === 'boolean' ? null : pyFloat(typeof v === 'string' ? v.replace(/,/g, '.').replace(/ /g, '') : v);
      if (valor === null) throw new ErrorApi('valor debe ser un número');
      const paso = pasos[i];
      const esperado = Number(paso.respuesta);
      const tol = Number(g(paso, 'tolerancia_rel', 0.03));
      const acepta = Math.abs(valor - esperado) <= (esperado ? tol * Math.abs(esperado) : 1e-9);
      const ultimo = i === pasos.length - 1;
      const est = ejEnCurso.get(e.id) ?? { fallo: false };
      ejEnCurso.set(e.id, est);
      if (!acepta) est.fallo = true;
      if (ultimo) {
        const res = acepta && !est.fallo ? 'acierto' : 'fallo';
        ejEnCurso.delete(e.id);
        registrarLote([itemIntento(null, 'ejercicio', e, valor, res, null, true)]);
      }
      const out = { ok: acepta, esperado, unidad: g(paso, 'unidad'), solucion: g(paso, 'solucion') };
      if (ultimo) out.solucion_completa = g(e, 'solucion_completa');
      return out;
    },

    estadisticas() {
      const d = leer();
      const nuevo = () => ({ n: 0, aciertos: 0, fallos: 0, blancos: 0 });
      const sumar = (acc, res) => { acc.n++; acc[CLAVE_RESULTADO[res]]++; };
      const cerrar = (a) => { const r = resumen(a.aciertos, a.fallos, a.blancos, a.n); return { n: r.n, aciertos: r.aciertos, fallos: r.fallos, blancos: r.blancos, nota: r.nota }; };
      const glob = nuevo(), porTema = {}, porTipo = {};
      datos.temas.forEach((t) => { porTema[t.id] = nuevo(); });
      for (const it of d.intentos) {
        if (!esObj(it) || !Object.hasOwn(CLAVE_RESULTADO, it.resultado)) continue;
        const tipo = it.tipo || 'desconocido';
        sumar(porTipo[tipo] ??= nuevo(), it.resultado);
        if (tipo !== 'ejercicio') {   // los ejercicios solo cuentan en por_tipo
          sumar(glob, it.resultado);
          sumar(porTema[it.tema || '?'] ??= nuevo(), it.resultado);
        }
      }
      const f = (s) => s.ts_fin || s.ts_inicio || '';
      const evolucion = [...d.sesiones].sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0))
        .map((s) => ({ fecha: f(s) || null, modo: g(s, 'modo'), nota: g(s, 'nota'), n: g(s, 'n') }));
      const mapea = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, cerrar(v)]));
      return {
        global: cerrar(glob), por_tema: mapea(porTema), por_tipo: mapea(porTipo), evolucion,
        repaso_pendientes: Object.keys(pendientes()).filter((pid) => porId.has(pid)).length,
        dudosas_abiertas: d.dudosas.filter((x) => !g(x, 'resuelta', false)).length,
      };
    },

    dudosa(b) {
      const d = cuerpo(b);
      if (!porId.has(d.pregunta_id) && !ejPorId.has(d.pregunta_id)) throw new ErrorApi('Pregunta no encontrada', 404);
      const x = leer();
      x.dudosas.push({ pregunta_id: d.pregunta_id, comentario: String(d.comentario || ''), ts: iso(ahora()), resuelta: false });
      escribir(x);
      return { ok: true };
    },

    pendientes(temasPedidos) {
      // Igual que el servidor: "n" en los temas pedidos (o todos los activos), "total" en todos
      const activos = new Set(temasActivos());
      const pedidos = Array.isArray(temasPedidos) ? temasPedidos.filter(Boolean) : [];
      const ts = pedidos.length ? new Set(pedidos.filter((t) => activos.has(t))) : activos;
      const pend = Object.keys(pendientes()).filter((pid) => porId.has(pid));
      return { n: pend.filter((pid) => ts.has(porId.get(pid).tema)).length,
               total: pend.filter((pid) => activos.has(porId.get(pid).tema)).length };
    },
  };
}
