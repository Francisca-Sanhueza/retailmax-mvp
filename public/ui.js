// Piezas compartidas por las vistas. Todo el texto se inserta con textContent.
export const $ = (s) => document.querySelector(s);
export const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
export const numero = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
export const momento = (iso) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
const ESTADOS = {
  ok: 'Normal', reponer: 'Reponer', quiebre: 'Quiebre', exceso: 'Exceso', en_camino: 'En camino', recibida: 'Recibida',
  abierta: 'Abierta', resuelta: 'Resuelta', Permitido: 'Permitido', Denegado: 'Denegado', Rechazado: 'Rechazado',
};

export const guardado = {
  leer(clave, defecto) {
    try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; }
  },
  escribir(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento disponible */ }
  },
};

export const app = {
  tienda: guardado.leer('tienda', 'T01'),
  perfil: guardado.leer('perfil', 'admin'),
  conectado: guardado.leer('conectado', true),
  cola: guardado.leer('cola', []),
  carro: new Map(),
  filtro: { texto: '', categoria: 'Todo', tipo: 'Todo', modo: 'venta', sku: '', promoSku: '' },
  dibujar: async () => {},
};

const agregar = (n, hijos) => n.append(...hijos.flat(Infinity).filter((h) => h !== null && h !== undefined && h !== false));

export function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  agregar(n, hijos);
  return n;
}

export function svg(tag, atributos = {}, ...hijos) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
  agregar(n, hijos);
  return n;
}

export function avisar(texto, error = false) {
  const a = el('div', { className: error ? 'error' : '' }, texto);
  $('#avisos').append(a);
  setTimeout(() => a.remove(), 4000);
}

export async function api(ruta, cuerpo) {
  const cabeceras = { 'X-Perfil': app.perfil };
  const r = await fetch(ruta, cuerpo
    ? { method: 'POST', headers: { ...cabeceras, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }
    : { headers: cabeceras });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error ?? 'Error'), { estado: r.status });
  return d;
}

export const enTienda = (recurso) => api(`/api/${recurso}?tienda=${app.tienda}`);

// Ejecuta una acción, informa el resultado y vuelve a dibujar.
export async function accion(fn) {
  try {
    const mensaje = await fn();
    if (mensaje) avisar(mensaje);
  } catch (e) {
    avisar(e.estado ? e.message : 'No hay respuesta del servidor', true);
  }
  await app.dibujar();
}

export const boton = (texto, alPulsar, props = {}) => el('button', { type: 'button', className: 'boton', onclick: alPulsar, ...props }, texto);
export const insignia = (e) => el('span', { className: `estado ${e.toLowerCase()}` }, ESTADOS[e] ?? e);
export const tarjeta = (titulo, ...hijos) => el('section', { className: 'tarjeta' }, titulo && el('h2', {}, titulo), ...hijos);
export const vacio = (texto) => el('p', { className: 'vacio' }, texto);
export const sello = (categoria) => el('span', { className: `sello ${categoria.normalize('NFD').replace(/\p{M}/gu, '').split(' ')[0].toLowerCase()}`, 'aria-hidden': 'true' }, categoria[0]);
export const producto = (p) => el('div', { className: 'producto-celda' }, p.categoria && sello(p.categoria), el('div', {}, p.nombre, el('small', {}, p.sku)));
export const coincide = (p) => `${p.nombre} ${p.sku} ${p.categoria}`.toLowerCase().includes(app.filtro.texto.toLowerCase());
export const icono = (seccion) => el('span', { className: 'icono' }, $(`#menu a[href="#${seccion}"] svg`).cloneNode(true));
export const cifra = (seccion, nombre, valor, detalle) => el('div', { className: 'cifra' },
  icono(seccion), el('b', {}, valor), el('span', { className: 'nombre' }, nombre), el('small', {}, detalle));
export const encabezado = (titulo, ayuda, ...extra) => el('div', { className: 'barra' },
  el('div', {}, el('h2', {}, titulo), ayuda && el('small', {}, ayuda)), ...extra);

export function tabla(columnas, filas) {
  const derecha = (i) => (columnas[i].startsWith('#') ? 'num' : '');
  return el('div', { className: 'tabla' }, el('table', {},
    el('thead', {}, el('tr', {}, columnas.map((c, i) => el('th', { className: derecha(i), scope: 'col' }, c.replace('#', ''))))),
    el('tbody', {}, filas.map((f) => el('tr', {}, f.map((v, i) => el('td', { className: derecha(i) }, v)))))));
}

export function opciones(valores, campo) {
  return el('div', { className: 'filtros' }, valores.map(([valor, texto]) => el('button', {
    type: 'button', 'aria-pressed': String(app.filtro[campo] === valor), 'data-foco': `${campo}-${valor}`,
    onclick: () => { app.filtro[campo] = valor; app.dibujar(); },
  }, texto)));
}

export function buscador(alEscribir) {
  return el('input', { type: 'search', placeholder: 'Buscar producto, código o categoría', 'aria-label': 'Buscar producto', value: app.filtro.texto,
    oninput: (e) => { app.filtro.texto = e.target.value; alEscribir(); } });
}

// Barras por día. series: [{ etiqueta, valor, clase }]
export function barras(series, descripcion) {
  const max = Math.max(1, ...series.map((s) => s.valor));
  const paso = 700 / series.length;
  return svg('svg', { viewBox: '0 0 700 240', class: 'grafico', role: 'img', 'aria-label': descripcion },
    [25, 85, 145, 205].map((y) => svg('line', { x1: 0, x2: 700, y1: y, y2: y })),
    series.map((s, i) => {
      const alto = (s.valor / max) * 170;
      const ancho = paso * 0.62;
      const x = i * paso + (paso - ancho) / 2;
      return [
        svg('rect', { x, y: 205 - alto, width: ancho, height: alto, rx: 5, class: s.clase ?? '' }, svg('title', {}, `${s.etiqueta}: ${s.valor}`)),
        svg('text', { x: x + ancho / 2, y: 198 - alto, 'text-anchor': 'middle' }, String(s.valor)),
        svg('text', { x: x + ancho / 2, y: 224, 'text-anchor': 'middle' }, s.etiqueta),
      ];
    }));
}

// Barra de stock: la línea oscura marca el punto de reorden.
export function nivel(p) {
  const max = Math.max(1, p.cantidad, p.puntoReorden * 2.5);
  return svg('svg', { viewBox: '0 0 120 8', class: 'nivel', 'aria-hidden': 'true' },
    svg('rect', { class: 'fondo', width: 120, height: 8, rx: 4 }),
    svg('rect', { class: p.estado, width: (p.cantidad / max) * 120, height: 8, rx: 4 }),
    svg('rect', { class: 'marca-reorden', x: (p.puntoReorden / max) * 120, width: 2, height: 8 }));
}
