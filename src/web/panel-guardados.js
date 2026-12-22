// Pantalla «Guardados»: filtrar sin red, copiar comandos y marcar o reintentar cada ficha.
(() => {
  const lista = document.querySelector('.g-lista');
  if (!lista) return;
  const buscar = document.getElementById('g-buscar');
  const sinVer = document.getElementById('g-sin-ver');
  const sinAcentos = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtrar = () => {
    const q = sinAcentos(buscar.value.trim());
    const tipo = document.querySelector('input[name="g-tipo"]:checked').value;
    let quedan = 0;
    lista.querySelectorAll('.g-tarjeta').forEach((li) => {
      li.hidden = Boolean((q && !sinAcentos(li.dataset.buscar).includes(q)) || (tipo && li.dataset.tipo !== tipo) || (sinVer.checked && li.classList.contains('visto')));
      if (!li.hidden) quedan += 1;
    });
    document.getElementById('g-vacio').hidden = quedan > 0;
  };
  buscar.addEventListener('input', filtrar);
  sinVer.addEventListener('change', filtrar);
  document.querySelectorAll('input[name="g-tipo"]').forEach((r) => r.addEventListener('change', filtrar));
  lista.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copiar !== undefined) {
      try { await navigator.clipboard.writeText(b.dataset.copiar); b.textContent = 'Copiado'; } catch { b.textContent = 'Selecciónalo y copia'; }
      setTimeout(() => { b.textContent = 'Copiar'; }, 2000);
      return;
    }
    const li = b.closest('.g-tarjeta');
    const accion = b.dataset.accion;
    const estado = li.querySelector('[role=status]');
    b.disabled = true;
    try {
      const r = await fetch('/guardados/accion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: li.dataset.id, accion }) });
      if (!r.ok) throw new Error('No se pudo');
      if (accion === 'visto' || accion === 'no-visto') {
        const visto = accion === 'visto';
        li.classList.toggle('visto', visto);
        b.dataset.accion = visto ? 'no-visto' : 'visto';
        b.textContent = visto ? 'Visto ✓' : 'Ya lo vi';
        b.disabled = false;
      } else {
        estado.textContent = 'En cola. Recarga en un momento.';
      }
    } catch (err) {
      estado.textContent = err.message;
      b.disabled = false;
    }
  });
})();
