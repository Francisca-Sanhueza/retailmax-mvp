// Simula un punto de venta externo que envía ventas a la API.
// Uso: node scripts/pos.js [cantidad de ventas]
import { randomUUID } from 'node:crypto';

const base = `http://localhost:${Number(process.env.PORT) || 3000}`;
const veces = Math.min(Math.max(Number(process.argv[2]) || 10, 1), 500);

const pedir = async (ruta, cuerpo) => {
  const r = await fetch(base + ruta, cuerpo && { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Perfil': 'ti' }, body: JSON.stringify(cuerpo) });
  return { ok: r.ok, datos: await r.json() };
};

const { datos: tiendas } = await pedir('/api/tiendas');
for (let n = 1; n <= veces; n++) {
  const tienda = tiendas[Math.floor(Math.random() * tiendas.length)].id;
  const { datos: inv } = await pedir(`/api/inventario?tienda=${tienda}`);
  const hay = inv.filter((p) => p.cantidad > 0);
  if (!hay.length) continue;
  const p = hay[Math.floor(Math.random() * hay.length)];
  const cantidad = Math.min(p.cantidad, 1 + Math.floor(Math.random() * 4));
  const r = await pedir('/api/ventas', { txId: randomUUID(), tienda, items: [{ sku: p.sku, cantidad }] });
  console.log(`${n}/${veces} ${tienda} ${p.nombre} x${cantidad}: ${r.ok ? 'registrada' : r.datos.error}`);
  await new Promise((ok) => setTimeout(ok, 700));
}
