(() => {
  const caja = document.getElementById('ia');
  if (!caja) return;
  const nodo = (etiqueta, clase, valor) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (valor !== undefined) e.textContent = valor;
    return e;
  };
  const enviar = (ruta, cuerpo) => fetch(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });

  // Una llamada que devuelve la lista nueva de proveedores (nunca trae claves, solo los últimos 4 caracteres).
  async function aplicar(ruta, cuerpo, aviso) {
    const r = await enviar(ruta, cuerpo).catch(() => null);
    const v = r && await r.json().catch(() => ({}));
    if (r && r.ok) return pintar(v.proveedores);
    aviso.textContent = (v && v.error) || 'No se pudo guardar. Intenta de nuevo.';
  }

  function fila(p, i, todos) {
    const li = nodo('li');
    const cab = nodo('div', 'ia-cab');
    cab.append(nodo('strong', '', p.nombre), nodo('span', p.listo ? 'ia-ok' : 'ia-falta', p.listo ? 'Lista ' + p.mascara : 'Sin clave'));
    if (i > 0) {
      const subir = nodo('button', 'subir', 'Subir');
      subir.type = 'button';
      subir.setAttribute('aria-label', 'Subir ' + p.nombre);
      subir.addEventListener('click', () => {
        const orden = todos.map((x) => x.id);
        [orden[i - 1], orden[i]] = [orden[i], orden[i - 1]];
        aplicar('/ia', { orden }, aviso(li));
      });
      cab.append(subir);
    }
    const form = nodo('form', 'ia-clave');
    const campo = nodo('input');
    campo.type = 'password';
    campo.autocomplete = 'off';
    campo.placeholder = p.listo ? 'Cambiar clave' : 'Pega la clave de ' + p.nombre;
    campo.setAttribute('aria-label', 'Clave de ' + p.nombre);
    const guardar = nodo('button', 'subir', 'Guardar');
    guardar.type = 'submit';
    form.append(campo, guardar);
    if (p.listo) {
      const quitar = nodo('button', 'subir quitar', 'Quitar');
      quitar.type = 'button';
      quitar.addEventListener('click', () => aplicar('/ia/clave', { id: p.id, clave: '' }, aviso(li)));
      form.append(quitar);
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (campo.value.trim()) aplicar('/ia/clave', { id: p.id, clave: campo.value.trim() }, aviso(li));
    });
    li.append(cab, form, nodo('p', 'ia-aviso'));
    li.querySelector('.ia-aviso').setAttribute('role', 'alert');
    return li;
  }
  const aviso = (li) => li.querySelector('.ia-aviso');

  function pintar(proveedores) {
    const primero = proveedores.find((p) => p.listo);
    const resumen = nodo('summary');
    resumen.append(nodo('span', 'uso-titulo', 'Proveedor de IA · ' + (primero ? primero.nombre : 'sin clave')),
      nodo('span', 'uso-hoy', 'Si falla, sigue el siguiente'));
    const lista = nodo('ol');
    proveedores.forEach((p, i) => lista.append(fila(p, i, proveedores)));
    const det = nodo('details');
    det.open = caja.hasAttribute('data-abierto') || !!caja.querySelector('details[open]');
    det.append(resumen, lista);
    caja.replaceChildren(det);
    caja.hidden = false;
  }
  fetch('/ia').then((r) => r.ok && r.json()).then((v) => { if (v && v.proveedores.length) pintar(v.proveedores); }).catch(() => {});
})();
