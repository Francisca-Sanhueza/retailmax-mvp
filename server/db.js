// Base de datos SQLite (módulo incluido en Node) y datos de ejemplo.
import { DatabaseSync } from 'node:sqlite';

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

export function abrir(ruta = ':memory:', hoy = new Date()) {
  const db = new DatabaseSync(ruta);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS tienda (id TEXT PRIMARY KEY, nombre TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS producto (sku TEXT PRIMARY KEY, nombre TEXT NOT NULL, categoria TEXT NOT NULL, precio INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS stock (
      tienda TEXT NOT NULL REFERENCES tienda(id), sku TEXT NOT NULL REFERENCES producto(sku),
      cantidad INTEGER NOT NULL CHECK (cantidad >= 0), PRIMARY KEY (tienda, sku));
    CREATE TABLE IF NOT EXISTS movimiento (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('venta','recepcion','ajuste')),
      cantidad INTEGER NOT NULL, detalle TEXT NOT NULL DEFAULT '', fecha TEXT NOT NULL, hora TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mov_busqueda ON movimiento (tienda, tipo, fecha);
    CREATE TABLE IF NOT EXISTS transaccion (id TEXT PRIMARY KEY, tienda TEXT NOT NULL, total INTEGER NOT NULL, hora TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orden (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tienda TEXT NOT NULL, sku TEXT NOT NULL, cantidad INTEGER NOT NULL,
      estado TEXT NOT NULL CHECK (estado IN ('en_camino','recibida')), creada TEXT NOT NULL, recibida TEXT);
  `);
  // Si los datos de ejemplo no llegan hasta ayer, se generan de nuevo para que la predicción tenga sentido.
  const ayer = dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1, 12));
  const ultima = db.prepare("SELECT MAX(fecha) AS f FROM movimiento WHERE detalle = 'Historial POS'").get().f;
  if (ultima !== ayer) reiniciar(db, hoy);
  return db;
}

// Borra todo y vuelve a cargar los datos de ejemplo.
export function reiniciar(db, hoy = new Date()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const tabla of ['movimiento', 'transaccion', 'orden', 'stock', 'producto', 'tienda']) db.exec(`DELETE FROM ${tabla}`);
    db.exec('DELETE FROM sqlite_sequence');
    sembrar(db, hoy);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// 28 días de ventas pasadas y un stock inicial en el que algunos productos ya piden reposición.
function sembrar(db, hoy) {
  const r = azar(2027);
  const insT = db.prepare('INSERT INTO tienda VALUES (?, ?)');
  const insP = db.prepare('INSERT INTO producto VALUES (?, ?, ?, ?)');
  const insS = db.prepare('INSERT INTO stock VALUES (?, ?, ?)');
  const insM = db.prepare("INSERT INTO movimiento (tienda, sku, tipo, cantidad, detalle, fecha, hora) VALUES (?, ?, 'venta', ?, 'Historial POS', ?, ?)");
  for (const [id, nombre] of TIENDAS) insT.run(id, nombre);
  for (const p of PRODUCTOS) insP.run(p[0], p[1], p[2], p[3]);
  TIENDAS.forEach(([tienda, , factor]) => {
    PRODUCTOS.forEach(([sku, , , , base], i) => {
      for (let atras = 28; atras >= 1; atras--) {
        const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras, 12);
        const q = Math.max(0, Math.round(base * factor * PESO_DIA[f.getDay()] * (0.8 + 0.4 * r())));
        if (q) insM.run(tienda, sku, -q, dia(f), f.toISOString());
      }
      const dias = i % 3 === 0 ? 2 + r() * 2 : 7 + r() * 8;
      insS.run(tienda, sku, Math.round(base * factor * dias));
    });
  });
}
