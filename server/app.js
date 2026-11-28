// Servidor HTTP: API REST y archivos del front. Sin dependencias externas.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import * as L from './logica.js';
import * as S from './sap.js';
import { reiniciar, depurar, enTransaccion } from './db.js';
import { ErrorDeUso, PERFILES, exigirPermiso } from './comun.js';

const PUBLICO = new URL('../public/', import.meta.url);
// Lista cerrada de archivos: la dirección pedida nunca se convierte en una ruta del disco.
const ARCHIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/ui.js': ['ui.js', 'text/javascript; charset=utf-8'],
  '/vistas.js': ['vistas.js', 'text/javascript; charset=utf-8'],
  '/control.js': ['control.js', 'text/javascript; charset=utf-8'],
  '/estilos.css': ['estilos.css', 'text/css; charset=utf-8'],
  '/icono.svg': ['icono.svg', 'image/svg+xml'],
};

const CABECERAS = {
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
};

const LIMITE = 20_000; // bytes
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

// Límite de frecuencia: como máximo `tope` escrituras por minuto.
function crearFreno(tope) {
  let desde = 0;
  let van = 0;
  return () => {
    if (Date.now() - desde >= 60_000) { desde = Date.now(); van = 0; }
    return ++van <= tope;
  };
}

async function leerJson(req) {
  // Exigir JSON impide que un formulario de otro sitio envíe datos.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new ErrorDeUso('Se espera contenido JSON', 415);
  let tam = 0;
  const partes = [];
  for await (const p of req) {
    tam += p.length;
    if (tam > LIMITE) throw new ErrorDeUso('Solicitud demasiado grande', 413);
    partes.push(p);
  }
  try {
    const d = JSON.parse(Buffer.concat(partes).toString('utf8'));
    if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error();
    return d;
  } catch {
    throw new ErrorDeUso('JSON no válido');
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

export function crearServidor(db, { uf = crearUf(), tope = 300 } = {}) {
  const permitir = crearFreno(tope);
  const GET = {
    '/api/tiendas': () => db.prepare('SELECT id, nombre FROM tienda ORDER BY id').all(),
    '/api/perfiles': () => Object.entries(PERFILES).map(([id, p]) => ({ id, nombre: p.nombre })),
    '/api/resumen': (q) => L.resumen(db, q.get('tienda')),
    '/api/cadena': () => L.cadena(db),
    '/api/inventario': (q) => L.inventario(db, q.get('tienda')),
    '/api/ordenes': (q) => L.ordenes(db, q.get('tienda')),
    '/api/conteos': (q) => L.conteos(db, q.get('tienda')),
    '/api/demanda': (q) => L.demanda(db, q.get('tienda'), q.get('sku')),
    '/api/sap': (q) => S.estadoSap(db, q.get('tienda')),
    '/api/movimientos': (q) => L.movimientos(db, q.get('tienda')),
    '/api/opciones': () => ({ motivos: L.MOTIVOS, acciones: L.ACCIONES }),
    '/api/auditoria': (q, perfil) => {
      exigirPermiso(perfil, 'auditoria');
      return db.prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT 60').all();
    },
    '/api/uf': () => uf(),
  };
  // Cada escritura declara el permiso que exige (HU15).
  const POST = {
    '/api/ventas': ['venta', (d, u) => L.vender(db, d, u)],
    '/api/devoluciones': ['venta', (d, u) => L.devolver(db, d, u)],
    '/api/ordenes': ['orden', (d, u) => L.aprobar(db, d, u)],
    '/api/conteos': ['conteo', (d, u) => L.contar(db, d, u)],
    '/api/alertas': ['alerta', (d, u) => L.atender(db, d, u)],
    '/api/robot': ['robot', () => S.ejecutarRobot(db)],
    '/api/sap': ['sap', (d) => S.cambiarDisponibilidad(db, d)],
    '/api/depurar': ['depurar', () => { enTransaccion(db, () => depurar(db)); return { listo: true }; }],
    '/api/reiniciar': ['reiniciar', () => { reiniciar(db); return { listo: true }; }],
  };
  const POR_ID = [
    [/^\/api\/ordenes\/(\d{1,9})\/recibir$/, 'recibir', (id, u) => L.recibir(db, id, u)],
    [/^\/api\/excepciones\/(\d{1,9})\/resolver$/, 'excepcion', (id, u) => S.resolver(db, id, u)],
  ];
  const auditar = (perfil, accion, resultado, detalle) =>
    db.prepare('INSERT INTO auditoria (hora, perfil, accion, resultado, detalle) VALUES (?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), PERFILES[perfil].nombre, accion, resultado, detalle.slice(0, 200));

  return createServer(async (req, res) => {
    const responder = (estado, cuerpo, tipo = 'application/json; charset=utf-8') => {
      res.writeHead(estado, { ...CABECERAS, 'Content-Type': tipo });
      res.end(tipo.startsWith('application/json') ? JSON.stringify(cuerpo) : cuerpo);
    };
    try {
      // Solo se atiende a nombres locales (evita que otra página apunte su dominio a este equipo).
      if (!LOCAL.test(req.headers.host ?? '')) return responder(403, { error: 'Origen no permitido' });
      const url = new URL(req.url, 'http://localhost');
      const porId = POR_ID.map(([patron, permiso, fn]) => ({ id: url.pathname.match(patron)?.[1], permiso, fn })).find((r) => r.id);
      const esArchivo = Object.hasOwn(ARCHIVOS, url.pathname);
      const metodos = [
        (esArchivo || Object.hasOwn(GET, url.pathname)) && 'GET',
        (porId || Object.hasOwn(POST, url.pathname)) && 'POST',
      ].filter(Boolean);
      if (!metodos.length) return responder(404, { error: 'No encontrado' });
      if (!metodos.includes(req.method)) {
        res.setHeader('Allow', metodos.join(', '));
        return responder(405, { error: 'Método no permitido' });
      }
      // Sin perfil declarado solo se puede consultar.
      const perfil = req.headers['x-perfil'] ?? 'gerencia';
      if (!Object.hasOwn(PERFILES, perfil)) return responder(403, { error: 'Perfil desconocido' });
      if (req.method === 'GET') {
        if (!esArchivo) return responder(200, await GET[url.pathname](url.searchParams, perfil));
        const [nombre, tipo] = ARCHIVOS[url.pathname];
        return responder(200, await readFile(new URL(nombre, PUBLICO)), tipo);
      }
      const origen = req.headers.origin;
      if (origen !== undefined && origen !== `http://${req.headers.host}`) return responder(403, { error: 'Origen no permitido' });
      if (!permitir()) return responder(429, { error: 'Demasiadas solicitudes. Espere un minuto.' });
      const cuerpo = await leerJson(req);
      const [permiso, fn] = porId ? [porId.permiso, (d, u) => porId.fn(Number(porId.id), u)] : POST[url.pathname];
      let salida;
      try {
        exigirPermiso(perfil, permiso);
        salida = fn(cuerpo, PERFILES[perfil].nombre);
      } catch (e) {
        if (e instanceof ErrorDeUso) auditar(perfil, url.pathname, e.estado === 403 ? 'Denegado' : 'Rechazado', e.message);
        throw e;
      }
      auditar(perfil, url.pathname, 'Permitido', JSON.stringify(cuerpo));
      return responder(porId ? 200 : 201, salida);
    } catch (e) {
      if (e instanceof ErrorDeUso) return responder(e.estado, { error: e.message });
      console.error(e);
      responder(500, { error: 'No se pudo completar la operación' });
    }
  });
}
