// Enviar y descartar respuestas. Delegado: el detalle del chat se reemplaza sin recargar.
(() => {
  if (window.__responder) return;
  window.__responder = true;
  const post = (ruta, cuerpo) => fetch(ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  // Lo escrito y sin enviar se guarda por chat: cambiar de chat no lo pierde.
  const llave = (form) => 'respuesta:' + form.dataset.chat;
  const guardado = (form) => { try { return JSON.parse(sessionStorage.getItem(llave(form))); } catch { return null; } };
  const guardar = (form, v) => { try { if (v) sessionStorage.setItem(llave(form), JSON.stringify(v)); else sessionStorage.removeItem(llave(form)); } catch { /* sin almacenamiento */ } };
  window.restaurarRespuesta = () => {
    document.querySelectorAll('form.form-responder').forEach((form) => {
      const v = guardado(form);
      // Si el borrador cambió, manda el nuevo.
      if (!v || v.borrador !== (form.dataset.borrador || '')) return;
      form.elements.texto.value = v.texto;
      if (v.intento) form.dataset.intento = v.intento;
      const caja = form.closest('details');
      if (caja) caja.open = true;
    });
  };
  const recordar = (form) => guardar(form, form.elements.texto.value ? { texto: form.elements.texto.value, borrador: form.dataset.borrador || '', intento: form.dataset.intento } : null);
  document.addEventListener('input', (e) => {
    const form = e.target.closest && e.target.closest('form.form-responder');
    if (!form) return;
    delete form.dataset.intento;
    recordar(form);
  });
  // Si ya se cambió de chat, el resultado se avisa encima de la pantalla.
  function avisar(form, texto) {
    const estado = form.querySelector('[role=status]');
    if (form.isConnected) { estado.textContent = texto; return; }
    const aviso = document.createElement('p');
    aviso.className = 'aviso-envio';
    aviso.setAttribute('role', 'alert');
    aviso.textContent = texto;
    aviso.addEventListener('click', () => aviso.remove());
    document.body.append(aviso);
  }
  // Quita el borrador de la caja: lo que se escriba después es un mensaje nuevo.
  function soltar(form) {
    delete form.dataset.borrador;
    delete form.dataset.intento;
    guardar(form, null);
    form.elements.texto.value = '';
    const d = form.querySelector('[data-descartar]');
    if (d) d.remove();
  }
  async function hacer(form, ruta, cuerpo, hecho, sinRed) {
    const botones = form.querySelectorAll('button');
    botones.forEach((b) => { b.disabled = true; });
    form.querySelector('[role=status]').textContent = '';
    try {
      const r = await post(ruta, cuerpo).catch(() => null);
      if (!r) throw new Error(sinRed);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo. Recarga la página.');
      soltar(form);
      if (form.isConnected) avisar(form, hecho);
    } catch (e) {
      avisar(form, e.message);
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
    // El mismo intento se repite si se cortó la red: el servicio no lo manda dos veces.
    if (!id) { form.dataset.intento = form.dataset.intento || Date.now().toString(36) + Math.random().toString(36).slice(2); recordar(form); }
    hacer(form, '/enviar', id ? { id, texto } : { chat: form.dataset.chat, texto, intento: form.dataset.intento }, 'Enviado.', 'Se cortó la conexión y puede que sí haya salido. Revisa WhatsApp antes de reintentar.');
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-descartar]');
    if (b) hacer(b.closest('form'), '/borradores/descartar', { id: b.dataset.descartar }, 'Descartado.', 'Sin conexión: no se descartó.');
  });
  window.restaurarRespuesta();
})();
