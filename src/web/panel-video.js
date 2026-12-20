(() => {
  const form = document.querySelector('#form-video');
  const estado = document.querySelector('#estado-video');
  const boton = form.querySelector('button[type=submit]');
  function mostrar(tipo, texto) {
    estado.replaceChildren();
    const m = document.createElement('div');
    m.className = 'msg ' + tipo;
    m.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
    const p = document.createElement(tipo === 'ok' ? 'div' : 'p');
    if (tipo === 'ok') p.className = 'resumen-video';
    p.textContent = texto;
    m.append(p);
    estado.append(m);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = form.elements.url.value.trim();
    if (!url) return mostrar('error', 'Pega el enlace del video de Instagram.');
    boton.disabled = true;
    mostrar('info', 'Bajando y resumiendo el video. Puede tardar un minuto…');
    try {
      const r = await fetch('/video/resumen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) mostrar('ok', d.resumen);
      else mostrar('error', d.error || 'No se pudo resumir el video.');
    } catch {
      mostrar('error', 'No se pudo comunicar con el servicio. Intenta de nuevo.');
    } finally {
      boton.disabled = false;
    }
  });
})();
