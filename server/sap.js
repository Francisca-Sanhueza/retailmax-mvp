// SAP Retail y robot simulados (HU05, HU07, HU10, HU13).
import { enTransaccion } from './db.js';
import { ErrorDeUso, exigirTienda } from './comun.js';

export const disponible = (db) => db.prepare("SELECT valor FROM ajuste WHERE clave = 'sap_disponible'").get().valor === '1';

export function cambiarDisponibilidad(db, cuerpo) {
  if (typeof cuerpo.disponible !== 'boolean') throw new ErrorDeUso('Indique si SAP está disponible');
  db.prepare("UPDATE ajuste SET valor = ? WHERE clave = 'sap_disponible'").run(cuerpo.disponible ? '1' : '0');
  return { disponible: cuerpo.disponible };
}

export function excepcion(db, tipo, detalle, responsable, ahora, tienda = null, sku = null) {
  const abierta = db.prepare("SELECT 1 FROM excepcion WHERE estado = 'abierta' AND tipo = ? AND tienda IS ? AND sku IS ?").get(tipo, tienda, sku);
  if (!abierta) {
    db.prepare("INSERT INTO excepcion (tipo, tienda, sku, detalle, responsable, estado, creada) VALUES (?, ?, ?, ?, ?, 'abierta', ?)")
      .run(tipo, tienda, sku, detalle, responsable, ahora.toISOString());
  }
}

export const numeroSap = (id) => `4500${String(id).padStart(6, '0')}`;

// Diferencia entre el sistema y SAP: lo pendiente de envío se explica; el resto no.
function comparar(db, tienda) {
  return db.prepare(`
    SELECT s.tienda, s.sku, p.nombre, s.cantidad AS sistema, a.cantidad AS sap,
      COALESCE((SELECT SUM(m.cantidad) FROM movimiento m WHERE m.tienda = s.tienda AND m.sku = s.sku AND m.enviado = 0), 0) AS pendiente
    FROM stock s JOIN sap_stock a USING (tienda, sku) JOIN producto p USING (sku)
    WHERE ?1 IS NULL OR s.tienda = ?1 ORDER BY s.tienda, s.sku`).all(tienda)
    .map((f) => ({ ...f, sinExplicar: f.sistema - f.sap - f.pendiente }))
    .filter((f) => f.pendiente !== 0 || f.sinExplicar !== 0)
    .map((f) => ({ ...f, motivo: f.sinExplicar !== 0 ? 'Diferencia sin explicar' : 'Pendiente de envío' }));
}

// El robot envía los movimientos pendientes, registra las órdenes aprobadas y deja en la bandeja lo que no cuadra.
export function ejecutarRobot(db, ahora = new Date()) {
  return enTransaccion(db, () => {
    const anotar = (resultado, enviados, diferencias) => {
      db.prepare('INSERT INTO ejecucion (hora, resultado, enviados, diferencias) VALUES (?, ?, ?, ?)').run(ahora.toISOString(), resultado, enviados, diferencias);
      return { resultado, enviados, diferencias };
    };
    if (!disponible(db)) {
      excepcion(db, 'interfaz', 'La interfaz con SAP no responde. Los movimientos quedan pendientes.', 'Operador TI', ahora);
      return anotar('SAP no disponible', 0, 0);
    }
    const sumar = db.prepare('UPDATE sap_stock SET cantidad = cantidad + ? WHERE tienda = ? AND sku = ?');
    const pendientes = db.prepare('SELECT tienda, sku, cantidad FROM movimiento WHERE enviado = 0').all();
    for (const m of pendientes) sumar.run(m.cantidad, m.tienda, m.sku);
    db.exec('UPDATE movimiento SET enviado = 1 WHERE enviado = 0');
    for (const o of db.prepare('SELECT id FROM orden WHERE sap IS NULL').all()) db.prepare('UPDATE orden SET sap = ? WHERE id = ?').run(numeroSap(o.id), o.id);
    const distintas = comparar(db, null);
    for (const d of distintas) {
      excepcion(db, 'diferencia', `${d.nombre}: sistema ${d.sistema}, SAP ${d.sap}`, 'Control de stock', ahora, d.tienda, d.sku);
    }
    return anotar('Completado', pendientes.length, distintas.length);
  });
}

export function resolver(db, id, usuario, ahora = new Date()) {
  const e = db.prepare('SELECT * FROM excepcion WHERE id = ?').get(id);
  if (!e) throw new ErrorDeUso('Excepción desconocida', 404);
  if (e.estado !== 'abierta') throw new ErrorDeUso('La excepción ya está resuelta', 409);
  if (!disponible(db)) throw new ErrorDeUso('SAP sigue sin responder', 409);
  const cerrar = () => db.prepare("UPDATE excepcion SET estado = 'resuelta', resuelta = ?, resuelta_por = ? WHERE id = ?").run(ahora.toISOString(), usuario, id);
  if (e.tipo === 'interfaz') {
    cerrar();
    ejecutarRobot(db, ahora);
  } else {
    // Se alinea SAP con el sistema, dejando fuera lo que aún está pendiente de envío.
    enTransaccion(db, () => {
      db.prepare(`UPDATE sap_stock SET cantidad = (SELECT cantidad FROM stock WHERE tienda = ?1 AND sku = ?2)
        - COALESCE((SELECT SUM(cantidad) FROM movimiento WHERE tienda = ?1 AND sku = ?2 AND enviado = 0), 0)
        WHERE tienda = ?1 AND sku = ?2`).run(e.tienda, e.sku);
      cerrar();
    });
  }
  return { id };
}

export function estadoSap(db, tienda) {
  exigirTienda(db, tienda);
  return {
    disponible: disponible(db),
    pendientes: db.prepare('SELECT COUNT(*) AS n FROM movimiento WHERE enviado = 0').get().n,
    ejecuciones: db.prepare('SELECT * FROM ejecucion ORDER BY id DESC LIMIT 5').all(),
    diferencias: comparar(db, tienda),
    excepciones: db.prepare("SELECT * FROM excepcion ORDER BY estado, id DESC LIMIT 20").all(),
    rechazos: db.prepare('SELECT * FROM rechazo WHERE tienda = ? ORDER BY id DESC LIMIT 10').all(tienda),
  };
}
