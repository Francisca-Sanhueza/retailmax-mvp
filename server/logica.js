// Reglas del negocio: ventas, predicción, reposición y conteos.
import { dia } from './db.js';

export const DESPACHO = 3;    // días que tarda el proveedor
export const SEGURIDAD = 2;   // días de resguardo
export const COBERTURA = 10;  // días que debe cubrir el stock después de pedir

export class ErrorDeUso extends Error {
  constructor(mensaje, estado = 400) {
    super(mensaje);
    this.estado = estado;
  }
}

const entero = (v, min, max, campo) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new ErrorDeUso(`${campo} debe ser un número entero entre ${min} y ${max}`);
  return v;
};

function exigirTienda(db, id) {
  const t = typeof id === 'string' && db.prepare('SELECT id, nombre FROM tienda WHERE id = ?').get(id);
  if (!t) throw new ErrorDeUso('Tienda desconocida', 404);
  return t;
}

function exigirStock(db, tienda, sku) {
  const s = typeof sku === 'string' && db.prepare(
    'SELECT s.cantidad, p.nombre, p.precio FROM stock s JOIN producto p USING (sku) WHERE s.tienda = ? AND s.sku = ?').get(tienda, sku);
  if (!s) throw new ErrorDeUso('Producto desconocido', 404);
  return s;
}

function enTransaccion(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function mover(db, tienda, sku, tipo, cantidad, detalle, ahora) {
  db.prepare('UPDATE stock SET cantidad = cantidad + ? WHERE tienda = ? AND sku = ?').run(cantidad, tienda, sku);
  db.prepare('INSERT INTO movimiento (tienda, sku, tipo, cantidad, detalle, fecha, hora) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(tienda, sku, tipo, cantidad, detalle, dia(ahora), ahora.toISOString());
}

// Una venta con un identificador ya procesado no vuelve a descontar stock.
export function vender(db, cuerpo, ahora = new Date()) {
  const { txId, tienda, items } = cuerpo ?? {};
  if (typeof txId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(txId)) throw new ErrorDeUso('Identificador de venta no válido');
  exigirTienda(db, tienda);
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) throw new ErrorDeUso('La venta necesita entre 1 y 50 productos');
  return enTransaccion(db, () => {
    const previa = db.prepare('SELECT total FROM transaccion WHERE id = ?').get(txId);
    if (previa) return { txId, total: previa.total, duplicada: true };
    const juntos = new Map();
    for (const it of items) juntos.set(it?.sku, (juntos.get(it?.sku) ?? 0) + entero(it?.cantidad, 1, 999, 'La cantidad'));
    let total = 0;
    for (const [sku, cantidad] of juntos) {
      const s = exigirStock(db, tienda, sku);
      if (cantidad > s.cantidad) throw new ErrorDeUso(`Stock insuficiente de ${s.nombre}: quedan ${s.cantidad}`, 409);
      mover(db, tienda, sku, 'venta', -cantidad, `Venta ${txId.slice(0, 8)}`, ahora);
      total += cantidad * s.precio;
    }
    db.prepare('INSERT INTO transaccion VALUES (?, ?, ?, ?)').run(txId, tienda, total, ahora.toISOString());
    return { txId, total, duplicada: false };
  });
}

// Predicción: promedio de ventas del mismo día de la semana en las últimas cuatro semanas.
export function pronostico(historial, hoy, dias) {
  const porDia = Array.from({ length: 7 }, () => 0);
  for (let atras = 1; atras <= 28; atras++) {
    const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras, 12);
    porDia[f.getDay()] += (historial.get(dia(f)) ?? 0) / 4;
  }
  return Array.from({ length: dias }, (_, i) =>
    porDia[new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + i + 1, 12).getDay()]);
}

const suma = (a) => a.reduce((s, v) => s + v, 0);

export function inventario(db, tienda, hoy = new Date()) {
  exigirTienda(db, tienda);
  const filas = db.prepare(
    'SELECT p.sku, p.nombre, p.categoria, p.precio, s.cantidad FROM stock s JOIN producto p USING (sku) WHERE s.tienda = ? ORDER BY p.sku').all(tienda);
  const desde = dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 28, 12));
  const ventas = new Map();
  for (const v of db.prepare(
    "SELECT sku, fecha, -SUM(cantidad) AS q FROM movimiento WHERE tienda = ? AND tipo = 'venta' AND fecha >= ? GROUP BY sku, fecha").all(tienda, desde)) {
    if (!ventas.has(v.sku)) ventas.set(v.sku, new Map());
    ventas.get(v.sku).set(v.fecha, v.q);
  }
  const camino = new Map(db.prepare(
    "SELECT sku, SUM(cantidad) AS q FROM orden WHERE tienda = ? AND estado = 'en_camino' GROUP BY sku").all(tienda).map((o) => [o.sku, o.q]));
  return filas.map((p) => {
    const futuro = pronostico(ventas.get(p.sku) ?? new Map(), hoy, COBERTURA);
    const puntoReorden = Math.ceil(suma(futuro.slice(0, DESPACHO + SEGURIDAD)));
    const enCamino = camino.get(p.sku) ?? 0;
    const disponible = p.cantidad + enCamino;
    const sugerido = disponible <= puntoReorden ? Math.max(1, Math.ceil(suma(futuro)) - disponible) : 0;
    const ventaDiaria = suma(futuro) / COBERTURA;
    const estado = p.cantidad === 0 ? 'quiebre' : p.cantidad <= puntoReorden ? 'reponer' : p.cantidad > suma(futuro) * 1.4 ? 'exceso' : 'ok';
    return {
      ...p, enCamino, puntoReorden, sugerido, estado,
      ventaDiaria: Math.round(ventaDiaria * 10) / 10,
      cobertura: ventaDiaria ? Math.round((p.cantidad / ventaDiaria) * 10) / 10 : null,
      pronostico: futuro.slice(0, 7).map(Math.round),
    };
  });
}

export function resumen(db, tienda, hoy = new Date()) {
  const inv = inventario(db, tienda, hoy);
  const fechas = Array.from({ length: 14 }, (_, i) => dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 13 + i, 12)));
  const porFecha = new Map(db.prepare(
    "SELECT fecha, -SUM(cantidad) AS q FROM movimiento WHERE tienda = ? AND tipo = 'venta' AND fecha >= ? GROUP BY fecha").all(tienda, fechas[0]).map((v) => [v.fecha, v.q]));
  const merma = db.prepare("SELECT COALESCE(-SUM(cantidad), 0) AS q FROM movimiento WHERE tienda = ? AND tipo = 'ajuste' AND cantidad < 0").get(tienda).q;
  return {
    reglas: { despacho: DESPACHO, seguridad: SEGURIDAD, cobertura: COBERTURA },
    unidades: suma(inv.map((p) => p.cantidad)),
    valor: suma(inv.map((p) => p.cantidad * p.precio)),
    porReponer: inv.filter((p) => p.sugerido > 0).length,
    quiebres: inv.filter((p) => p.cantidad === 0).length,
    ventasHoy: porFecha.get(dia(hoy)) ?? 0,
    merma,
    serie: fechas.map((fecha) => ({ fecha, unidades: porFecha.get(fecha) ?? 0 })),
    alertas: inv.filter((p) => p.sugerido > 0 || p.estado === 'quiebre').sort((a, b) => (a.cobertura ?? 99) - (b.cobertura ?? 99)),
  };
}

// La orden solo existe cuando una persona la aprueba desde la pantalla.
export function aprobar(db, cuerpo, ahora = new Date()) {
  const { tienda, sku, cantidad } = cuerpo ?? {};
  exigirTienda(db, tienda);
  exigirStock(db, tienda, sku);
  entero(cantidad, 1, 9999, 'La cantidad');
  return enTransaccion(db, () => {
    if (db.prepare("SELECT 1 FROM orden WHERE tienda = ? AND sku = ? AND estado = 'en_camino'").get(tienda, sku))
      throw new ErrorDeUso('Ya hay una orden en camino para ese producto', 409);
    const r = db.prepare("INSERT INTO orden (tienda, sku, cantidad, estado, creada) VALUES (?, ?, ?, 'en_camino', ?)").run(tienda, sku, cantidad, ahora.toISOString());
    return { id: Number(r.lastInsertRowid) };
  });
}

export function recibir(db, id, ahora = new Date()) {
  return enTransaccion(db, () => {
    const o = db.prepare('SELECT * FROM orden WHERE id = ?').get(id);
    if (!o) throw new ErrorDeUso('Orden desconocida', 404);
    if (o.estado !== 'en_camino') throw new ErrorDeUso('La orden ya fue recibida', 409);
    mover(db, o.tienda, o.sku, 'recepcion', o.cantidad, `Orden ${o.id}`, ahora);
    db.prepare("UPDATE orden SET estado = 'recibida', recibida = ? WHERE id = ?").run(ahora.toISOString(), id);
    return { id: o.id };
  });
}

export const ordenes = (db, tienda) => {
  exigirTienda(db, tienda);
  return db.prepare(
    'SELECT o.id, o.sku, p.nombre, o.cantidad, o.estado, o.creada, o.recibida FROM orden o JOIN producto p USING (sku) WHERE o.tienda = ? ORDER BY o.id DESC LIMIT 30').all(tienda);
};

export const MOTIVOS = ['Merma o daño', 'Vencimiento', 'Diferencia de conteo', 'Pérdida'];

export function contar(db, cuerpo, ahora = new Date()) {
  const { tienda, sku, fisico, motivo } = cuerpo ?? {};
  exigirTienda(db, tienda);
  entero(fisico, 0, 99999, 'El conteo');
  if (!MOTIVOS.includes(motivo)) throw new ErrorDeUso('Motivo no válido');
  return enTransaccion(db, () => {
    const s = exigirStock(db, tienda, sku);
    const diferencia = fisico - s.cantidad;
    if (diferencia !== 0) mover(db, tienda, sku, 'ajuste', diferencia, motivo, ahora);
    return { diferencia };
  });
}

export const movimientos = (db, tienda) => {
  exigirTienda(db, tienda);
  return db.prepare(
    "SELECT m.id, m.sku, p.nombre, m.tipo, m.cantidad, m.detalle, m.hora FROM movimiento m JOIN producto p USING (sku) WHERE m.tienda = ? AND m.detalle <> 'Historial POS' ORDER BY m.id DESC LIMIT 60").all(tienda);
};
