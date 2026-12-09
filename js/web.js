// Avisos propios de la web publicada. api.js lanza el evento 'girh:sin-guardar'
// cuando el navegador no deja usar localStorage (modo privado, almacenamiento lleno...).
const TEXTO = 'Este navegador no deja guardar el progreso: se perderá al cerrar la pestaña.';

function mostrarAviso() {
  if (document.getElementById('web-aviso')) return;
  const caja = document.createElement('div');
  caja.id = 'web-aviso';
  caja.className = 'web-aviso';
  caja.setAttribute('role', 'status');
  caja.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;display:flex;gap:12px;align-items:center;'
    + 'justify-content:space-between;padding:10px 14px;background:#1f2a52;color:#fff;font:15px/1.35 sans-serif;';
  const p = document.createElement('span');
  p.textContent = TEXTO;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'Entendido';
  b.style.cssText = 'min-height:44px;padding:0 14px;border:1px solid #fff;background:transparent;color:#fff;font:inherit;cursor:pointer;';
  b.addEventListener('click', () => caja.remove());
  caja.append(p, b);
  document.body.append(caja);
}

window.addEventListener('girh:sin-guardar', mostrarAviso, { once: true });
