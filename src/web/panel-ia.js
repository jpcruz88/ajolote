(() => {
  const caja = document.getElementById('ia');
  if (!caja) return;
  const texto = (etiqueta, clase, valor) => {
    const e = document.createElement(etiqueta); e.className = clase; e.textContent = valor; return e;
  };
  function pintar(proveedores) {
    const primero = proveedores.find((p) => p.listo);
    const resumen = document.createElement('summary');
    resumen.append(texto('span', 'uso-titulo', 'Proveedor de IA · ' + (primero ? primero.nombre : 'ninguno')),
      texto('span', 'uso-hoy', 'Si falla, sigue el siguiente'));
    const lista = document.createElement('ol');
    proveedores.forEach((p, i) => {
      const li = document.createElement('li');
      li.append(texto('span', '', p.listo ? p.nombre : p.nombre + ' (sin clave en .env)'));
      if (i > 0) {
        const subir = texto('button', 'subir', 'Subir');
        subir.type = 'button';
        subir.setAttribute('aria-label', 'Subir ' + p.nombre);
        subir.addEventListener('click', () => guardar(proveedores, i));
        li.append(subir);
      }
      lista.append(li);
    });
    const det = document.createElement('details');
    det.open = !!caja.querySelector('details[open]');
    det.append(resumen, lista);
    caja.replaceChildren(det);
    caja.hidden = false;
  }
  async function guardar(proveedores, i) {
    const orden = proveedores.map((p) => p.id);
    [orden[i - 1], orden[i]] = [orden[i], orden[i - 1]];
    const r = await fetch('/ia', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orden }) });
    if (r.ok) pintar((await r.json()).proveedores);
  }
  fetch('/ia').then((r) => r.ok && r.json()).then((v) => { if (v && v.proveedores.length) pintar(v.proveedores); }).catch(() => {});
})();
