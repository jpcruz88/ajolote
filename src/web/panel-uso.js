(() => {
  const caja = document.getElementById('uso');
  if (!caja) return;
  const NOMBRES = { transcripcion: 'Transcripciones', resumen: 'Resúmenes', imagen: 'Imágenes', video: 'Videos' };
  const dolares = (n) => n > 0 && n < 0.01 ? 'menos de US$ 0.01' : 'US$ ' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  async function leer() {
    try {
      const r = await fetch('/uso', { headers: { accept: 'application/json' } });
      if (!r.ok) return;
      const v = await r.json();
      if (!v.mes || v.mes.llamadas === 0) { caja.hidden = true; return; }
      const filas = Object.entries(v.mes.porTipo).sort((a, b) => b[1].costo - a[1].costo).map(([tipo, t]) => {
        const li = document.createElement('li');
        const a = document.createElement('span'); a.textContent = NOMBRES[tipo] || tipo;
        const b = document.createElement('span'); b.textContent = t.llamadas + ' · ' + dolares(t.costo);
        li.append(a, b);
        return li;
      });
      const titulo = document.createElement('span'); titulo.className = 'uso-titulo';
      titulo.textContent = 'IA este mes · ' + dolares(v.mes.costo);
      const hoy = document.createElement('span'); hoy.className = 'uso-hoy';
      hoy.textContent = 'Hoy ' + dolares(v.hoy.costo);
      const resumen = document.createElement('summary'); resumen.append(titulo, hoy);
      const lista = document.createElement('ul'); lista.append(...filas);
      const nota = document.createElement('p'); nota.className = 'uso-nota';
      nota.textContent = 'Estimado con precios de lista.';
      const det = document.createElement('details');
      det.open = caja.hasAttribute('data-abierto') || !!caja.querySelector('details[open]'); // un refresco no cierra lo que el usuario abrió
      det.append(resumen, lista, nota);
      caja.replaceChildren(det);
      caja.hidden = false;
    } catch { /* el gasto es un extra: si falla, el bloque no estorba */ }
  }
  leer();
  setInterval(leer, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) leer(); });
})();
