// Operación diaria: panel, venta, inventario, reposición, conteo y movimientos.
import { app, guardado, el, api, enTienda, accion, avisar, boton, insignia, tarjeta, vacio, sello, producto, coincide,
  cifra, encabezado, tabla, opciones, buscador, barras, nivel, pesos, numero, momento } from './ui.js';

const TIPOS = { venta: 'Venta', devolucion: 'Devolución', recepcion: 'Recepción', ajuste: 'Ajuste' };

async function cobrar() {
  const tipo = app.filtro.modo;
  const envio = { tipo, txId: crypto.randomUUID(), tienda: app.tienda, items: [...app.carro].map(([sku, cantidad]) => ({ sku, cantidad })) };
  await accion(async () => {
    if (!app.conectado) {
      app.cola.push(envio);
      guardado.escribir('cola', app.cola);
      app.carro.clear();
      return 'Guardada en la cola sin conexión';
    }
    const r = await api(tipo === 'venta' ? '/api/ventas' : '/api/devoluciones', envio);
    app.carro.clear();
    app.ultima = envio;
    return `${tipo === 'venta' ? 'Venta registrada' : 'Devolución registrada'} por ${pesos.format(r.total)}`;
  });
}

export const vistas = {
  async panel() {
    const [r, tiendas, o] = await Promise.all([enTienda('resumen'), api('/api/cadena'), api('/api/opciones')]);
    const n = r.porReponer;
    return [
      el('section', { className: 'destacado' },
        el('div', {},
          el('h2', {}, n ? `${n} ${n === 1 ? 'producto necesita' : 'productos necesitan'} reposición` : 'El stock está bajo control'),
          el('p', {}, n ? 'Revise las cantidades sugeridas y apruebe las órdenes.' : 'No hay órdenes pendientes de decisión.')),
        el('a', { className: 'boton oro', href: n ? '#reposicion' : '#venta' }, n ? 'Revisar órdenes' : 'Registrar una venta')),
      el('div', { className: 'cifras' },
        cifra('venta', 'Vendidas hoy', numero.format(r.ventasHoy), 'unidades'),
        cifra('inventario', 'En stock', numero.format(r.unidades), `${pesos.format(r.valor)} a precio de venta`),
        cifra('reposicion', 'Por reponer', r.porReponer, `${r.quiebres} en quiebre`),
        cifra('conteo', 'Merma', r.merma, 'unidades registradas')),
      el('div', { className: 'dos' },
        tarjeta('Ventas de los últimos 14 días', barras(r.serie.map((s, i) => ({
          etiqueta: i === 13 ? 'Hoy' : `${s.fecha.slice(8)}/${s.fecha.slice(5, 7)}`, valor: s.unidades, clase: i === 13 ? 'hoy' : '' })),
        'Unidades vendidas por día en los últimos 14 días')),
        tarjeta('Alertas', r.alertas.length
          ? el('ul', { className: 'lista' }, r.alertas.slice(0, 5).map((p) => el('li', { className: 'alerta' },
            producto(p),
            el('div', {}, nivel(p), el('small', {}, `Stock ${p.cantidad}, reorden ${p.puntoReorden}, pedir ${p.sugerido}`)),
            p.atencion
              ? el('span', { className: 'estado ok' }, p.atencion)
              : el('select', { 'aria-label': `Marcar acción para ${p.nombre}`, onchange: (e) => accion(async () => {
                await api('/api/alertas', { tienda: app.tienda, sku: p.sku, accion: e.target.value });
                return `Alerta atendida: ${p.nombre}`;
              }) }, el('option', { value: '', disabled: true, selected: true }, 'Marcar acción'), o.acciones.map((a) => el('option', {}, a))))))
          : vacio('No hay alertas.'))),
      tarjeta('Cadena de tiendas', tabla(['Tienda', '#Quiebre', '#Por reponer', '#Sobrestock', '#Merma', '#Inventario'], tiendas.map((t) => [
        `${t.id} ${t.nombre}`, `${numero.format(t.quiebre)} %`, t.porReponer, pesos.format(t.sobrestock), t.merma, pesos.format(t.valor)]))),
    ];
  },

  async venta() {
    const inv = await enTienda('inventario');
    const esVenta = app.filtro.modo === 'venta';
    const reservado = (sku) => app.cola.filter((v) => v.tienda === app.tienda && v.tipo !== 'devolucion').flatMap((v) => v.items).filter((i) => i.sku === sku).reduce((s, i) => s + i.cantidad, 0);
    const libre = (p) => (esVenta ? p.cantidad - reservado(p.sku) - (app.carro.get(p.sku) ?? 0) : 999 - (app.carro.get(p.sku) ?? 0));
    const sumar = (sku, d) => { const q = (app.carro.get(sku) ?? 0) + d; if (q > 0) app.carro.set(sku, q); else app.carro.delete(sku); app.dibujar(); };
    const catalogo = el('div', { className: 'productos' });
    const llenar = () => catalogo.replaceChildren(...inv
      .filter((p) => coincide(p) && (app.filtro.categoria === 'Todo' || p.categoria === app.filtro.categoria))
      .map((p) => el('button', { type: 'button', className: 'producto', disabled: libre(p) <= 0, 'data-foco': p.sku, onclick: () => sumar(p.sku, 1) },
        sello(p.categoria), el('span', {}, p.nombre), el('b', {}, pesos.format(p.precio)), el('small', {}, `${Math.max(0, p.cantidad - reservado(p.sku))} en stock`))));
    llenar();
    const categorias = ['Todo', ...new Set(inv.map((p) => p.categoria))].map((c) => [c, c]);
    const lineas = [...app.carro].map(([sku, q]) => ({ p: inv.find((x) => x.sku === sku), q }));
    const total = lineas.reduce((s, l) => s + l.q * l.p.precio, 0);
    const pendientes = app.cola.filter((v) => v.tienda === app.tienda).length;
    const paso = (texto, p, d, disabled) => boton(texto, () => sumar(p.sku, d), { className: 'boton claro', disabled, 'data-foco': `${p.sku}${d}`,
      'aria-label': `${d > 0 ? 'Agregar' : 'Quitar'} una unidad de ${p.nombre}` });
    const registrar = esVenta ? 'Registrar venta' : 'Registrar devolución';
    return [el('div', { className: 'dos' },
      tarjeta(null, el('div', { className: 'barra' }, buscador(llenar), opciones(categorias, 'categoria')), catalogo),
      el('section', { className: 'tarjeta carro' },
        el('div', { className: 'barra' }, el('h2', {}, esVenta ? 'Venta actual' : 'Devolución'), opciones([['venta', 'Venta'], ['devolucion', 'Devolución']], 'modo')),
        lineas.length
          ? el('ul', { className: 'lista' }, lineas.map((l) => el('li', {},
            el('div', {}, l.p.nombre, el('small', {}, pesos.format(l.q * l.p.precio))),
            el('div', { className: 'cantidad' }, paso('−', l.p, -1, false), el('b', {}, l.q), paso('+', l.p, 1, libre(l.p) <= 0)))))
          : vacio('Elija productos.'),
        el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, pesos.format(total))),
        boton(app.conectado ? registrar : `${registrar} sin conexión`, cobrar, { className: 'boton oro ancho', disabled: !lineas.length }),
        app.ultima && app.ultima.tienda === app.tienda && boton('Reenviar la última (prueba de duplicado)', () => accion(async () => {
          const r = await api(app.ultima.tipo === 'venta' ? '/api/ventas' : '/api/devoluciones', app.ultima);
          return r.duplicada ? 'Duplicado bloqueado: el stock no cambió' : 'Transacción registrada';
        }), { className: 'boton claro ancho', disabled: !app.conectado }),
        pendientes ? el('p', { className: 'cola' }, `${pendientes} en cola. Se envían al volver la conexión.`) : null))];
  },

  async inventario() {
    const inv = await enTienda('inventario');
    const cuerpo = el('div');
    const llenar = () => {
      const filas = inv.filter(coincide).map((p) => [
        producto(p), el('div', {}, el('b', {}, p.cantidad), nivel(p)), p.puntoReorden, p.enCamino,
        p.cobertura === null ? 'Sin ventas' : `${numero.format(p.cobertura)} días`, p.actualizado ? momento(p.actualizado) : 'Carga inicial', insignia(p.estado)]);
      cuerpo.replaceChildren(filas.length ? tabla(['Producto', 'Stock', '#Reorden', '#En camino', '#Alcanza para', 'Último movimiento', 'Estado'], filas) : vacio('Ningún producto coincide.'));
    };
    llenar();
    return [tarjeta(null, el('div', { className: 'barra' }, buscador(llenar)), cuerpo)];
  },

  async reposicion() {
    const [r, inv, ords] = await Promise.all(['resumen', 'inventario', 'ordenes'].map(enTienda));
    const sugeridas = inv.filter((p) => p.sugerido > 0).map((p) => ({
      p, campo: el('input', { type: 'number', min: 1, max: 9999, value: p.sugerido, 'aria-label': `Cantidad a pedir de ${p.nombre}` }),
    }));
    const pedir = ({ p, campo }) => api('/api/ordenes', { tienda: app.tienda, sku: p.sku, cantidad: Number(campo.value) });
    const { despacho, seguridad, cobertura } = r.reglas;
    return [
      tarjeta(null,
        encabezado('Órdenes sugeridas por el robot', `Se pide cuando el stock no cubre ${despacho} días de despacho y ${seguridad} de resguardo. La cantidad cubre ${cobertura} días.`,
          sugeridas.length > 1 && boton(`Aprobar las ${sugeridas.length}`, () => accion(async () => {
            for (const s of sugeridas) await pedir(s);
            return `${sugeridas.length} órdenes aprobadas`;
          }), { className: 'boton oro', disabled: !app.conectado })),
        sugeridas.length ? tabla(['Producto', '#Stock', '#Demanda 7 días', 'Cantidad a pedir', 'Decisión'], sugeridas.map((s) => [
          producto(s.p), s.p.cantidad, s.p.pronostico.reduce((a, b) => a + b, 0), s.campo,
          boton('Aprobar', () => accion(async () => { const o = await pedir(s); return o.sap ? `Orden creada en SAP ${o.sap}` : 'Orden aprobada, pendiente de SAP'; }), { disabled: !app.conectado })]))
          : vacio('No hay órdenes pendientes de decisión.')),
      tarjeta('Órdenes aprobadas', ords.length ? tabla(['Número SAP', 'Producto', '#Cantidad', 'Aprobada por', 'Estado', 'Recepción'], ords.map((o) => [
        o.sap ?? 'Pendiente', producto(o), o.cantidad, el('div', {}, o.aprobada_por, el('small', {}, momento(o.creada))), insignia(o.estado),
        o.estado === 'en_camino'
          ? boton('Recibir', () => accion(async () => { await api(`/api/ordenes/${o.id}/recibir`, {}); return `Mercadería recibida: ${o.nombre}`; }), { className: 'boton claro', disabled: !app.conectado })
          : momento(o.recibida),
      ])) : vacio('Todavía no se aprueban órdenes.')),
    ];
  },

  async conteo() {
    const [inv, c, o] = await Promise.all([enTienda('inventario'), enTienda('conteos'), api('/api/opciones')]);
    const actual = () => inv.find((p) => p.sku === sel.value);
    const sel = el('select', { onchange: () => { app.filtro.sku = sel.value; revisar(); } }, inv.map((p) => el('option', { value: p.sku }, p.nombre)));
    if (inv.some((p) => p.sku === app.filtro.sku)) sel.value = app.filtro.sku;
    const fisico = el('input', { type: 'number', min: 0, max: 99999, required: true, oninput: () => revisar() });
    const motivo = el('select', {}, o.motivos.map((m) => el('option', {}, m)));
    const aviso = el('p', { className: 'diferencia' });
    const revisar = () => {
      const p = actual();
      const d = Number(fisico.value) - p.cantidad;
      const sin = fisico.value === '';
      aviso.className = `diferencia ${sin ? '' : d < 0 ? 'falta' : d > 0 ? 'sobra' : 'igual'}`;
      aviso.textContent = sin ? `El sistema registra ${p.cantidad} unidades.`
        : d === 0 ? 'Coincide con el sistema.'
          : `${d < 0 ? 'Faltan' : 'Sobran'} ${Math.abs(d)} unidades respecto de las ${p.cantidad} del sistema.`;
    };
    revisar();
    const form = el('form', { onsubmit: (e) => {
      e.preventDefault();
      const p = actual();
      const contado = Number(fisico.value);
      // Una diferencia grande suele ser un error de digitación: se pide confirmar.
      if (Math.abs(contado - p.cantidad) > p.cantidad * 0.2 && !confirm(`Contó ${contado} y el sistema registra ${p.cantidad}. ¿Ajustar el stock?`)) return;
      accion(async () => {
        const r = await api('/api/conteos', { tienda: app.tienda, sku: p.sku, fisico: contado, motivo: motivo.value });
        return r.diferencia === 0 ? 'El conteo coincide con el sistema' : `Stock ajustado en ${r.diferencia > 0 ? '+' : ''}${r.diferencia} unidades`;
      });
    } },
      el('div', { className: 'fila' }, el('label', {}, 'Producto', sel), el('label', {}, 'Unidades contadas', fisico), el('label', {}, 'Motivo si hay diferencia', motivo),
        el('button', { type: 'submit', className: 'boton', disabled: !app.conectado }, 'Registrar conteo')),
      aviso);
    return [
      tarjeta('Conteo cíclico', form),
      tarjeta(null, encabezado('Contar primero', 'Prioridad por venta en pesos, diferencias anteriores y tiempo sin contar.'),
        tabla(['Producto', '#Stock en sistema', 'Último conteo', 'Decisión'], c.prioridad.map((p) => [producto(p), p.cantidad, p.ultimo ? momento(p.ultimo) : 'Sin conteo',
          boton('Contar', () => { app.filtro.sku = p.sku; sel.value = p.sku; revisar(); fisico.focus(); }, { className: 'boton claro' })]))),
      tarjeta('Registro de conteos', c.registro.length ? tabla(['Fecha', 'Producto', '#Contado', '#Diferencia', 'Motivo', 'Usuario'], c.registro.map((x) => [
        momento(x.hora), x.nombre, x.fisico, x.diferencia, x.motivo, x.usuario])) : vacio('Todavía no hay conteos.')),
    ];
  },

  async movimientos() {
    const todos = await enTienda('movimientos');
    const m = todos.filter((x) => app.filtro.tipo === 'Todo' || x.tipo === app.filtro.tipo);
    const csv = () => {
      const celda = (v) => `"${String(v).replace(/^[=+\-@](?!\d)/, "'$&").replaceAll('"', '""')}"`;
      const texto = [['Fecha', 'Tipo', 'Código', 'Producto', 'Unidades', 'Usuario', 'Detalle'], ...m.map((x) => [momento(x.hora), TIPOS[x.tipo], x.sku, x.nombre, x.cantidad, x.usuario, x.detalle])]
        .map((f) => f.map(celda).join(';')).join('\r\n');
      const url = URL.createObjectURL(new Blob([`﻿${texto}`], { type: 'text/csv;charset=utf-8' }));
      el('a', { href: url, download: `movimientos-${app.tienda}.csv` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      avisar('Archivo de movimientos generado');
    };
    return [tarjeta(null,
      el('div', { className: 'barra' }, opciones([['Todo', 'Todo'], ...Object.entries(TIPOS)], 'tipo'), boton('Descargar CSV', csv, { className: 'boton claro', disabled: !m.length })),
      m.length ? tabla(['Fecha', 'Tipo', 'Producto', '#Unidades', 'Usuario', 'Detalle', 'SAP'], m.map((x) => [
        momento(x.hora), TIPOS[x.tipo], producto(x), x.cantidad > 0 ? `+${x.cantidad}` : x.cantidad, x.usuario, x.detalle, x.enviado ? 'Enviado' : 'Pendiente']))
        : vacio('Las ventas, devoluciones, recepciones y ajustes aparecerán aquí.'))];
  },
};
