// Front: consume la API y dibuja cada sección. Todo el texto se inserta con textContent.
const $ = (s) => document.querySelector(s);
const pesosUf = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 2 });
const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const numero = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
const momento = (iso) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
const ESTADOS = { ok: 'Normal', reponer: 'Reponer', quiebre: 'Quiebre', exceso: 'Exceso', en_camino: 'En camino', recibida: 'Recibida' };

const guardado = {
  leer(clave, defecto) {
    try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; }
  },
  escribir(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento disponible */ }
  },
};

let tienda = guardado.leer('tienda', 'T01');
let conectado = guardado.leer('conectado', true);
let cola = guardado.leer('cola', []);
const carro = new Map();
let busqueda = '';
let turno = 0;

function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...hijos.flat().filter((h) => h !== null && h !== undefined && h !== false));
  return n;
}

function avisar(texto, error = false) {
  const a = el('div', { className: error ? 'error' : '' }, texto);
  $('#avisos').append(a);
  setTimeout(() => a.remove(), 4500);
}

async function api(ruta, cuerpo) {
  const r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined);
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error ?? 'Error'), { estado: r.status });
  return d;
}

// Ejecuta una acción, informa el resultado y vuelve a dibujar.
async function accion(fn) {
  try {
    const mensaje = await fn();
    if (mensaje) avisar(mensaje);
  } catch (e) {
    avisar(e.estado ? e.message : 'No hay respuesta del servidor', true);
  }
  await dibujar();
}

const estado = (e) => el('span', { className: `estado ${e}` }, ESTADOS[e]);
const cifra = (valor, texto) => el('div', { className: 'cifra' }, el('b', {}, valor), el('span', {}, texto));
const tarjeta = (titulo, ...hijos) => el('section', { className: 'tarjeta' }, el('h2', {}, titulo), ...hijos);
const vacio = (texto) => el('p', { className: 'vacio' }, texto);

function tabla(columnas, filas) {
  const derecha = (i) => (columnas[i].startsWith('#') ? 'num' : '');
  return el('div', { className: 'tabla' }, el('table', {},
    el('thead', {}, el('tr', {}, columnas.map((c, i) => el('th', { className: derecha(i), scope: 'col' }, c.replace('#', ''))))),
    el('tbody', {}, filas.map((f) => el('tr', {}, f.map((v, i) => el('td', { className: derecha(i) }, v)))))));
}

const producto = (p) => el('div', {}, p.nombre, el('small', {}, p.sku));

function grafico(serie) {
  const NS = 'http://www.w3.org/2000/svg';
  const crear = (tag, atributos, texto) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
    if (texto !== undefined) n.textContent = texto;
    return n;
  };
  const max = Math.max(1, ...serie.map((s) => s.unidades));
  const svg = crear('svg', { viewBox: '0 0 700 240', role: 'img', 'aria-label': 'Unidades vendidas por día en los últimos 14 días' });
  serie.forEach((s, i) => {
    const alto = (s.unidades / max) * 180;
    const x = i * 50 + 8;
    const barra = crear('rect', { x, y: 205 - alto, width: 34, height: alto, rx: 4, class: i === serie.length - 1 ? 'hoy' : '' });
    barra.append(crear('title', {}, `${s.fecha}: ${s.unidades} unidades`));
    svg.append(barra,
      crear('text', { x: x + 17, y: 198 - alto, 'text-anchor': 'middle' }, s.unidades),
      crear('text', { x: x + 17, y: 224, 'text-anchor': 'middle' }, `${s.fecha.slice(8)}/${s.fecha.slice(5, 7)}`));
  });
  return svg;
}

const vistas = {
  async panel() {
    const r = await api(`/api/resumen?tienda=${tienda}`);
    return [
      el('div', { className: 'cifras' },
        cifra(numero.format(r.unidades), 'unidades en stock'), cifra(pesos.format(r.valor), 'inventario a precio de venta'),
        cifra(r.porReponer, 'productos por reponer'), cifra(r.quiebres, 'quiebres de stock'),
        cifra(numero.format(r.ventasHoy), 'unidades vendidas hoy'), cifra(r.merma, 'unidades de merma registradas')),
      el('div', { className: 'dos' },
        tarjeta('Ventas de los últimos 14 días', grafico(r.serie)),
        tarjeta('Alertas de reposición', r.alertas.length
          ? tabla(['Producto', '#Stock', '#Días', 'Estado'], r.alertas.slice(0, 8).map((p) => [producto(p), p.cantidad, numero.format(p.cobertura ?? 0), estado(p.estado)]))
          : vacio('No hay productos por reponer.'))),
    ];
  },

  async venta() {
    const inv = await api(`/api/inventario?tienda=${tienda}`);
    const reservado = (sku) => cola.filter((v) => v.tienda === tienda).flatMap((v) => v.items).filter((i) => i.sku === sku).reduce((s, i) => s + i.cantidad, 0);
    const libre = (p) => p.cantidad - reservado(p.sku) - (carro.get(p.sku) ?? 0);
    const catalogo = el('div', { className: 'productos' });
    const llenar = () => catalogo.replaceChildren(...inv
      .filter((p) => `${p.nombre} ${p.sku} ${p.categoria}`.toLowerCase().includes(busqueda.toLowerCase()))
      .map((p) => el('button', { type: 'button', className: 'producto', disabled: libre(p) <= 0, onclick: () => { carro.set(p.sku, (carro.get(p.sku) ?? 0) + 1); dibujar(); } },
        el('span', {}, p.nombre), el('b', {}, pesos.format(p.precio)), el('small', {}, `${Math.max(0, libre(p))} disponibles`))));
    llenar();
    const lineas = [...carro].map(([sku, q]) => ({ p: inv.find((x) => x.sku === sku), q }));
    const total = lineas.reduce((s, l) => s + l.q * l.p.precio, 0);
    const cambiar = (sku, d) => { const q = carro.get(sku) + d; if (q > 0) carro.set(sku, q); else carro.delete(sku); dibujar(); };
    const pendientes = cola.filter((v) => v.tienda === tienda).length;
    return [el('div', { className: 'dos' },
      tarjeta('Productos',
        el('input', { type: 'search', placeholder: 'Buscar por nombre, código o categoría', 'aria-label': 'Buscar producto', value: busqueda, oninput: (e) => { busqueda = e.target.value; llenar(); } }),
        catalogo),
      tarjeta('Venta actual',
        lineas.length ? lineas.map((l) => el('div', { className: 'linea' },
          el('div', {}, l.p.nombre, el('div', {}, pesos.format(l.q * l.p.precio))),
          el('div', { className: 'cantidad' },
            el('button', { type: 'button', className: 'boton claro', 'aria-label': `Quitar una unidad de ${l.p.nombre}`, onclick: () => cambiar(l.p.sku, -1) }, '−'),
            el('b', {}, l.q),
            el('button', { type: 'button', className: 'boton claro', 'aria-label': `Agregar una unidad de ${l.p.nombre}`, disabled: libre(l.p) <= 0, onclick: () => cambiar(l.p.sku, 1) }, '+'))))
          : vacio('Elija productos para armar la venta.'),
        el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, pesos.format(total))),
        el('button', { type: 'button', className: 'boton oro ancho', disabled: !lineas.length, onclick: cobrar }, conectado ? 'Registrar venta' : 'Guardar venta sin conexión'),
        pendientes ? el('p', { className: 'cola' }, `${pendientes} venta(s) en cola local. Se envían al reconectar.`) : null))];
  },

  async inventario() {
    const inv = await api(`/api/inventario?tienda=${tienda}`);
    return [tarjeta('Stock perpetuo por producto', tabla(
      ['Producto', 'Categoría', '#Stock', '#En camino', '#Punto de reorden', '#Venta diaria prevista', '#Días de cobertura', 'Estado'],
      inv.map((p) => [producto(p), p.categoria, p.cantidad, p.enCamino, p.puntoReorden, numero.format(p.ventaDiaria), p.cobertura === null ? 'Sin ventas' : numero.format(p.cobertura), estado(p.estado)])))];
  },

  async reposicion() {
    const [inv, ords] = await Promise.all([api(`/api/inventario?tienda=${tienda}`), api(`/api/ordenes?tienda=${tienda}`)]);
    const sugeridas = inv.filter((p) => p.sugerido > 0);
    return [
      tarjeta('Órdenes sugeridas', sugeridas.length ? tabla(['Producto', '#Stock', '#Demanda 7 días', '#Cantidad', 'Decisión'], sugeridas.map((p) => {
        const campo = el('input', { type: 'number', min: 1, max: 9999, value: p.sugerido, 'aria-label': `Cantidad a pedir de ${p.nombre}` });
        return [producto(p), p.cantidad, p.pronostico.reduce((a, b) => a + b, 0), campo,
          el('button', { type: 'button', className: 'boton', disabled: !conectado, onclick: () => accion(async () => {
            await api('/api/ordenes', { tienda, sku: p.sku, cantidad: Number(campo.value) });
            return `Orden aprobada: ${p.nombre}`;
          }) }, 'Aprobar')];
      })) : vacio('No hay órdenes pendientes de decisión.')),
      tarjeta('Órdenes aprobadas', ords.length ? tabla(['Orden', 'Producto', '#Cantidad', 'Aprobada', 'Estado', 'Recepción'], ords.map((o) => [
        `OC ${o.id}`, producto(o), o.cantidad, momento(o.creada), estado(o.estado),
        o.estado === 'en_camino'
          ? el('button', { type: 'button', className: 'boton claro', disabled: !conectado, onclick: () => accion(async () => { await api(`/api/ordenes/${o.id}/recibir`, {}); return `Mercadería recibida: ${o.nombre}`; }) }, 'Recibir')
          : momento(o.recibida),
      ])) : vacio('Todavía no se aprueban órdenes.')),
    ];
  },

  async conteo() {
    const [inv, motivos] = await Promise.all([api(`/api/inventario?tienda=${tienda}`), api('/api/motivos')]);
    const sel = el('select', {}, inv.map((p) => el('option', { value: p.sku }, `${p.nombre} (sistema: ${p.cantidad})`)));
    const fisico = el('input', { type: 'number', min: 0, max: 99999, required: true });
    const motivo = el('select', {}, motivos.map((m) => el('option', {}, m)));
    const form = el('form', { className: 'fila', onsubmit: (e) => {
      e.preventDefault();
      accion(async () => {
        const r = await api('/api/conteos', { tienda, sku: sel.value, fisico: Number(fisico.value), motivo: motivo.value });
        return r.diferencia === 0 ? 'El conteo coincide con el sistema' : `Stock ajustado en ${r.diferencia > 0 ? '+' : ''}${r.diferencia} unidades`;
      });
    } },
      el('label', {}, 'Producto', sel), el('label', {}, 'Unidades contadas', fisico), el('label', {}, 'Motivo si hay diferencia', motivo),
      el('button', { type: 'submit', className: 'boton', disabled: !conectado }, 'Registrar conteo'));
    return [tarjeta('Conteo cíclico', form), tarjeta('Productos sugeridos para contar', tabla(['Producto', '#Stock en sistema', '#Venta diaria prevista'],
      [...inv].sort((a, b) => b.ventaDiaria * b.precio - a.ventaDiaria * a.precio).slice(0, 5).map((p) => [producto(p), p.cantidad, numero.format(p.ventaDiaria)])))];
  },

  async movimientos() {
    const m = await api(`/api/movimientos?tienda=${tienda}`);
    const tipos = { venta: 'Venta', recepcion: 'Recepción', ajuste: 'Ajuste' };
    return [tarjeta('Últimos movimientos', m.length ? tabla(['Fecha', 'Tipo', 'Producto', '#Unidades', 'Detalle'],
      m.map((x) => [momento(x.hora), tipos[x.tipo], producto(x), x.cantidad > 0 ? `+${x.cantidad}` : x.cantidad, x.detalle]))
      : vacio('Las ventas, recepciones y ajustes aparecerán aquí.'))];
  },
};

async function cobrar() {
  const venta = { txId: crypto.randomUUID(), tienda, items: [...carro].map(([sku, cantidad]) => ({ sku, cantidad })) };
  await accion(async () => {
    if (!conectado) {
      cola.push(venta);
      guardado.escribir('cola', cola);
      carro.clear();
      return 'Venta guardada en la cola local';
    }
    const r = await api('/api/ventas', venta);
    carro.clear();
    return `Venta registrada por ${pesos.format(r.total)}`;
  });
}

// Envía la cola en orden. Repetir un envío no descuenta dos veces porque cada venta tiene identificador.
async function sincronizar() {
  let enviadas = 0;
  while (conectado && cola.length) {
    try {
      await api('/api/ventas', cola[0]);
      enviadas++;
    } catch (e) {
      if (!e.estado || e.estado >= 500) { avisar('No hay respuesta del servidor. La cola se conserva.', true); break; }
      avisar(`Venta rechazada: ${e.message}`, true);
    }
    cola.shift();
    guardado.escribir('cola', cola);
  }
  if (enviadas) avisar(`${enviadas} venta(s) en cola enviadas`);
}

function seccion() {
  const s = location.hash.slice(1);
  return Object.hasOwn(vistas, s) ? s : 'panel';
}

async function dibujar() {
  const mio = ++turno;
  const s = seccion();
  for (const a of $('#menu').children) a.toggleAttribute('aria-current', false);
  const activo = $(`#menu a[href="#${s}"]`);
  activo.setAttribute('aria-current', 'page');
  $('#titulo').textContent = activo.textContent;
  const boton = $('#enlace');
  boton.textContent = conectado ? 'Conectado' : `Sin conexión (${cola.length} en cola)`;
  boton.className = `boton ${conectado ? 'claro' : 'sin'}`;
  boton.setAttribute('aria-pressed', String(!conectado));
  try {
    const nodos = await vistas[s]();
    if (mio === turno) $('#vista').replaceChildren(...nodos);
  } catch {
    if (mio === turno) $('#vista').replaceChildren(tarjeta('Sin respuesta', vacio('No se pudo consultar el servidor. Revise que esté en ejecución.')));
  }
}

async function iniciar() {
  const tiendas = await api('/api/tiendas');
  if (!tiendas.some((t) => t.id === tienda)) tienda = tiendas[0].id;
  const sel = $('#tienda');
  sel.replaceChildren(...tiendas.map((t) => el('option', { value: t.id }, `${t.id} ${t.nombre}`)));
  sel.value = tienda;
  sel.addEventListener('change', () => { tienda = sel.value; guardado.escribir('tienda', tienda); carro.clear(); dibujar(); });
  $('#enlace').addEventListener('click', async () => {
    conectado = !conectado;
    guardado.escribir('conectado', conectado);
    await sincronizar();
    dibujar();
  });
  addEventListener('hashchange', dibujar);
  await sincronizar();
  await dibujar();
  // Actualiza el panel para mostrar las ventas que llegan desde otros puntos de venta.
  setInterval(() => { if (seccion() === 'panel' && !document.hidden) dibujar(); }, 5000);
  const uf = await api('/api/uf').catch(() => ({ disponible: false }));
  $('#uf').textContent = uf.disponible ? `UF ${pesosUf.format(uf.valor)} (${uf.fuente})` : 'UF no disponible';
}

iniciar().catch(() => avisar('No hay respuesta del servidor', true));
