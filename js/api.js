// Misma interfaz que static/js/api.js, resuelta en el navegador: banco en JSON + localStorage.
import { crearMotor } from './motor.js?v=7782536d45';
import { leerBanco } from './caja.js?v=7782536d45';

export const MOCK = false;

const CLAVE = 'girh_web_v1';
const CLAVE_CORRUPTO = 'girh_web_v1_corrupto';

const clon = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

// ---------------------------------------------------------------- almacén (localStorage)
function crearAlmacen() {
  let memoria = null;     // último estado conocido, por si el almacenamiento falla
  let sucio = false;      // la última escritura falló: manda la memoria
  let avisado = false;
  const avisar = () => {
    if (avisado) return;
    avisado = true;
    try { window.dispatchEvent(new CustomEvent('girh:sin-guardar')); } catch { /* sin window */ }
  };
  return {
    leer() {
      if (sucio) return clon(memoria);
      let raw;
      try { raw = localStorage.getItem(CLAVE); } catch { avisar(); return clon(memoria); }
      if (raw == null) return null;
      try {
        memoria = JSON.parse(raw);
        return memoria;
      } catch {
        // JSON corrupto: se conserva copia y se empieza de cero
        try { localStorage.setItem(CLAVE_CORRUPTO, raw); } catch { /* lleno */ }
        try { localStorage.removeItem(CLAVE); } catch { /* sin acceso */ }
        memoria = null;
        return null;
      }
    },
    escribir(d) {
      memoria = d;
      try { localStorage.setItem(CLAVE, JSON.stringify(d)); sucio = false; }
      catch { sucio = true; avisar(); }
    },
  };
}

// ------------------------------------------------------------------------------ banco
let promesaBanco = null;

/** Lee y descifra el banco (caja.js) una sola vez; si falla, la próxima llamada reintenta. */
export function cargarBanco() {
  if (!promesaBanco) {
    promesaBanco = leerBanco()
      .then((d) => ({ temas: d.temas || [], casos: d.casos || {}, preguntas: d.preguntas || [], ejercicios: d.ejercicios || [] }))
      .catch((e) => {
        promesaBanco = null;
        throw new Error(e && e.codigo === 'red' ? 'No se pudo cargar el banco de preguntas. Revisa la conexión.'
          : (e && e.message) || 'No se pudo cargar el banco de preguntas.');
      });
  }
  return promesaBanco;
}

let promesaMotor = null;
const motor = () => (promesaMotor ??= cargarBanco().then((banco) => crearMotor({ banco, almacen: crearAlmacen() }))
  .catch((e) => { promesaMotor = null; throw e; }));

const via = (fn) => async (...a) => clon(fn(await motor(), ...a));

export const api = {
  temas: via((m) => m.temas()),
  sesion: via((m, b) => m.sesion(b)),
  responder: via((m, b) => m.responder(b)),
  corregir: via((m, b) => m.corregir(b)),
  fin: via((m, id) => m.fin(id)),
  ejercicios: via((m, tema) => m.ejercicios(tema)),
  comprobar: via((m, b) => m.comprobar(b)),
  estadisticas: via((m) => m.estadisticas()),
  dudosa: via((m, b) => m.dudosa(b)),
  pendientes: via((m, temas) => m.pendientes(temas)),
};
