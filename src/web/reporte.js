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
})();