// Control: demanda (modelo), SAP y robot, y auditoría.
import { app, el, api, enTienda, accion, boton, insignia, tarjeta, vacio, cifra, encabezado, tabla, barras, numero, momento } from './ui.js';

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const diaFuturo = (i) => { const f = new Date(); f.setDate(f.getDate() + i + 1); return `${DIAS[f.getDay()]} ${f.getDate()}`; };

export const control = {
  async demanda() {
    const inv = await enTienda('inventario');
    if (!inv.some((p) => p.sku === app.filtro.promoSku)) app.filtro.promoSku = inv[0].sku;
    const d = await api(`/api/demanda?tienda=${app.tienda}&sku=${app.filtro.promoSku}`);
    const { error, depuracion, promocion: p } = d;
    const excluidos = depuracion.excluidos.reduce((s, x) => s + x.n, 0);
    const mejora = error.base ? Math.round((1 - error.modelo / error.base) * 100) : 0;
    const escenario = (titulo, e, clase) => el('div', {},
      el('h3', {}, titulo),
      barras(e.dias.map((v, i) => ({ etiqueta: diaFuturo(i), valor: v, clase })), `Demanda prevista ${titulo.toLowerCase()}`),
      el('p', {}, `Pedido sugerido para 10 días: ${e.pedido} unidades.`));
    return [
      el('div', { className: 'cifras' },
        cifra('demanda', 'Error del modelo', `${numero.format(error.modelo)} %`, 'regresión, últimos 28 días'),
        cifra('movimientos', 'Error del promedio móvil', `${numero.format(error.base)} %`, 'línea de comparación'),
        cifra('inventario', 'Mejora', `${mejora} %`, 'menos error que el promedio'),
        cifra('conteo', 'Registros excluidos', excluidos, `de ${numero.format(depuracion.leidos)} ventas leídas`)),
      el('div', { className: 'dos' },
        tarjeta(null, encabezado('Error semanal del modelo', `Se avisa cuando una semana supera ${error.umbral} %.`),
          tabla(['Semana', '#Error', 'Estado'], error.semanas.map((s) => [`Semana ${s.semana}`, `${numero.format(s.error)} %`,
            s.alerta ? el('span', { className: 'estado quiebre' }, 'Revisar modelo') : el('span', { className: 'estado ok' }, 'Dentro del umbral')]))),
        tarjeta(null, encabezado('Depuración del historial', 'Solo las ventas válidas entrenan el modelo.',
          boton('Volver a depurar', () => accion(async () => { await api('/api/depurar', {}); return 'Historial depurado'; }), { className: 'boton claro' })),
        tabla(['Motivo de exclusión', '#Registros'], depuracion.excluidos.map((x) => [x.motivo, x.n])))),
      tarjeta(null,
        encabezado('Simular una promoción', `Stock actual: ${p.stock} unidades.${p.programada ? ' Hay una promoción en el calendario de los próximos 7 días.' : ''}`,
          el('select', { 'aria-label': 'Producto a simular', 'data-foco': 'promo', onchange: (e) => { app.filtro.promoSku = e.target.value; app.dibujar(); } },
            inv.map((x) => el('option', { value: x.sku, selected: x.sku === p.sku }, x.nombre)))),
        el('div', { className: 'mitades' }, escenario('Sin promoción', p.sin, ''), escenario('Con promoción', p.con, 'hoy'))),
    ];
  },

  async sap() {
    const s = await enTienda('sap');
    const abiertas = s.excepciones.filter((e) => e.estado === 'abierta').length;
    return [
      el('section', { className: 'destacado' },
        el('div', {}, el('h2', {}, s.disponible ? 'Interfaz SAP disponible' : 'Interfaz SAP caída'),
          el('p', {}, `${s.pendientes} movimientos pendientes de envío. ${abiertas} excepciones abiertas.`)),
        el('div', { className: 'botones' },
          boton('Ejecutar robot', () => accion(async () => { const r = await api('/api/robot', {}); return `Robot: ${r.resultado}. ${r.enviados} enviados, ${r.diferencias} diferencias`; }), { className: 'boton oro' }),
          boton(s.disponible ? 'Simular caída de SAP' : 'Restablecer SAP', () => accion(async () => {
            await api('/api/sap', { disponible: !s.disponible });
            return s.disponible ? 'SAP quedó sin respuesta' : 'SAP disponible nuevamente';
          }), { className: 'boton claro' }))),
      tarjeta(null, encabezado('Bandeja de excepciones', 'Cada falla queda con responsable y estado. El resto del flujo sigue funcionando.'),
        s.excepciones.length ? tabla(['Fecha', 'Tienda', 'Detalle', 'Responsable', 'Estado', 'Acción'], s.excepciones.map((e) => [
          momento(e.creada), e.tienda ?? 'Cadena', e.detalle, e.responsable, insignia(e.estado),
          e.estado === 'abierta'
            ? boton(e.tipo === 'interfaz' ? 'Reintentar' : 'Corregir en SAP', () => accion(async () => { await api(`/api/excepciones/${e.id}/resolver`, {}); return 'Excepción resuelta'; }), { className: 'boton claro' })
            : e.resuelta_por,
        ])) : vacio('Sin excepciones. Ejecute el robot para conciliar.')),
      tarjeta(null, encabezado('Conciliación de esta tienda', 'Compara el stock del sistema con el de SAP.'),
        s.diferencias.length ? tabla(['Producto', '#Sistema', '#SAP', '#Pendiente', '#Sin explicar', 'Motivo'], s.diferencias.map((d) => [
          d.nombre, d.sistema, d.sap, d.pendiente, d.sinExplicar, d.motivo])) : vacio('Sistema y SAP coinciden.')),
      el('div', { className: 'dos' },
        tarjeta('Ejecuciones del robot', s.ejecuciones.length ? tabla(['Fecha', 'Resultado', '#Enviados', '#Diferencias'], s.ejecuciones.map((x) => [momento(x.hora), x.resultado, x.enviados, x.diferencias]))
          : vacio('El robot aún no se ejecuta.')),
        tarjeta('Duplicados bloqueados', s.rechazos.length ? tabla(['Fecha', 'Transacción', 'Motivo'], s.rechazos.map((x) => [momento(x.hora), x.tx.slice(0, 8), x.motivo]))
          : vacio('No se han recibido transacciones repetidas.'))),
    ];
  },

  async auditoria() {
    let filas;
    try {
      filas = await api('/api/auditoria');
    } catch (e) {
      if (e.estado !== 403) throw e;
      return [tarjeta('Acceso restringido', vacio(`${e.message}. Cambie a Gerencia, Operador TI o Administrador.`))];
    }
    const perfiles = await api('/api/perfiles');
    return [tarjeta(null, encabezado('Registro de auditoría', `Cada intento de cambio queda registrado con el perfil. Perfiles: ${perfiles.map((p) => p.nombre).join(', ')}.`),
      filas.length ? tabla(['Fecha', 'Perfil', 'Acción', 'Resultado', 'Detalle'], filas.map((a) => [
        momento(a.hora), a.perfil, a.accion.replace('/api/', ''), insignia(a.resultado), el('span', { className: 'detalle' }, a.detalle)]))
        : vacio('Todavía no hay acciones registradas.'))];
  },
};
