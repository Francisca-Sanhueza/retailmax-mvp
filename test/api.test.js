import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { abrir } from '../server/db.js';
import { crearServidor, crearUf } from '../server/app.js';

let servidor;
let base;

before(async () => {
  servidor = crearServidor(abrir(':memory:'), { uf: async () => ({ disponible: false }) });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://localhost:${servidor.address().port}`;
});
after(() => servidor.close());

const pedir = async (ruta, cuerpo, cabeceras = { 'Content-Type': 'application/json' }) => {
  const r = await fetch(base + ruta, cuerpo === undefined ? undefined : { method: 'POST', headers: cabeceras, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) });
  return { estado: r.status, datos: await r.json() };
};
const stock = async (sku, tienda = 'T01') => (await pedir(`/api/inventario?tienda=${tienda}`)).datos.find((p) => p.sku === sku);
const venta = (txId, items) => ({ txId, tienda: 'T01', items });

test('entrega tiendas, productos y un resumen de 14 días', async () => {
  assert.equal((await pedir('/api/tiendas')).datos.length, 3);
  assert.equal((await pedir('/api/inventario?tienda=T01')).datos.length, 12);
  const r = (await pedir('/api/resumen?tienda=T01')).datos;
  assert.equal(r.serie.length, 14);
  assert.ok(r.porReponer > 0);
});

test('una venta descuenta stock y repetirla no descuenta dos veces', async () => {
  const antes = (await stock('SKU1002')).cantidad;
  const v = venta('venta-0001', [{ sku: 'SKU1002', cantidad: 2 }, { sku: 'SKU1002', cantidad: 1 }]);
  assert.equal((await pedir('/api/ventas', v)).datos.total, 3 * 2290);
  assert.equal((await pedir('/api/ventas', v)).datos.duplicada, true);
  assert.equal((await stock('SKU1002')).cantidad, antes - 3);
});

test('sin stock suficiente no se registra ninguna línea', async () => {
  const antes = (await stock('SKU1003')).cantidad;
  const r = await pedir('/api/ventas', venta('venta-0002', [{ sku: 'SKU1003', cantidad: 1 }, { sku: 'SKU1005', cantidad: 999 }]));
  assert.equal(r.estado, 409);
  assert.equal((await stock('SKU1003')).cantidad, antes);
});

test('la orden se aprueba una vez y al recibirla sube el stock', async () => {
  const p = await stock('SKU1001');
  assert.ok(p.sugerido > 0);
  const o = await pedir('/api/ordenes', { tienda: 'T01', sku: p.sku, cantidad: p.sugerido });
  assert.equal(o.estado, 201);
  assert.equal((await pedir('/api/ordenes', { tienda: 'T01', sku: p.sku, cantidad: 5 })).estado, 409);
  assert.equal((await stock(p.sku)).cantidad, p.cantidad);
  assert.equal((await pedir(`/api/ordenes/${o.datos.id}/recibir`, {})).estado, 200);
  assert.equal((await pedir(`/api/ordenes/${o.datos.id}/recibir`, {})).estado, 409);
  assert.equal((await stock(p.sku)).cantidad, p.cantidad + p.sugerido);
});

test('el conteo ajusta el stock y registra la merma', async () => {
  const p = await stock('SKU1007');
  const r = await pedir('/api/conteos', { tienda: 'T01', sku: p.sku, fisico: p.cantidad - 2, motivo: 'Merma o daño' });
  assert.equal(r.datos.diferencia, -2);
  assert.equal((await pedir('/api/resumen?tienda=T01')).datos.merma, 2);
});

test('rechaza entradas no válidas sin fallar', async () => {
  for (const cuerpo of ['null', '[]', '{mal', { txId: "x' OR 1=1", tienda: 'T01', items: [] }, venta('venta-0003', [{ sku: 'SKU1001', cantidad: -1 }])]) {
    assert.equal((await pedir('/api/ventas', cuerpo)).estado, 400);
  }
  assert.equal((await pedir('/api/ventas', venta('venta-0004', [null]))).estado, 400);
  assert.equal((await pedir('/api/inventario?tienda=ZZZ')).estado, 404);
  assert.equal((await pedir('/api/ventas', 'a=1', { 'Content-Type': 'text/plain' })).estado, 415);
  assert.equal((await pedir('/api/ventas', { relleno: 'x'.repeat(30000) })).estado, 413);
  assert.equal((await pedir('/../server/db.js')).estado, 404);
});

test('rechaza nombres de equipo ajenos y envía cabeceras de seguridad', async () => {
  const estado = await new Promise((ok) => request({ host: '127.0.0.1', port: servidor.address().port, path: '/api/tiendas', headers: { Host: 'otro.example' } }, (r) => ok(r.statusCode)).end());
  assert.equal(estado, 403);
  const r = await fetch(base + '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
});

test('la UF se lee del servicio externo y tolera su caída', async () => {
  const bien = crearUf(async () => ({ ok: true, json: async () => ({ serie: [{ valor: 39000.5, fecha: '2026-11-27T03:00:00.000Z' }] }) }));
  assert.equal((await bien()).valor, 39000.5);
  const respaldo = crearUf(async (url) => {
    if (url.includes('mindicador')) throw new Error('sin respuesta');
    return { ok: true, json: async () => ({ serie: [{ valor: 40000, fecha: '2026-11-27' }] }) };
  });
  assert.equal((await respaldo()).fuente, 'findic.cl');
  const mal = crearUf(async () => { throw new Error('sin red'); });
  assert.deepEqual(await mal(), { disponible: false });
});

test('rechaza métodos no previstos, orígenes ajenos y exceso de solicitudes', async () => {
  assert.equal((await fetch(base + '/api/ventas')).status, 405);
  assert.equal((await fetch(base + '/api/tiendas', { method: 'DELETE' })).status, 405);
  assert.equal((await pedir('/api/reiniciar', {}, { 'Content-Type': 'application/json', Origin: 'http://otro.example' })).estado, 403);
  const corto = crearServidor(abrir(':memory:'), { tope: 2 });
  await new Promise((ok) => corto.listen(0, '127.0.0.1', ok));
  const enviar = () => fetch(`http://localhost:${corto.address().port}/api/ordenes/999/recibir`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.deepEqual([(await enviar()).status, (await enviar()).status, (await enviar()).status], [404, 404, 429]);
  corto.close();
});

test('reiniciar devuelve los datos de ejemplo', async () => {
  assert.equal((await pedir('/api/reiniciar', {})).estado, 201);
  assert.equal((await pedir('/api/movimientos?tienda=T01')).datos.length, 0);
  assert.equal((await pedir('/api/ordenes?tienda=T01')).datos.length, 0);
});
