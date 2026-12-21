(() => {
  const pestanas = [...document.querySelectorAll('[role=tab]')];
  const mostrar = (tab, usuario) => {
    for (const t of pestanas) {
      const activa = t === tab;
      t.setAttribute('aria-selected', String(activa));
      t.tabIndex = activa ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !activa;
    }
    if (usuario) { tab.focus(); history.replaceState(null, '', '#' + tab.id.slice(4)); }
  };
  if (pestanas.length) {
    mostrar(pestanas.find((t) => '#' + t.id.slice(4) === location.hash) || pestanas[0], false);
    pestanas.forEach((t, i) => {
      t.addEventListener('click', () => mostrar(t, true));
      t.addEventListener('keydown', (e) => {
        const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (paso) { e.preventDefault(); mostrar(pestanas[(i + paso + pestanas.length) % pestanas.length], true); }
      });
    });
  }
  const clave = 'hechas:' + location.pathname;
  let hechas = [];
  try { hechas = JSON.parse(localStorage.getItem(clave) || '[]'); } catch (e) { hechas = []; }
  const cajas = [...document.querySelectorAll('.hecha')];
  const cuenta = document.querySelector('[data-hechas]');
  const pintar = () => {
    const n = cajas.filter((c) => c.checked).length;
    if (cuenta) cuenta.textContent = n ? '· ' + n + ' de ' + cajas.length + ' hechas' : '';
  };
  for (const c of cajas) {
    c.checked = hechas.includes(Number(c.dataset.n));
    c.closest('.tarea-fila').classList.toggle('lista', c.checked);
    c.addEventListener('change', () => {
      c.closest('.tarea-fila').classList.toggle('lista', c.checked);
      hechas = cajas.filter((x) => x.checked).map((x) => Number(x.dataset.n));
      try { localStorage.setItem(clave, JSON.stringify(hechas)); } catch (e) { /* sin almacenamiento: no se recuerda */ }
      pintar();
    });
  }
  pintar();
  const estado = document.querySelector('[data-estado]');
  document.addEventListener('click', async (e) => {
    const boton = e.target.closest('button.copiar, button.copiar-tarea');
    if (!boton) return;
    const texto = boton.textContent;
    boton.disabled = true; boton.textContent = 'Copiando…';
    try {
      const r = await fetch(boton.dataset.url);
      if (!r.ok) throw new Error('estado ' + r.status);
      await navigator.clipboard.writeText(await r.text());
      boton.textContent = 'Copiado';
      if (estado && boton.classList.contains('copiar')) estado.textContent = 'Texto copiado. Pégalo en tu agente; las imágenes van en el .zip.';
      setTimeout(() => { boton.textContent = texto; boton.disabled = false; }, 2500);
    } catch (err) {
      const a = document.createElement('a');
      a.href = boton.dataset.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'No se pudo copiar solo: descargar el texto';
      boton.replaceWith(a);
    }
  });
})();// Poner a mano el nombre de un participante (WhatsApp solo da el de perfil). Aplica a los resúmenes nuevos.
document.addEventListener('click', (e) => {
  const boton = e.target.closest && e.target.closest('.renombrar');
  if (!boton) return;
  const item = boton.closest('li');
  const form = document.createElement('form');
  form.className = 'renombrar-form';
  const campo = document.createElement('input');
  campo.type = 'text'; campo.maxLength = 60; campo.value = boton.dataset.nombre; campo.setAttribute('aria-label', 'Nombre');
  const guardar = document.createElement('button');
  guardar.type = 'submit'; guardar.textContent = 'Guardar';
  const aviso = document.createElement('span');
  aviso.className = 'renombrar-aviso'; aviso.setAttribute('role', 'status');
  form.append(campo, guardar, aviso);
  item.replaceChildren(form);
  campo.focus(); campo.select();
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    guardar.disabled = true;
    try {
      const r = await fetch('/apodos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jid: boton.dataset.jid, nombre: campo.value }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar');
      aviso.textContent = 'Guardado. Vuelve a generar el resumen para que el texto lo use.';
      guardar.remove(); campo.disabled = true;
    } catch (err) { aviso.textContent = err.message; guardar.disabled = false; }
  });
});
