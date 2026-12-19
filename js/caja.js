// Descifrado compartido (navegador y Node): contraseña -> claves, banco e imágenes.
// Formato: archivo .bin = IV(12) + AES-256-GCM(contenido); AAD = ruta lógica.
// Claves: PBKDF2-SHA256 -> 64 bytes (32 AES-GCM + 32 HMAC, este solo lo usa el cifrador).
export class ErrorCaja extends Error {
  constructor(codigo, mensaje) { super(mensaje); this.codigo = codigo; }   // cripto | navegador | red | clave | dañado
}

export const normalizar = (p) => String(p).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

const enc = new TextEncoder();
const sub = () => globalThis.crypto && globalThis.crypto.subtle;
export const hayCripto = () => !!sub();
export const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function derivarClaves(contrasena, sal, iteraciones) {
  const s = sub();
  if (!s) throw new ErrorCaja('cripto', 'Este navegador no permite el cifrado (hace falta abrir la web por https).');
  const base = await s.importKey('raw', enc.encode(normalizar(contrasena)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, base, 512));
  return {
    aes: await s.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    hmac: await s.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
  };
}

export async function descifrar(aes, datos, ruta) {
  if (datos.length < 29) throw new Error('archivo demasiado corto');
  return new Uint8Array(await sub().decrypt(
    { name: 'AES-GCM', iv: datos.subarray(0, 12), additionalData: enc.encode(ruta) }, aes, datos.subarray(12)));
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new ErrorCaja('navegador', 'Este navegador es demasiado antiguo para abrir la web. Actualízalo e inténtalo de nuevo.');
  }
  const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

// ------------------------------------------------------------ lectura de archivos
const BASE = new URL('../', import.meta.url);
let leer = async (ruta, fresco) => {
  let r;
  try { r = await fetch(new URL(ruta, BASE), fresco ? { cache: 'no-cache' } : undefined); }
  catch { throw new ErrorCaja('red', 'No hay conexión con el servidor.'); }
  if (!r.ok) throw new ErrorCaja('red', `No se pudo descargar ${ruta} (error ${r.status}).`);
  return new Uint8Array(await r.arrayBuffer());
};
/** Para pruebas en Node: leer(ruta, fresco) -> Uint8Array. */
export function configurar(o) { if (o.leer) leer = o.leer; }

// ------------------------------------------------------------ estado
let claves = null;       // { aes, ... }
let bancoP = null;
const blobs = new Map(); // ruta lógica -> Promise<url blob:>

export async function leerAcceso() {
  const b = await leer('datos/acceso.json', true);
  try { return JSON.parse(new TextDecoder().decode(b)); } catch { throw new ErrorCaja('dañado', 'El archivo de acceso está dañado.'); }
}

export function leerBanco() {
  if (!bancoP) {
    bancoP = (async () => {
      if (!claves) throw new ErrorCaja('clave', 'Falta la contraseña.');
      const bin = await leer('datos/banco.bin', true);
      let gz;
      try { gz = await descifrar(claves.aes, bin, 'datos/preguntas.json'); }
      catch { throw new ErrorCaja('clave', 'Contraseña incorrecta.'); }
      try { return JSON.parse(new TextDecoder().decode(await gunzip(gz))); }
      catch (e) { throw e instanceof ErrorCaja ? e : new ErrorCaja('dañado', 'El banco de preguntas está dañado.'); }
    })().catch((e) => { bancoP = null; throw e; });
  }
  return bancoP;
}

/** Abre con una clave ya derivada (recordada) o con la contraseña. Devuelve la clave AES (no extraíble). */
export async function abrirConClave(aes) {
  claves = { aes }; bancoP = null;
  try { await leerBanco(); } catch (e) { claves = null; throw e; }
  return aes;
}
export async function abrirConContrasena(contrasena) {
  const acc = await leerAcceso();
  if (!acc || !acc.sal || !acc.iteraciones) throw new ErrorCaja('dañado', 'El archivo de acceso está dañado.');
  const k = await derivarClaves(contrasena, deB64(acc.sal), acc.iteraciones);
  return abrirConClave(k.aes);
}
export function cerrar() { claves = null; bancoP = null; blobs.clear(); }

// ------------------------------------------------------------ imágenes
const MARCA = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7#';
export const marcador = (ruta) => MARCA + ruta;

/** URL blob: de la imagen con esa ruta lógica (descifrada una sola vez). */
export function urlImagen(ruta) {
  if (!blobs.has(ruta)) {
    const p = (async () => {
      const banco = await leerBanco();
      const m = (banco.imagenes || {})[ruta];
      if (!m) throw new ErrorCaja('dañado', `La imagen ${ruta} no está en el banco.`);
      const datos = await descifrar(claves.aes, await leer(m.f, false), ruta);
      return URL.createObjectURL(new Blob([datos], { type: m.m }));
    })();
    p.catch(() => { if (blobs.get(ruta) === p) blobs.delete(ruta); });   // un nuevo <img> podrá reintentar
    blobs.set(ruta, p);
  }
  return blobs.get(ruta);
}

/** Dimensiones guardadas en el banco, para reservar el hueco mientras se descifra. */
async function dimensiones(ruta) {
  try { const m = ((await leerBanco()).imagenes || {})[ruta]; return m && m.w && m.h ? m : null; } catch { return null; }
}

const rutaDe = (img) => {
  const s = img.getAttribute('src') || '';
  return s.startsWith(MARCA) ? s.slice(MARCA.length) : null;
};

async function resolver(img, ruta) {
  const dim = await dimensiones(ruta);
  if (dim && img.dataset.caja === ruta && !img.src.startsWith('blob:')) {
    img.style.aspectRatio = `${dim.w} / ${dim.h}`;
    img.style.width = `min(${dim.w}px, 100%)`;
  }
  try {
    const url = await urlImagen(ruta);
    if (img.dataset.caja !== ruta) return;
    img.addEventListener('load', () => {
      if (img.src.startsWith('blob:')) { img.style.removeProperty('aspect-ratio'); img.style.removeProperty('width'); }
    });
    img.src = url;
  } catch {
    if (img.dataset.caja !== ruta) return;
    img.removeAttribute('src');          // sin src se ve el texto alternativo
    img.classList.add('img-error');
    img.style.removeProperty('aspect-ratio'); img.style.removeProperty('width');
  }
}

/** Vigila las <img> con marcador y las descifra cuando están cerca de la pantalla. */
export function iniciarImagenes() {
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const ruta = rutaDe(e.target);
      if (ruta) resolver(e.target, ruta);
    }
  }, { rootMargin: '1500px 0px' });
  const ver = (img) => {
    const ruta = rutaDe(img);
    if (!ruta || img.dataset.caja === ruta) return;
    img.dataset.caja = ruta;
    img.classList.remove('img-error');
    io.observe(img);
  };
  const ver_ = (n) => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'IMG') ver(n);
    n.querySelectorAll('img').forEach(ver);
  };
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'attributes') ver(m.target);
      else m.addedNodes.forEach(ver_);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  ver_(document.documentElement);
}
