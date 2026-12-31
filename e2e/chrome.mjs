// Chrome tarda en abrir su puerto de depuración, sobre todo en el CI: se le pregunta hasta que contesta.
export async function paginaDeChrome(puerto, { intentos = 120, pausa = 250 } = {}) {
  for (let i = 0; i < intentos; i++) {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const pagina = lista.find((t) => t.type === 'page');
      if (pagina) return pagina.webSocketDebuggerUrl;
    } catch { /* todavía no escucha */ }
    await new Promise((r) => setTimeout(r, pausa));
  }
  throw new Error(`Chrome no abrió el puerto ${puerto}`);
}
