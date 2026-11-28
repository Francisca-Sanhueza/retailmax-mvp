// Base de datos SQLite (módulo incluido en Node) y datos de ejemplo.
import { DatabaseSync } from 'node:sqlite';
import { numeroDia, diaSemana, enPromocion } from './modelo.js';

const VERSION = 3; // cambiar al modificar las tablas: los datos de ejemplo se vuelven a crear
export const DIAS_HISTORIA = 140;

export const TIENDAS = [
  ['T01', 'Santiago Centro', 1.25],
  ['T08', 'Maipú', 1.0],
  ['T19', 'Rural Sur', 0.7],
];

// sku, nombre, categoría, precio en pesos, venta diaria base
const PRODUCTOS = [
  ['SKU1001', 'Arroz 1 kg', 'Abarrotes', 1490, 22],
  ['SKU1002', 'Aceite 900 ml', 'Abarrotes', 2290, 16],
  ['SKU1003', 'Leche entera 1 L', 'Lácteos', 1090, 34],
  ['SKU1004', 'Fideos 400 g', 'Abarrotes', 890, 27],
  ['SKU1005', 'Detergente 3 L', 'Aseo', 6990, 9],
  ['SKU1006', 'Papel higiénico x12', 'Aseo', 5490, 12],
  ['SKU1007', 'Café 170 g', 'Abarrotes', 4990, 8],
  ['SKU1008', 'Bebida 3 L', 'Bebidas', 2190, 30],
  ['SKU1009', 'Yogur pack x6', 'Lácteos', 1990, 18],
  ['SKU1010', 'Shampoo 750 ml', 'Cuidado personal', 3790, 6],
  ['SKU1011', 'Galletas 140 g', 'Snacks', 790, 25],
  ['SKU1012', 'Atún lata 160 g', 'Abarrotes', 1290, 20],
];

const PESO_DIA = [1.1, 0.85, 0.8, 0.9, 0.95, 1.15, 1.4]; // domingo a sábado
const TABLAS = ['movimiento', 'transaccion', 'orden', 'stock', 'sap_stock', 'historial_crudo', 'historial', 'excluido',
  'rechazo', 'excepcion', 'ejecucion', 'conteo', 'atencion', 'auditoria', 'ajuste', 'producto', 'tienda'];

function azar(semilla) {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dia = (fecha) =>
  `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
const haceDias = (hoy, atras) => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras, 12);

export function enTransaccion(db, fn) {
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

const ESQUEMA = `
  CREATE TABLE IF NOT EXISTS tienda (id TEXT PRIMARY KEY, nombre TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS producto (sku TEXT PRIMARY KEY, nombre TEXT NOT NULL, categoria TEXT NOT NULL, precio INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS stock (tienda TEXT NOT NULL, sku TEXT NOT NULL, cantidad INTEGER NOT NULL CHECK (cantidad >= 0), PRIMARY KEY (tienda, sku));
  CREATE TABLE IF NOT EXISTS sap_stock (tienda TEXT NOT NULL, sku TEXT NOT NULL, cantidad INTEGER NOT NULL, PRIMARY KEY (tienda, sku));
  CREATE TABLE IF NOT EXISTS movimiento (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('venta','devolucion','recepcion','ajuste')),
    cantidad INTEGER NOT NULL, detalle TEXT NOT NULL, usuario TEXT NOT NULL, fecha TEXT NOT NULL, hora TEXT NOT NULL,
    enviado INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS transaccion (id TEXT PRIMARY KEY, tienda TEXT NOT NULL, total INTEGER NOT NULL, hora TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS rechazo (id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, tx TEXT NOT NULL, motivo TEXT NOT NULL, hora TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS orden (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL, cantidad INTEGER NOT NULL,
    estado TEXT NOT NULL CHECK (estado IN ('en_camino','recibida')), sap TEXT, aprobada_por TEXT NOT NULL, creada TEXT NOT NULL, recibida TEXT);
  CREATE TABLE IF NOT EXISTS historial_crudo (id INTEGER PRIMARY KEY AUTOINCREMENT, tx TEXT NOT NULL, tienda TEXT NOT NULL, sku TEXT NOT NULL, n INTEGER NOT NULL, fecha TEXT NOT NULL, cantidad INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS historial (tienda TEXT NOT NULL, sku TEXT NOT NULL, n INTEGER NOT NULL, fecha TEXT NOT NULL, cantidad INTEGER NOT NULL, PRIMARY KEY (tienda, sku, n));
  CREATE TABLE IF NOT EXISTS excluido (tx TEXT NOT NULL, motivo TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS excepcion (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL CHECK (tipo IN ('interfaz','diferencia')), tienda TEXT, sku TEXT,
    detalle TEXT NOT NULL, responsable TEXT NOT NULL, estado TEXT NOT NULL CHECK (estado IN ('abierta','resuelta')), creada TEXT NOT NULL, resuelta TEXT, resuelta_por TEXT);
  CREATE TABLE IF NOT EXISTS ejecucion (id INTEGER PRIMARY KEY AUTOINCREMENT, hora TEXT NOT NULL, resultado TEXT NOT NULL, enviados INTEGER NOT NULL, diferencias INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS conteo (id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL, fisico INTEGER NOT NULL, diferencia INTEGER NOT NULL, motivo TEXT NOT NULL, usuario TEXT NOT NULL, hora TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS atencion (id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL, accion TEXT NOT NULL, usuario TEXT NOT NULL, fecha TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, hora TEXT NOT NULL, perfil TEXT NOT NULL, accion TEXT NOT NULL, resultado TEXT NOT NULL, detalle TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS ajuste (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS mov_busqueda ON movimiento (tienda, tipo, fecha);
`;

export function abrir(ruta = ':memory:', hoy = new Date()) {
  const db = new DatabaseSync(ruta);
  const vigente = db.prepare('PRAGMA user_version').get().user_version === VERSION;
  if (!vigente) for (const t of TABLAS) db.exec(`DROP TABLE IF EXISTS ${t}`);
  db.exec(ESQUEMA);
  db.exec(`PRAGMA user_version = ${VERSION}`);
  // Si los datos de ejemplo no llegan hasta ayer, se generan de nuevo para que la predicción tenga sentido.
  const ultima = db.prepare('SELECT MAX(fecha) AS f FROM historial').get().f;
  if (ultima !== dia(haceDias(hoy, 1))) reiniciar(db, hoy);
  return db;
}

// Borra todo y vuelve a cargar los datos de ejemplo.
export function reiniciar(db, hoy = new Date()) {
  enTransaccion(db, () => {
    for (const t of TABLAS) db.exec(`DELETE FROM ${t}`);
    db.exec('DELETE FROM sqlite_sequence');
    sembrar(db, hoy);
    depurar(db);
  });
}

// HU06: pasa al historial solo las ventas válidas y deja registradas las exclusiones.
export function depurar(db) {
  const tiendas = new Set(db.prepare('SELECT id FROM tienda').all().map((t) => t.id));
  const skus = new Set(db.prepare('SELECT sku FROM producto').all().map((p) => p.sku));
  db.exec('DELETE FROM historial');
  db.exec('DELETE FROM excluido');
  const vistas = new Set();
  const bueno = db.prepare('INSERT INTO historial VALUES (?, ?, ?, ?, ?) ON CONFLICT (tienda, sku, n) DO UPDATE SET cantidad = cantidad + excluded.cantidad');
  const malo = db.prepare('INSERT INTO excluido VALUES (?, ?)');
  for (const v of db.prepare('SELECT * FROM historial_crudo ORDER BY id').all()) {
    const motivo = vistas.has(v.tx) ? 'Transacción duplicada'
      : !tiendas.has(v.tienda) ? 'Tienda sin identificar'
        : !skus.has(v.sku) ? 'Código de producto inválido'
          : v.cantidad < 0 ? 'Cantidad negativa' : null;
    vistas.add(v.tx);
    if (motivo) malo.run(v.tx, motivo);
    else bueno.run(v.tienda, v.sku, v.n, v.fecha, v.cantidad);
  }
}

// 140 días de ventas pasadas (con algunos registros defectuosos) y un stock en el que varios productos piden reposición.
function sembrar(db, hoy) {
  const r = azar(2027);
  const insT = db.prepare('INSERT INTO tienda VALUES (?, ?)');
  const insP = db.prepare('INSERT INTO producto VALUES (?, ?, ?, ?)');
  const insS = db.prepare('INSERT INTO stock VALUES (?, ?, ?)');
  const insSap = db.prepare('INSERT INTO sap_stock VALUES (?, ?, ?)');
  const insH = db.prepare('INSERT INTO historial_crudo (tx, tienda, sku, n, fecha, cantidad) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [id, nombre] of TIENDAS) insT.run(id, nombre);
  for (const p of PRODUCTOS) insP.run(p[0], p[1], p[2], p[3]);
  let tx = 0;
  TIENDAS.forEach(([tienda, , factor]) => {
    PRODUCTOS.forEach(([sku, , , , base], i) => {
      for (let atras = DIAS_HISTORIA; atras >= 1; atras--) {
        const f = haceDias(hoy, atras);
        const n = numeroDia(f);
        const q = Math.round(base * factor * PESO_DIA[diaSemana(n)] * (1 + 0.0006 * (DIAS_HISTORIA - atras))
          * (enPromocion(n, i) ? 1.6 : 1) * (0.85 + 0.3 * r()));
        insH.run(`H${++tx}`, tienda, sku, n, dia(f), q);
        if (tx % 397 === 0) insH.run(`H${tx}`, tienda, sku, n, dia(f), q); // duplicada
        if (tx % 1009 === 0) insH.run(`X${tx}`, tienda, 'SKU9999', n, dia(f), 3);
        if (tx % 1259 === 0) insH.run(`N${tx}`, tienda, sku, n, dia(f), -4);
        if (tx % 1601 === 0) insH.run(`S${tx}`, '', sku, n, dia(f), 2);
      }
      const dias = i % 3 === 0 ? 2 + r() * 2 : 7 + r() * 8;
      // Maipú parte con un producto en exceso y Rural Sur con uno agotado, para comparar tiendas.
      const cantidad = tienda === 'T19' && i === 10 ? 0 : Math.round(base * factor * (tienda === 'T08' && i === 7 ? 24 : dias));
      insS.run(tienda, sku, cantidad);
      // Un producto por tienda parte descuadrado en SAP, para que el robot lo detecte.
      insSap.run(tienda, sku, i === 4 ? cantidad + 6 : cantidad);
    });
  });
  const insM = db.prepare("INSERT INTO movimiento (tienda, sku, tipo, cantidad, detalle, usuario, fecha, hora, enviado) VALUES (?, ?, 'ajuste', ?, ?, 'Carga de ejemplo', ?, ?, 1)");
  for (const [tienda, sku, cantidad, motivo] of [['T08', 'SKU1009', -7, 'Vencimiento'], ['T19', 'SKU1003', -4, 'Merma o daño']]) {
    const f = haceDias(hoy, 3);
    insM.run(tienda, sku, cantidad, motivo, dia(f), f.toISOString());
  }
  db.prepare("INSERT INTO ajuste VALUES ('sap_disponible', '1')").run();
}
