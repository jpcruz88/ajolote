// Pantalla «Nombres»: cada persona con el nombre de WhatsApp y un campo para el propio. Se guarda al enviar.
(() => {
  const lista = document.getElementById('nombres-lista');
  const buscar = document.getElementById('nombres-buscar');
  const pendientes = document.getElementById('nombres-pendientes');
  const filtrar = () => {
    const q = buscar.value.trim().toLowerCase();
    lista.querySelectorAll('.nombre-fila').forEach((li) => {
      const sinNombre = !li.querySelector('input').value.trim();
      li.hidden = (q && !li.dataset.buscar.includes(q)) || (pendientes.checked && !sinNombre);
    });
  };
  buscar.addEventListener('input', filtrar);
  pendientes.addEventListener('change', filtrar);
  lista.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const campo = form.querySelector('input');
    const boton = form.querySelector('button');
    const estado = form.querySelector('[role=status]');
    boton.disabled = true;
    estado.textContent = 'Guardando…';
    try {
      const r = await fetch('/apodos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jid: campo.dataset.jid, nombre: campo.value }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar');
      const titulo = form.closest('.nombre-fila').querySelector('strong');
      titulo.textContent = campo.value.trim() || titulo.dataset.original || titulo.textContent;
      estado.textContent = campo.value.trim() ? 'Guardado' : 'Quitado';
    } catch (err) {
      estado.textContent = err.message;
    } finally {
      boton.disabled = false;
    }
  });
})();
