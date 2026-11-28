// Front: consume la API y dibuja cada sección. Todo el texto se inserta con textContent.
const $ = (s) => document.querySelector(s);
const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const pesosUf = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 2 });
const numero = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
const momento = (iso) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });
const ESTADOS = { ok: 'Normal', reponer: 'Reponer', quiebre: 'Quiebre', exceso: 'Exceso', en_camino: 'En camino', recibida: 'Recibida' };
const TIPOS = { venta: 'Venta', recepcion: 'Recepción', ajuste: 'Ajuste' };
const BAJADAS = {
  panel: 'Lo importante de la tienda, al día',
  venta: 'Cada venta descuenta el stock al instante',
  inventario: 'Cuánto hay y para cuántos días alcanza',
  reposicion: 'El sistema sugiere y una persona aprueba',
  conteo: 'Compare lo contado con lo que dice el sistema',
  movimientos: 'Historial de cada cambio de stock',
};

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
const filtro = { texto: '', categoria: 'Todo', tipo: 'Todo', sku: '' };
let turno = 0;

const agregar = (n, hijos) => n.append(...hijos.flat(Infinity).filter((h) => h !== null && h !== undefined && h !== false));

function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  agregar(n, hijos);
  return n;
}

function svg(tag, atributos = {}, ...hijos) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
  agregar(n, hijos);
  return n;
}

function avisar(texto, error = false) {
  const a = el('div', { className: error ? 'error' : '' }, texto);
  $('#avisos').append(a);
  setTimeout(() => a.remove(), 4000);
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
const tarjeta = (titulo, ...hijos) => el('section', { className: 'tarjeta' }, titulo && el('h2', {}, titulo), ...hijos);
const vacio = (texto) => el('p', { className: 'vacio' }, texto);
const sello = (categoria) => el('span', { className: `sello ${categoria.normalize('NFD').replace(/\p{M}/gu, '').split(' ')[0].toLowerCase()}`, 'aria-hidden': 'true' }, categoria[0]);
const producto = (p) => el('div', { className: 'producto-celda' }, p.categoria && sello(p.categoria), el('div', {}, p.nombre, el('small', {}, p.sku)));
const coincide = (p) => `${p.nombre} ${p.sku} ${p.categoria}`.toLowerCase().includes(filtro.texto.toLowerCase());
const icono = (seccion) => el('span', { className: 'icono' }, $(`#menu a[href="#${seccion}"] svg`).cloneNode(true));

const cifra = (seccion, nombre, valor, detalle) => el('div', { className: 'cifra' },
  icono(seccion), el('b', {}, valor), el('span', { className: 'nombre' }, nombre), el('small', {}, detalle));

function tabla(columnas, filas) {
  const derecha = (i) => (columnas[i].startsWith('#') ? 'num' : '');
  return el('div', { className: 'tabla' }, el('table', {},
    el('thead', {}, el('tr', {}, columnas.map((c, i) => el('th', { className: derecha(i), scope: 'col' }, c.replace('#', ''))))),
    el('tbody', {}, filas.map((f) => el('tr', {}, f.map((v, i) => el('td', { className: derecha(i) }, v)))))));
}

function opciones(valores, campo, alCambiar) {
  return el('div', { className: 'filtros' }, valores.map(([valor, texto]) => el('button', {
    type: 'button', 'aria-pressed': String(filtro[campo] === valor), 'data-foco': `${campo}-${valor}`,
    onclick: () => { filtro[campo] = valor; alCambiar(); },
  }, texto)));
}

function buscador(alEscribir) {
  return el('input', { type: 'search', placeholder: 'Buscar producto, código o categoría', 'aria-label': 'Buscar producto', value: filtro.texto,
    oninput: (e) => { filtro.texto = e.target.value; alEscribir(); } });
}

function grafico(serie) {
  const max = Math.max(1, ...serie.map((s) => s.unidades));
  return svg('svg', { viewBox: '0 0 700 240', class: 'grafico', role: 'img', 'aria-label': 'Unidades vendidas por día en los últimos 14 días' },
    [25, 85, 145, 205].map((y) => svg('line', { x1: 0, x2: 700, y1: y, y2: y })),
    serie.map((s, i) => {
      const alto = (s.unidades / max) * 170;
      const x = i * 50 + 10;
      return [
        svg('rect', { x, y: 205 - alto, width: 30, height: alto, rx: 5, class: i === serie.length - 1 ? 'hoy' : '' }, svg('title', {}, `${s.fecha}: ${s.unidades} unidades`)),
        svg('text', { x: x + 15, y: 198 - alto, 'text-anchor': 'middle' }, String(s.unidades)),
        svg('text', { x: x + 15, y: 224, 'text-anchor': 'middle' }, i === serie.length - 1 ? 'Hoy' : `${s.fecha.slice(8)}/${s.fecha.slice(5, 7)}`),
      ];
    }));
}

// Barra de stock: la línea oscura marca el punto de reorden.
function nivel(p) {
  const max = Math.max(1, p.cantidad, p.puntoReorden * 2.5);
  return svg('svg', { viewBox: '0 0 120 8', class: 'nivel', 'aria-hidden': 'true' },
    svg('rect', { class: 'fondo', width: 120, height: 8, rx: 4 }),
    svg('rect', { class: p.estado, width: (p.cantidad / max) * 120, height: 8, rx: 4 }),
    svg('rect', { class: 'marca-reorden', x: (p.puntoReorden / max) * 120, width: 2, height: 8 }));
}

const vistas = {
  async panel() {
    const r = await api(`/api/resumen?tienda=${tienda}`);
    const n = r.porReponer;
    return [
      el('section', { className: 'destacado' },
        el('div', {},
          el('h2', {}, n ? `${n} ${n === 1 ? 'producto necesita' : 'productos necesitan'} reposición` : 'El stock está bajo control'),
          el('p', {}, n ? 'Revise las cantidades sugeridas y apruebe las órdenes.' : 'No hay órdenes pendientes de decisión.')),
        el('a', { className: 'boton oro', href: n ? '#reposicion' : '#venta' }, n ? 'Revisar órdenes' : 'Registrar una venta')),
      el('div', { className: 'cifras' },
        cifra('venta', 'Vendidas hoy', numero.format(r.ventasHoy), 'unidades'),
        cifra('inventario', 'En stock', numero.format(r.unidades), `${pesos.format(r.valor)} a precio de venta`),
        cifra('reposicion', 'Por reponer', r.porReponer, `${r.quiebres} en quiebre`),
        cifra('conteo', 'Merma', r.merma, 'unidades registradas')),
      el('div', { className: 'dos' },
        tarjeta('Ventas de los últimos 14 días', grafico(r.serie)),
        tarjeta('Alertas', r.alertas.length
          ? el('ul', { className: 'lista' }, r.alertas.slice(0, 5).map((p) => el('li', {},
            producto(p), el('div', {}, nivel(p), el('small', {}, `Alcanza ${numero.format(p.cobertura ?? 0)} días`)))))
          : vacio('No hay alertas.'))),
    ];
  },

  async venta() {
    const inv = await api(`/api/inventario?tienda=${tienda}`);
    const reservado = (sku) => cola.filter((v) => v.tienda === tienda).flatMap((v) => v.items).filter((i) => i.sku === sku).reduce((s, i) => s + i.cantidad, 0);
    const libre = (p) => p.cantidad - reservado(p.sku) - (carro.get(p.sku) ?? 0);
    const sumar = (sku, d) => { const q = (carro.get(sku) ?? 0) + d; if (q > 0) carro.set(sku, q); else carro.delete(sku); dibujar(); };
    const catalogo = el('div', { className: 'productos' });
    const llenar = () => catalogo.replaceChildren(...inv
      .filter((p) => coincide(p) && (filtro.categoria === 'Todo' || p.categoria === filtro.categoria))
      .map((p) => el('button', { type: 'button', className: 'producto', disabled: libre(p) <= 0, 'data-foco': p.sku, onclick: () => sumar(p.sku, 1) },
        sello(p.categoria), el('span', {}, p.nombre), el('b', {}, pesos.format(p.precio)), el('small', {}, `${Math.max(0, libre(p))} disponibles`))));
    llenar();
    const categorias = ['Todo', ...new Set(inv.map((p) => p.categoria))].map((c) => [c, c]);
    const lineas = [...carro].map(([sku, q]) => ({ p: inv.find((x) => x.sku === sku), q }));
    const total = lineas.reduce((s, l) => s + l.q * l.p.precio, 0);
    const pendientes = cola.filter((v) => v.tienda === tienda).length;
    const boton = (texto, p, d, disabled) => el('button', { type: 'button', className: 'boton claro', disabled, 'data-foco': `${p.sku}${d}`,
      'aria-label': `${texto === '+' ? 'Agregar' : 'Quitar'} una unidad de ${p.nombre}`, onclick: () => sumar(p.sku, d) }, texto);
    return [el('div', { className: 'dos' },
      tarjeta(null, el('div', { className: 'barra' }, buscador(llenar), opciones(categorias, 'categoria', dibujar)), catalogo),
      el('section', { className: 'tarjeta carro' }, el('h2', {}, 'Venta actual'),
        lineas.length
          ? el('ul', { className: 'lista' }, lineas.map((l) => el('li', {},
            el('div', {}, l.p.nombre, el('small', {}, pesos.format(l.q * l.p.precio))),
            el('div', { className: 'cantidad' }, boton('−', l.p, -1, false), el('b', {}, l.q), boton('+', l.p, 1, libre(l.p) <= 0)))))
          : vacio('Elija productos para armar la venta.'),
        el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, pesos.format(total))),
        el('button', { type: 'button', className: 'boton oro ancho', disabled: !lineas.length, onclick: cobrar }, conectado ? 'Registrar venta' : 'Guardar venta sin conexión'),
        pendientes ? el('p', { className: 'cola' }, `${pendientes} venta(s) en cola. Se envían al volver la conexión.`) : null))];
  },

  async inventario() {
    const inv = await api(`/api/inventario?tienda=${tienda}`);
    const cuerpo = el('div');
    const llenar = () => {
      const filas = inv.filter(coincide).map((p) => [
        producto(p), el('div', {}, el('b', {}, p.cantidad), nivel(p)), p.puntoReorden, p.enCamino,
        p.cobertura === null ? 'Sin ventas' : `${numero.format(p.cobertura)} días`, estado(p.estado)]);
      cuerpo.replaceChildren(filas.length ? tabla(['Producto', 'Stock', '#Punto de reorden', '#En camino', '#Alcanza para', 'Estado'], filas) : vacio('Ningún producto coincide.'));
    };
    llenar();
    return [tarjeta(null, el('div', { className: 'barra' }, buscador(llenar)), cuerpo)];
  },

  async reposicion() {
    const [r, inv, ords] = await Promise.all(['resumen', 'inventario', 'ordenes'].map((x) => api(`/api/${x}?tienda=${tienda}`)));
    const sugeridas = inv.filter((p) => p.sugerido > 0).map((p) => ({
      p, campo: el('input', { type: 'number', min: 1, max: 9999, value: p.sugerido, 'aria-label': `Cantidad a pedir de ${p.nombre}` }),
    }));
    const pedir = ({ p, campo }) => api('/api/ordenes', { tienda, sku: p.sku, cantidad: Number(campo.value) });
    const { despacho, seguridad, cobertura } = r.reglas;
    return [
      el('section', { className: 'tarjeta' },
        el('div', { className: 'barra' },
          el('div', {}, el('h2', {}, 'Órdenes sugeridas'), el('small', {}, `Se pide cuando el stock no cubre ${despacho} días de despacho y ${seguridad} de resguardo. La cantidad cubre ${cobertura} días.`)),
          sugeridas.length > 1 && el('button', { type: 'button', className: 'boton oro', disabled: !conectado, onclick: () => accion(async () => {
            for (const s of sugeridas) await pedir(s);
            return `${sugeridas.length} órdenes aprobadas`;
          }) }, `Aprobar las ${sugeridas.length}`)),
        sugeridas.length ? tabla(['Producto', '#Stock', '#Demanda 7 días', 'Cantidad a pedir', 'Decisión'], sugeridas.map((s) => [
          producto(s.p), s.p.cantidad, s.p.pronostico.reduce((a, b) => a + b, 0), s.campo,
          el('button', { type: 'button', className: 'boton', disabled: !conectado, onclick: () => accion(async () => { await pedir(s); return `Orden aprobada: ${s.p.nombre}`; }) }, 'Aprobar')]))
          : vacio('No hay órdenes pendientes de decisión.')),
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
    const actual = () => inv.find((p) => p.sku === sel.value);
    const sel = el('select', { onchange: () => { filtro.sku = sel.value; revisar(); } }, inv.map((p) => el('option', { value: p.sku }, p.nombre)));
    if (inv.some((p) => p.sku === filtro.sku)) sel.value = filtro.sku;
    const fisico = el('input', { type: 'number', min: 0, max: 99999, required: true, oninput: () => revisar() });
    const motivo = el('select', {}, motivos.map((m) => el('option', {}, m)));
    const aviso = el('p', { className: 'diferencia' });
    const revisar = () => {
      const p = actual();
      const d = Number(fisico.value) - p.cantidad;
      const sin = fisico.value === '';
      aviso.className = `diferencia ${sin ? '' : d < 0 ? 'falta' : d > 0 ? 'sobra' : 'igual'}`;
      aviso.textContent = sin ? `El sistema registra ${p.cantidad} unidades.`
        : d === 0 ? 'Coincide con el sistema.'
          : `${d < 0 ? 'Faltan' : 'Sobran'} ${Math.abs(d)} unidades respecto de las ${p.cantidad} del sistema.`;
    };
    revisar();
    const form = el('form', { onsubmit: (e) => {
      e.preventDefault();
      const p = actual();
      const contado = Number(fisico.value);
      // Una diferencia grande suele ser un error de digitación: se pide confirmar.
      if (Math.abs(contado - p.cantidad) > p.cantidad * 0.2 && !confirm(`Contó ${contado} y el sistema registra ${p.cantidad}. ¿Ajustar el stock?`)) return;
      accion(async () => {
        const r = await api('/api/conteos', { tienda, sku: p.sku, fisico: contado, motivo: motivo.value });
        return r.diferencia === 0 ? 'El conteo coincide con el sistema' : `Stock ajustado en ${r.diferencia > 0 ? '+' : ''}${r.diferencia} unidades`;
      });
    } },
      el('div', { className: 'fila' }, el('label', {}, 'Producto', sel), el('label', {}, 'Unidades contadas', fisico), el('label', {}, 'Motivo si hay diferencia', motivo),
        el('button', { type: 'submit', className: 'boton', disabled: !conectado }, 'Registrar conteo')),
      aviso);
    const prioridad = [...inv].sort((a, b) => b.ventaDiaria * b.precio - a.ventaDiaria * a.precio).slice(0, 5);
    return [tarjeta('Conteo cíclico', form), tarjeta('Conviene contar primero', tabla(['Producto', '#Stock en sistema', '#Venta diaria prevista'],
      prioridad.map((p) => [producto(p), p.cantidad, numero.format(p.ventaDiaria)])))];
  },

  async movimientos() {
    const todos = await api(`/api/movimientos?tienda=${tienda}`);
    const m = todos.filter((x) => filtro.tipo === 'Todo' || x.tipo === filtro.tipo);
    return [tarjeta(null,
      el('div', { className: 'barra' }, opciones([['Todo', 'Todo'], ...Object.entries(TIPOS)], 'tipo', dibujar)),
      m.length ? tabla(['Fecha', 'Tipo', 'Producto', '#Unidades', 'Detalle'],
        m.map((x) => [momento(x.hora), TIPOS[x.tipo], producto(x), x.cantidad > 0 ? `+${x.cantidad}` : x.cantidad, x.detalle]))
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
      return 'Venta guardada en la cola';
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
      if (!e.estado || e.estado === 429 || e.estado >= 500) { avisar('No se pudo enviar todavía. La cola se conserva.', true); break; }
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
  const activo = $(`#menu a[href="#${s}"]`);
  for (const a of $('#menu').children) {
    if (a === activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  $('#titulo').textContent = activo.textContent.trim();
  $('#bajada').textContent = BAJADAS[s];
  const enlace = $('#enlace');
  enlace.textContent = conectado ? 'En línea' : `Sin conexión (${cola.length} en cola)`;
  enlace.className = `enlace ${conectado ? '' : 'sin'}`;
  enlace.setAttribute('aria-pressed', String(!conectado));
  let nodos;
  try {
    nodos = await vistas[s]();
  } catch {
    nodos = [tarjeta('Sin respuesta', vacio('No se pudo consultar el servidor. Revise que esté en ejecución.'))];
  }
  if (mio !== turno) return;
  const foco = document.activeElement?.dataset?.foco;
  $('#vista').replaceChildren(...nodos);
  if (foco) $(`[data-foco="${CSS.escape(foco)}"]`)?.focus();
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
  $('#reiniciar').addEventListener('click', () => {
    if (!confirm('Se borran las ventas, órdenes y ajustes registrados. ¿Volver a los datos de ejemplo?')) return;
    accion(async () => {
      await api('/api/reiniciar', {});
      carro.clear();
      cola = [];
      conectado = true;
      guardado.escribir('cola', cola);
      guardado.escribir('conectado', conectado);
      return 'Datos de ejemplo restaurados';
    });
  });
  addEventListener('hashchange', () => { filtro.texto = ''; dibujar(); });
  await sincronizar();
  await dibujar();
  // Actualiza el panel para mostrar las ventas que llegan desde otros puntos de venta.
  setInterval(() => { if (seccion() === 'panel' && !document.hidden) dibujar(); }, 5000);
  const uf = await api('/api/uf').catch(() => ({ disponible: false }));
  $('#uf').textContent = uf.disponible ? `UF ${pesosUf.format(uf.valor)} (${uf.fuente})` : 'UF no disponible';
}

iniciar().catch(() => avisar('No hay respuesta del servidor', true));
