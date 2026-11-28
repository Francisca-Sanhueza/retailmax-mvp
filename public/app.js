// Arranque, navegación y envío de la cola sin conexión.
import { $, app, guardado, el, api, accion, avisar, tarjeta, vacio } from './ui.js';
import { vistas } from './vistas.js';
import { control } from './control.js';

const TODAS = { ...vistas, ...control };
const BAJADAS = {
  panel: 'Lo importante de la tienda y de la cadena',
  venta: 'Cada venta o devolución mueve el stock al instante',
  inventario: 'Cuánto hay y para cuántos días alcanza',
  reposicion: 'El sistema sugiere y una persona aprueba',
  conteo: 'Compare lo contado con lo que dice el sistema',
  demanda: 'Predicción, calidad del historial y promociones',
  sap: 'Envío a SAP, conciliación y excepciones (simulado)',
  movimientos: 'Historial de cada cambio de stock',
  auditoria: 'Quién hizo qué, y qué se le negó',
};
let turno = 0;

// Envía la cola en orden. Repetir un envío no descuenta dos veces porque cada transacción tiene identificador.
async function sincronizar() {
  let enviadas = 0;
  while (app.conectado && app.cola.length) {
    try {
      await api(app.cola[0].tipo === 'devolucion' ? '/api/devoluciones' : '/api/ventas', app.cola[0]);
      enviadas++;
    } catch (e) {
      if (!e.estado || [403, 429].includes(e.estado) || e.estado >= 500) { avisar(`La cola se conserva. ${e.estado ? e.message : 'Sin respuesta del servidor'}`, true); break; }
      avisar(`Transacción rechazada: ${e.message}`, true);
    }
    app.cola.shift();
    guardado.escribir('cola', app.cola);
  }
  if (enviadas) avisar(`${enviadas} transacción(es) en cola enviadas`);
}

function seccion() {
  const s = location.hash.slice(1);
  return Object.hasOwn(TODAS, s) ? s : 'panel';
}

app.dibujar = async () => {
  const mio = ++turno;
  const s = seccion();
  const activo = $(`#menu a[href="#${s}"]`);
  for (const a of $('#menu').children) {
    if (a === activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#titulo').textContent = activo.textContent.trim();
  $('#bajada').textContent = BAJADAS[s];
  const enlace = $('#enlace');
  enlace.textContent = app.conectado ? 'En línea' : `Sin conexión (${app.cola.length} en cola)`;
  enlace.className = `enlace ${app.conectado ? '' : 'sin'}`;
  enlace.setAttribute('aria-pressed', String(!app.conectado));
  let nodos;
  try {
    nodos = await TODAS[s]();
  } catch {
    nodos = [tarjeta('Sin respuesta', vacio('No se pudo consultar el servidor. Revise que esté en ejecución.'))];
  }
  if (mio !== turno) return;
  const foco = document.activeElement?.dataset?.foco;
  $('#vista').replaceChildren(...nodos);
  if (foco) $(`[data-foco="${CSS.escape(foco)}"]`)?.focus();
};

async function iniciar() {
  const [tiendas, perfiles] = await Promise.all([api('/api/tiendas'), api('/api/perfiles')]);
  if (!tiendas.some((t) => t.id === app.tienda)) app.tienda = tiendas[0].id;
  if (!perfiles.some((p) => p.id === app.perfil)) app.perfil = 'admin';
  const llenar = (id, lista, texto, valor, alCambiar) => {
    const sel = $(id);
    sel.replaceChildren(...lista.map((x) => el('option', { value: x.id }, texto(x))));
    sel.value = valor;
    sel.addEventListener('change', () => { alCambiar(sel.value); app.dibujar(); });
  };
  llenar('#tienda', tiendas, (t) => `${t.id} ${t.nombre}`, app.tienda, (v) => { app.tienda = v; guardado.escribir('tienda', v); app.carro.clear(); });
  llenar('#perfil', perfiles, (p) => p.nombre, app.perfil, (v) => { app.perfil = v; guardado.escribir('perfil', v); });
  $('#enlace').addEventListener('click', async () => {
    app.conectado = !app.conectado;
    guardado.escribir('conectado', app.conectado);
    await sincronizar();
    app.dibujar();
  });
  $('#reiniciar').addEventListener('click', () => {
    if (!confirm('Se borran las ventas, órdenes y ajustes registrados. ¿Volver a los datos de ejemplo?')) return;
    accion(async () => {
      await api('/api/reiniciar', {});
      app.carro.clear();
      app.cola = [];
      app.ultima = null;
      app.conectado = true;
      guardado.escribir('cola', app.cola);
      guardado.escribir('conectado', true);
      return 'Datos de ejemplo restaurados';
    });
  });
  addEventListener('hashchange', () => { app.filtro.texto = ''; app.dibujar(); scrollTo(0, 0); });
  await sincronizar();
  await app.dibujar();
  // Actualiza el panel para mostrar las ventas que llegan desde otros puntos de venta.
  setInterval(() => {
    if (seccion() === 'panel' && !document.hidden && document.activeElement?.tagName !== 'SELECT') app.dibujar();
  }, 5000);
  const uf = await api('/api/uf').catch(() => ({ disponible: false }));
  const formato = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 2 });
  $('#uf').textContent = uf.disponible ? `UF ${formato.format(uf.valor)} (${uf.fuente})` : 'UF no disponible';
}

iniciar().catch(() => avisar('No hay respuesta del servidor', true));
