// Reglas del negocio: ventas, inventario, reposición, conteos y alertas.
import { dia, enTransaccion } from './db.js';
import { numeroDia, enPromocion, entrenar, evaluar } from './modelo.js';
import { ErrorDeUso, entero, exigirTienda, exigirStock } from './comun.js';
import { disponible, excepcion, numeroSap } from './sap.js';

export const DESPACHO = 3;    // días que tarda el proveedor
export const SEGURIDAD = 2;   // días de resguardo
export const COBERTURA = 10;  // días que debe cubrir el stock después de pedir
export const MOTIVOS = ['Merma o daño', 'Vencimiento', 'Diferencia de conteo', 'Pérdida'];
export const ACCIONES = ['Repuesto en sala', 'Revisado en bodega', 'Aviso al planificador'];

const suma = (a) => a.reduce((s, v) => s + v, 0);
const fechaHace = (hoy, atras) => dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras, 12));

function mover(db, tienda, sku, tipo, cantidad, detalle, usuario, ahora) {
  db.prepare('UPDATE stock SET cantidad = cantidad + ? WHERE tienda = ? AND sku = ?').run(cantidad, tienda, sku);
  db.prepare('INSERT INTO movimiento (tienda, sku, tipo, cantidad, detalle, usuario, fecha, hora) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(tienda, sku, tipo, cantidad, detalle, usuario, dia(ahora), ahora.toISOString());
}

// Ventas y devoluciones del POS. Un identificador ya procesado no vuelve a mover stock y queda registrado.
function transar(db, cuerpo, tipo, usuario, ahora) {
  const { txId, tienda, items } = cuerpo ?? {};
  if (typeof txId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(txId)) throw new ErrorDeUso('Identificador de transacción no válido');
  exigirTienda(db, tienda);
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) throw new ErrorDeUso('La transacción necesita entre 1 y 50 productos');
  const nombre = tipo === 'venta' ? 'Venta' : 'Devolución';
  return enTransaccion(db, () => {
    const previa = db.prepare('SELECT total FROM transaccion WHERE id = ?').get(txId);
    if (previa) {
      db.prepare('INSERT INTO rechazo (tienda, tx, motivo, hora) VALUES (?, ?, ?, ?)').run(tienda, txId, 'Transacción ya procesada', ahora.toISOString());
      return { txId, total: previa.total, duplicada: true };
    }
    const juntos = new Map();
    for (const it of items) juntos.set(it?.sku, (juntos.get(it?.sku) ?? 0) + entero(it?.cantidad, 1, 999, 'La cantidad'));
    let total = 0;
    for (const [sku, cantidad] of juntos) {
      const s = exigirStock(db, tienda, sku);
      if (tipo === 'venta' && cantidad > s.cantidad) throw new ErrorDeUso(`Stock insuficiente de ${s.nombre}: quedan ${s.cantidad}`, 409);
      mover(db, tienda, sku, tipo, tipo === 'venta' ? -cantidad : cantidad, `${nombre} ${txId.slice(0, 8)}`, usuario, ahora);
      total += cantidad * s.precio;
    }
    db.prepare('INSERT INTO transaccion VALUES (?, ?, ?, ?)').run(txId, tienda, total, ahora.toISOString());
    return { txId, total, duplicada: false };
  });
}

export const vender = (db, cuerpo, usuario = 'POS', ahora = new Date()) => transar(db, cuerpo, 'venta', usuario, ahora);
export const devolver = (db, cuerpo, usuario = 'POS', ahora = new Date()) => transar(db, cuerpo, 'devolucion', usuario, ahora);

// Historial depurado agrupado por producto: [{ sku, k, serie }]
function series(db, tienda) {
  const porSku = new Map();
  for (const f of db.prepare('SELECT sku, n, cantidad AS q FROM historial WHERE tienda = ? ORDER BY sku, n').all(tienda)) {
    if (!porSku.has(f.sku)) porSku.set(f.sku, []);
    porSku.get(f.sku).push({ n: f.n, q: f.q });
  }
  const orden = db.prepare('SELECT sku FROM producto ORDER BY sku').all();
  return orden.map(({ sku }, k) => ({ sku, k, serie: porSku.get(sku) ?? [] }));
}

const reponer = (futuro, cantidad, enCamino) => {
  const puntoReorden = Math.ceil(suma(futuro.slice(0, DESPACHO + SEGURIDAD)));
  const disponibleTotal = cantidad + enCamino;
  return { puntoReorden, sugerido: disponibleTotal <= puntoReorden ? Math.max(1, Math.ceil(suma(futuro)) - disponibleTotal) : 0 };
};

export function inventario(db, tienda, hoy = new Date()) {
  exigirTienda(db, tienda);
  const filas = db.prepare(
    'SELECT p.sku, p.nombre, p.categoria, p.precio, s.cantidad FROM stock s JOIN producto p USING (sku) WHERE s.tienda = ? ORDER BY p.sku').all(tienda);
  const modelos = new Map(series(db, tienda).map((s) => [s.sku, entrenar(s.serie, s.k)]));
  const camino = new Map(db.prepare(
    "SELECT sku, SUM(cantidad) AS q FROM orden WHERE tienda = ? AND estado = 'en_camino' GROUP BY sku").all(tienda).map((o) => [o.sku, o.q]));
  const ultimo = new Map(db.prepare('SELECT sku, MAX(hora) AS h FROM movimiento WHERE tienda = ? GROUP BY sku').all(tienda).map((m) => [m.sku, m.h]));
  const n = numeroDia(hoy);
  return filas.map((p) => {
    const futuro = Array.from({ length: COBERTURA }, (_, i) => modelos.get(p.sku)(n + i + 1));
    const enCamino = camino.get(p.sku) ?? 0;
    const { puntoReorden, sugerido } = reponer(futuro, p.cantidad, enCamino);
    const ventaDiaria = suma(futuro) / COBERTURA;
    const estado = p.cantidad === 0 ? 'quiebre' : p.cantidad <= puntoReorden ? 'reponer' : p.cantidad > suma(futuro) * 1.4 ? 'exceso' : 'ok';
    return {
      ...p, enCamino, puntoReorden, sugerido, estado,
      exceso: Math.max(0, p.cantidad - Math.ceil(suma(futuro) * 1.4)),
      actualizado: ultimo.get(p.sku) ?? null,
      ventaDiaria: Math.round(ventaDiaria * 10) / 10,
      cobertura: ventaDiaria ? Math.round((p.cantidad / ventaDiaria) * 10) / 10 : null,
      pronostico: futuro.slice(0, 7).map(Math.round),
    };
  });
}

const merma = (db, tienda) => db.prepare("SELECT COALESCE(-SUM(cantidad), 0) AS q FROM movimiento WHERE tienda = ? AND tipo = 'ajuste' AND cantidad < 0").get(tienda).q;

export function resumen(db, tienda, hoy = new Date()) {
  const inv = inventario(db, tienda, hoy);
  const fechas = Array.from({ length: 14 }, (_, i) => fechaHace(hoy, 13 - i));
  const porFecha = new Map(db.prepare('SELECT fecha, SUM(cantidad) AS q FROM historial WHERE tienda = ? AND fecha >= ? GROUP BY fecha').all(tienda, fechas[0]).map((v) => [v.fecha, v.q]));
  porFecha.set(dia(hoy), db.prepare("SELECT COALESCE(-SUM(cantidad), 0) AS q FROM movimiento WHERE tienda = ? AND tipo = 'venta' AND fecha = ?").get(tienda, dia(hoy)).q);
  const atendidas = new Map(db.prepare('SELECT sku, accion FROM atencion WHERE tienda = ? AND fecha = ? ORDER BY id').all(tienda, dia(hoy)).map((a) => [a.sku, a.accion]));
  return {
    reglas: { despacho: DESPACHO, seguridad: SEGURIDAD, cobertura: COBERTURA },
    unidades: suma(inv.map((p) => p.cantidad)),
    valor: suma(inv.map((p) => p.cantidad * p.precio)),
    porReponer: inv.filter((p) => p.sugerido > 0).length,
    quiebres: inv.filter((p) => p.cantidad === 0).length,
    ventasHoy: porFecha.get(dia(hoy)),
    merma: merma(db, tienda),
    serie: fechas.map((fecha) => ({ fecha, unidades: porFecha.get(fecha) ?? 0 })),
    alertas: inv.filter((p) => p.sugerido > 0 || p.estado === 'quiebre')
      .sort((a, b) => (a.cobertura ?? 99) - (b.cobertura ?? 99))
      .map((p) => ({ ...p, atencion: atendidas.get(p.sku) ?? null })),
  };
}

// HU12: quiebre, sobrestock y merma de cada tienda y total de la cadena.
export function cadena(db, hoy = new Date()) {
  return db.prepare('SELECT id, nombre FROM tienda ORDER BY id').all().map((t) => {
    const inv = inventario(db, t.id, hoy);
    return {
      ...t,
      quiebre: Math.round((inv.filter((p) => p.cantidad === 0).length / inv.length) * 1000) / 10,
      porReponer: inv.filter((p) => p.sugerido > 0).length,
      sobrestock: suma(inv.map((p) => p.exceso * p.precio)),
      merma: merma(db, t.id),
      valor: suma(inv.map((p) => p.cantidad * p.precio)),
    };
  });
}

// La orden solo existe cuando una persona la aprueba. Entonces se registra en SAP.
export function aprobar(db, cuerpo, usuario, ahora = new Date()) {
  const { tienda, sku, cantidad } = cuerpo ?? {};
  exigirTienda(db, tienda);
  exigirStock(db, tienda, sku);
  entero(cantidad, 1, 9999, 'La cantidad');
  return enTransaccion(db, () => {
    if (db.prepare("SELECT 1 FROM orden WHERE tienda = ? AND sku = ? AND estado = 'en_camino'").get(tienda, sku))
      throw new ErrorDeUso('Ya hay una orden en camino para ese producto', 409);
    const r = db.prepare("INSERT INTO orden (tienda, sku, cantidad, estado, aprobada_por, creada) VALUES (?, ?, ?, 'en_camino', ?, ?)")
      .run(tienda, sku, cantidad, usuario, ahora.toISOString());
    const id = Number(r.lastInsertRowid);
    if (disponible(db)) db.prepare('UPDATE orden SET sap = ? WHERE id = ?').run(numeroSap(id), id);
    else excepcion(db, 'interfaz', 'La interfaz con SAP no responde. Hay órdenes sin registrar.', 'Operador TI', ahora);
    return { id, sap: disponible(db) ? numeroSap(id) : null };
  });
}

export function recibir(db, id, usuario, ahora = new Date()) {
  return enTransaccion(db, () => {
    const o = db.prepare('SELECT * FROM orden WHERE id = ?').get(id);
    if (!o) throw new ErrorDeUso('Orden desconocida', 404);
    if (o.estado !== 'en_camino') throw new ErrorDeUso('La orden ya fue recibida', 409);
    mover(db, o.tienda, o.sku, 'recepcion', o.cantidad, `Orden ${o.id}`, usuario, ahora);
    db.prepare("UPDATE orden SET estado = 'recibida', recibida = ? WHERE id = ?").run(ahora.toISOString(), id);
    return { id: o.id };
  });
}

export const ordenes = (db, tienda) => {
  exigirTienda(db, tienda);
  return db.prepare(
    'SELECT o.id, o.sku, p.nombre, o.cantidad, o.estado, o.sap, o.aprobada_por, o.creada, o.recibida FROM orden o JOIN producto p USING (sku) WHERE o.tienda = ? ORDER BY o.id DESC LIMIT 30').all(tienda);
};

export function contar(db, cuerpo, usuario, ahora = new Date()) {
  const { tienda, sku, fisico, motivo } = cuerpo ?? {};
  exigirTienda(db, tienda);
  entero(fisico, 0, 99999, 'El conteo');
  if (!MOTIVOS.includes(motivo)) throw new ErrorDeUso('Motivo no válido');
  return enTransaccion(db, () => {
    const s = exigirStock(db, tienda, sku);
    const diferencia = fisico - s.cantidad;
    if (diferencia !== 0) mover(db, tienda, sku, 'ajuste', diferencia, motivo, usuario, ahora);
    db.prepare('INSERT INTO conteo (tienda, sku, fisico, diferencia, motivo, usuario, hora) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(tienda, sku, fisico, diferencia, diferencia === 0 ? 'Sin diferencia' : motivo, usuario, ahora.toISOString());
    return { diferencia };
  });
}

// HU11: se cuenta primero lo que más vende en pesos, con diferencias previas o sin conteo reciente.
export function conteos(db, tienda, hoy = new Date()) {
  const inv = inventario(db, tienda, hoy);
  const previos = new Map(db.prepare('SELECT sku, MAX(hora) AS hora, SUM(ABS(diferencia)) AS dif FROM conteo WHERE tienda = ? GROUP BY sku').all(tienda).map((c) => [c.sku, c]));
  const prioridad = inv.map((p) => {
    const c = previos.get(p.sku);
    const reciente = c && hoy - new Date(c.hora) < 14 * 86_400_000;
    return { sku: p.sku, nombre: p.nombre, categoria: p.categoria, cantidad: p.cantidad, ultimo: c?.hora ?? null,
      riesgo: Math.round((p.ventaDiaria * p.precio * (1 + (c?.dif ?? 0) / 10)) / (reciente ? 4 : 1)) };
  }).sort((a, b) => b.riesgo - a.riesgo).slice(0, 6);
  const registro = db.prepare(
    'SELECT c.*, p.nombre FROM conteo c JOIN producto p USING (sku) WHERE c.tienda = ? ORDER BY c.id DESC LIMIT 15').all(tienda);
  return { prioridad, registro };
}

// HU17: la persona en sala marca qué hizo con una alerta.
export function atender(db, cuerpo, usuario, ahora = new Date()) {
  const { tienda, sku, accion } = cuerpo ?? {};
  exigirTienda(db, tienda);
  exigirStock(db, tienda, sku);
  if (!ACCIONES.includes(accion)) throw new ErrorDeUso('Acción no válida');
  db.prepare('INSERT INTO atencion (tienda, sku, accion, usuario, fecha) VALUES (?, ?, ?, ?, ?)').run(tienda, sku, accion, usuario, dia(ahora));
  return { sku, accion };
}

// HU06, HU08, HU14 y HU16: calidad del historial, error del modelo y efecto de una promoción.
export function demanda(db, tienda, sku, hoy = new Date()) {
  exigirTienda(db, tienda);
  const todas = series(db, tienda);
  const elegida = todas.find((s) => s.sku === sku) ?? todas[0];
  const producto = inventario(db, tienda, hoy).find((p) => p.sku === elegida.sku);
  const pred = entrenar(elegida.serie, elegida.k);
  const n = numeroDia(hoy);
  const escenario = (promo) => {
    const futuro = Array.from({ length: COBERTURA }, (_, i) => pred(n + i + 1, promo));
    const disponibleTotal = producto.cantidad + producto.enCamino;
    return { dias: futuro.slice(0, 7).map(Math.round), pedido: Math.max(0, Math.ceil(suma(futuro)) - disponibleTotal) };
  };
  const contar1 = (sql) => db.prepare(sql).get().n;
  return {
    error: evaluar(todas),
    depuracion: {
      leidos: contar1('SELECT COUNT(*) AS n FROM historial_crudo'),
      excluidos: db.prepare('SELECT motivo, COUNT(*) AS n FROM excluido GROUP BY motivo ORDER BY n DESC').all(),
    },
    promocion: {
      sku: producto.sku, nombre: producto.nombre, stock: producto.cantidad,
      programada: Array.from({ length: 7 }, (_, i) => enPromocion(n + i + 1, elegida.k)).some(Boolean),
      sin: escenario(0), con: escenario(1),
    },
  };
}

export const movimientos = (db, tienda) => {
  exigirTienda(db, tienda);
  return db.prepare(
    'SELECT m.id, m.sku, p.nombre, m.tipo, m.cantidad, m.detalle, m.usuario, m.hora, m.enviado FROM movimiento m JOIN producto p USING (sku) WHERE m.tienda = ? ORDER BY m.id DESC LIMIT 60').all(tienda);
};
