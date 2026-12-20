(() => {
  if (document.querySelector('.boton-enlace[href^="/reportes/"]') || !document.referrer) return;
  let u;
  try { u = new URL(document.referrer); } catch (_) { return; }
  if (u.origin !== location.origin || !new RegExp('^/reportes/[a-z0-9-]+$').test(u.pathname)) return;
  const enlace = document.createElement('a');
  enlace.className = 'boton-enlace';
  enlace.href = u.pathname;
  enlace.textContent = 'Ver resumen';
  const contenedor = document.createElement('p');
  contenedor.className = 'acciones';
  contenedor.append(enlace);
  document.querySelector('.barra-sup').append(contenedor);
})();
