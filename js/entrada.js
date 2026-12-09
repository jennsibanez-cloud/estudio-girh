// Pantalla de contraseña. Abre el banco cifrado y solo entonces carga la app.
import { h } from './ui.js?v=307846dc1b';
import { ErrorCaja, hayCripto, abrirConClave, abrirConContrasena, iniciarImagenes } from './caja.js?v=307846dc1b';

const main = document.getElementById('main');
document.body.classList.add('entrada-activa');

// ---------------------------------------------------------------- clave recordada (IndexedDB)
function abrirDB() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('girh_web', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('claves');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function idb(modo, fn) {
  const db = await abrirDB();
  try {
    return await new Promise((ok, ko) => {
      const t = db.transaction('claves', modo);
      const rq = fn(t.objectStore('claves'));
      t.oncomplete = () => ok(rq && rq.result);
      t.onerror = t.onabort = () => ko(t.error);
    });
  } finally { db.close(); }
}
const leerClave = async () => {
  try { const k = await idb('readonly', (s) => s.get('aes')); return k && k.type === 'secret' ? k : null; } catch { return null; }
};
const guardarClave = async (k) => { try { await idb('readwrite', (s) => s.put(k, 'aes')); } catch { /* solo dura la sesión */ } };
const borrarClave = async () => { try { await idb('readwrite', (s) => s.delete('aes')); } catch { /* nada que borrar */ } };

// ---------------------------------------------------------------- pantallas
function bloque(titulo, texto, botones) {
  main.replaceChildren(h('section', { class: 'entrada' },
    h('h1', null, 'GIRH · Estudio'),
    h('div', { class: 'msg err', role: 'alert' }, h('h2', null, titulo), h('p', null, texto),
      botones ? h('div', { class: 'linea' }, botones) : null)));
}

function pantallaClave(aviso) {
  const msg = h('p', { id: 'ent-msg', class: 'ent-msg', role: 'alert' }, aviso || '');
  const campo = h('input', {
    id: 'ent-clave', type: 'password', class: 'ent-input', autocapitalize: 'none', autocorrect: 'off',
    spellcheck: 'false', autocomplete: 'current-password', 'aria-describedby': 'ent-msg', required: true,
  });
  const ver = h('button', { type: 'button', class: 'btn ent-ver', 'aria-pressed': 'false', 'aria-controls': 'ent-clave' }, 'Mostrar');
  ver.addEventListener('click', () => {
    const oculto = campo.type === 'password';
    campo.type = oculto ? 'text' : 'password';
    ver.textContent = oculto ? 'Ocultar' : 'Mostrar';
    ver.setAttribute('aria-pressed', String(oculto));
    campo.focus();
  });
  const rec = h('input', { type: 'checkbox', id: 'ent-rec', checked: true });
  const entrar = h('button', { type: 'submit', class: 'btn primary ent-ok' }, 'Entrar');
  const form = h('form', { class: 'ent-form', novalidate: true },
    h('label', { for: 'ent-clave' }, 'Contraseña'),
    h('div', { class: 'ent-campo' }, campo, ver),
    msg,
    h('label', { class: 'ent-rec', for: 'ent-rec' }, rec, ' Recordar en este navegador'),
    entrar);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (entrar.disabled) return;
    if (!campo.value.trim()) { msg.textContent = 'Escribe la contraseña.'; campo.focus(); return; }
    msg.textContent = '';
    entrar.disabled = true; entrar.textContent = 'Abriendo…';
    await new Promise((r) => setTimeout(r, 40));   // deja pintar antes del cálculo
    try {
      const aes = await abrirConContrasena(campo.value);
      if (rec.checked) await guardarClave(aes);
      await cargarApp();
    } catch (e) {
      if (!campo.isConnected) {   // la contraseña valía, pero no se ha podido cargar la app
        bloque('No se ha podido cargar la web', 'Revisa la conexión y vuelve a intentarlo.',
          h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Reintentar'));
        return;
      }
      msg.textContent = e instanceof ErrorCaja && e.codigo === 'clave' ? 'Esa contraseña no es correcta.'
        : e instanceof ErrorCaja && e.codigo === 'red' ? 'No hay conexión con el servidor. Revisa la red e inténtalo otra vez.'
        : (e && e.message) || 'No se ha podido abrir.';
      entrar.disabled = false; entrar.textContent = 'Entrar';
      campo.focus();
    }
  });
  main.replaceChildren(h('section', { class: 'entrada' },
    h('h1', null, 'GIRH · Estudio'),
    h('p', { class: 'ent-frase' }, 'Escribe la contraseña que te han pasado.'),
    form));
  campo.focus();
}

// ---------------------------------------------------------------- arranque
async function cargarApp() {
  document.body.classList.remove('entrada-activa');
  main.replaceChildren();
  new MutationObserver(() => {
    if (!main.querySelector('.home') || document.getElementById('olvidar')) return;
    main.append(h('p', { class: 'olvidar' },
      h('button', { id: 'olvidar', type: 'button', class: 'btn small ghost', onclick: async () => { await borrarClave(); location.reload(); } },
        'Olvidar la contraseña en este navegador')));
  }).observe(main, { childList: true });
  await import('./app.js?v=307846dc1b');
}

let imgIniciadas = false;
async function inicio() {
  if (!hayCripto()) {
    return bloque('Este navegador no puede abrir la web',
      'Falta el cifrado del navegador. Usa un navegador actual y abre la dirección con https.');
  }
  if (typeof DecompressionStream === 'undefined') {
    return bloque('Navegador demasiado antiguo', 'Actualiza el navegador para poder abrir la web.');
  }
  if (!imgIniciadas) { imgIniciadas = true; iniciarImagenes(); }
  const guardada = await leerClave();
  let aviso = '';
  if (guardada) {
    try { await abrirConClave(guardada); return await cargarApp(); }
    catch (e) {
      if (e instanceof ErrorCaja && e.codigo === 'clave') { await borrarClave(); aviso = 'La contraseña ha cambiado. Pide la nueva.'; }
      else if (e instanceof ErrorCaja && e.codigo === 'red') {
        return bloque('Sin conexión', 'No se ha podido contactar con el servidor. Tu contraseña sigue guardada.',
          h('button', { class: 'btn primary', type: 'button', onclick: () => inicio() }, 'Reintentar'));
      } else { return bloque('No se ha podido abrir', (e && e.message) || 'Error desconocido.'); }
    }
  }
  pantallaClave(aviso);
}
inicio();
