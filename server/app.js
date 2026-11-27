// Servidor HTTP: API REST y archivos del front. Sin dependencias externas.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import * as L from './logica.js';

const PUBLICO = new URL('../public/', import.meta.url);
// Lista cerrada de archivos: la dirección pedida nunca se convierte en una ruta del disco.
const ARCHIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/estilos.css': ['estilos.css', 'text/css; charset=utf-8'],
  '/icono.svg': ['icono.svg', 'image/svg+xml'],
};

const CABECERAS = {
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

const LIMITE = 20_000; // bytes

async function leerJson(req) {
  // Exigir JSON impide que un formulario de otro sitio envíe datos.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new L.ErrorDeUso('Se espera contenido JSON', 415);
  let tam = 0;
  const partes = [];
  for await (const p of req) {
    tam += p.length;
    if (tam > LIMITE) throw new L.ErrorDeUso('Solicitud demasiado grande', 413);
    partes.push(p);
  }
  try {
    const d = JSON.parse(Buffer.concat(partes).toString('utf8'));
    if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error();
    return d;
  } catch {
    throw new L.ErrorDeUso('JSON no válido');
  }
}

// Valor de la UF desde servicios públicos (destinos fijos, con tiempo máximo y copia temporal).
const FUENTES = ['mindicador.cl', 'findic.cl']; // la segunda se usa si la primera no responde

export function crearUf(pedir = fetch) {
  let copia = null;
  return async () => {
    if (copia && Date.now() - copia.leida < 3_600_000) return copia.dato;
    for (const fuente of FUENTES) {
      try {
        const r = await pedir(`https://${fuente}/api/uf`, { signal: AbortSignal.timeout(4000), redirect: 'error' });
        if (!r.ok) continue;
        const s = (await r.json())?.serie?.[0];
        if (!Number.isFinite(s?.valor)) continue;
        copia = { leida: Date.now(), dato: { disponible: true, valor: s.valor, fecha: String(s.fecha).slice(0, 10), fuente } };
        return copia.dato;
      } catch { /* se intenta con la siguiente fuente */ }
    }
    return copia?.dato ?? { disponible: false };
  };
}

export function crearServidor(db, { uf = crearUf() } = {}) {
  const GET = {
    '/api/tiendas': () => db.prepare('SELECT id, nombre FROM tienda ORDER BY id').all(),
    '/api/resumen': (t) => L.resumen(db, t),
    '/api/inventario': (t) => L.inventario(db, t),
    '/api/ordenes': (t) => L.ordenes(db, t),
    '/api/movimientos': (t) => L.movimientos(db, t),
    '/api/motivos': () => L.MOTIVOS,
    '/api/uf': () => uf(),
  };
  const POST = {
    '/api/ventas': (d) => L.vender(db, d),
    '/api/ordenes': (d) => L.aprobar(db, d),
    '/api/conteos': (d) => L.contar(db, d),
  };

  return createServer(async (req, res) => {
    const responder = (estado, cuerpo, tipo = 'application/json; charset=utf-8') => {
      res.writeHead(estado, { ...CABECERAS, 'Content-Type': tipo });
      res.end(tipo.startsWith('application/json') ? JSON.stringify(cuerpo) : cuerpo);
    };
    try {
      // Solo se atiende a nombres locales (evita que otra página apunte su dominio a este equipo).
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return responder(403, { error: 'Origen no permitido' });
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET') {
        if (Object.hasOwn(ARCHIVOS, url.pathname)) {
          const [nombre, tipo] = ARCHIVOS[url.pathname];
          return responder(200, await readFile(new URL(nombre, PUBLICO)), tipo);
        }
        if (Object.hasOwn(GET, url.pathname)) return responder(200, await GET[url.pathname](url.searchParams.get('tienda')));
      }
      if (req.method === 'POST') {
        const recibo = url.pathname.match(/^\/api\/ordenes\/(\d{1,9})\/recibir$/);
        if (recibo) {
          await leerJson(req);
          return responder(200, L.recibir(db, Number(recibo[1])));
        }
        if (Object.hasOwn(POST, url.pathname)) return responder(201, POST[url.pathname](await leerJson(req)));
      }
      responder(404, { error: 'No encontrado' });
    } catch (e) {
      if (e instanceof L.ErrorDeUso) return responder(e.estado, { error: e.message });
      console.error(e);
      responder(500, { error: 'No se pudo completar la operación' });
    }
  });
}
