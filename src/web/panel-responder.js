// Enviar y descartar respuestas. Delegado: el detalle del chat se reemplaza sin recargar.
(() => {
  if (window.__responder) return;
  window.__responder = true;
  const post = (ruta, cuerpo) => fetch(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  // Quita el borrador de la caja: lo que se escriba después es un mensaje nuevo.
  function soltar(form) {
    delete form.dataset.borrador;
    form.elements.texto.value = '';
    const d = form.querySelector('[data-descartar]');
    if (d) d.remove();
  }
  async function hacer(form, ruta, cuerpo, hecho) {
    const estado = form.querySelector('[role=status]');
    const botones = form.querySelectorAll('button');
    botones.forEach((b) => { b.disabled = true; });
    estado.textContent = '';
    try {
      const r = await post(ruta, cuerpo);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo. Recarga la página.');
      soltar(form);
      estado.textContent = hecho;
    } catch (e) {
      estado.textContent = e.message;
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  }
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('form.form-responder');
    if (!form) return;
    e.preventDefault();
    const texto = form.elements.texto.value;
    const id = form.dataset.borrador;
    hacer(form, '/enviar', id ? { id, texto } : { chat: form.dataset.chat, texto }, 'Enviado.');
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-descartar]');
    if (b) hacer(b.closest('form'), '/borradores/descartar', { id: b.dataset.descartar }, 'Descartado.');
  });
})();
