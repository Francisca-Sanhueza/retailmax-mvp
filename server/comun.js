// Errores, validaciones y perfiles compartidos.
export class ErrorDeUso extends Error {
  constructor(mensaje, estado = 400) {
    super(mensaje);
    this.estado = estado;
  }
}

export const entero = (v, min, max, campo) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new ErrorDeUso(`${campo} debe ser un número entero entre ${min} y ${max}`);
  return v;
};

export function exigirTienda(db, id) {
  const t = typeof id === 'string' && db.prepare('SELECT id, nombre FROM tienda WHERE id = ?').get(id);
  if (!t) throw new ErrorDeUso('Tienda desconocida', 404);
  return t;
}

export function exigirStock(db, tienda, sku) {
  const s = typeof sku === 'string' && db.prepare(
    'SELECT s.cantidad, p.nombre, p.precio FROM stock s JOIN producto p USING (sku) WHERE s.tienda = ? AND s.sku = ?').get(tienda, sku);
  if (!s) throw new ErrorDeUso('Producto desconocido', 404);
  return s;
}

// HU15: perfiles de demostración (sin contraseña). El servidor decide qué puede hacer cada uno.
export const PERFILES = {
  admin: { nombre: 'Administrador de demostración', permisos: ['venta', 'orden', 'recibir', 'conteo', 'alerta', 'robot', 'excepcion', 'sap', 'depurar', 'auditoria', 'reiniciar'] },
  jefatura: { nombre: 'Jefatura de tienda', permisos: ['venta', 'recibir', 'alerta'] },
  control: { nombre: 'Control de stock', permisos: ['conteo', 'recibir', 'robot', 'excepcion'] },
  planificador: { nombre: 'Planificador', permisos: ['orden', 'depurar'] },
  ti: { nombre: 'Operador TI', permisos: ['venta', 'robot', 'excepcion', 'sap', 'auditoria', 'reiniciar'] },
  gerencia: { nombre: 'Gerencia (solo consulta)', permisos: ['auditoria'] },
};

export function exigirPermiso(perfil, permiso) {
  if (!PERFILES[perfil].permisos.includes(permiso)) throw new ErrorDeUso(`El perfil ${PERFILES[perfil].nombre} no puede hacer esta acción`, 403);
}
