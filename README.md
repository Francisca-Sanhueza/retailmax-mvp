# RetailMax: MVP de inventario perpetuo

Producto mínimo viable académico para la asignatura Gestión de Proyectos Informáticos (ATY1103), Duoc UC. Equipo: Francisca Sanhueza, Fabiola Villagra e Ignacio González.

El caso es de estudio. Los datos son de ejemplo y las integraciones con SAP Retail y con el punto de venta están simuladas.

## Cómo ejecutarlo

Requiere Node.js 24 o superior. No usa paquetes externos, por lo que no hay nada que instalar.

En Windows, haga doble clic en `iniciar.bat`. En cualquier sistema:

```
npm start
```

Después abra http://localhost:3000 y deje abierta la ventana del servidor: si se cierra, la página deja de responder.

La base de datos se crea sola en `datos/` con 28 días de ventas de ejemplo. El botón **Reiniciar datos de ejemplo** vuelve al estado inicial. Al iniciar en un día posterior, los datos de ejemplo se generan de nuevo para que lleguen hasta el día anterior.

Con el servidor en marcha, en otra terminal se puede simular un punto de venta externo:

```
npm run pos
```

Las pruebas automáticas se ejecutan con:

```
npm test
```

## Arquitectura

| Capa | Archivo | Función |
| --- | --- | --- |
| Front | `public/` | Seis secciones en HTML, CSS y JavaScript que consumen la API |
| Back | `server/app.js` | Servidor HTTP y API REST |
| Reglas | `server/logica.js` | Ventas, predicción, reposición y conteos |
| Datos | `server/db.js` | Base de datos SQLite y datos de ejemplo |
| Cliente externo | `scripts/pos.js` | Punto de venta simulado |

## API

| Método y ruta | Uso |
| --- | --- |
| `GET /api/tiendas` | Lista de tiendas |
| `GET /api/resumen?tienda=T01` | Indicadores, ventas de 14 días y alertas |
| `GET /api/inventario?tienda=T01` | Stock, punto de reorden, pedido sugerido y pronóstico |
| `POST /api/ventas` | Registra una venta y descuenta stock. Repetir el mismo `txId` no descuenta dos veces |
| `GET /api/ordenes?tienda=T01` | Órdenes de reposición |
| `POST /api/ordenes` | Aprueba una orden |
| `POST /api/ordenes/{id}/recibir` | Recibe la mercadería |
| `POST /api/conteos` | Registra un conteo físico y ajusta diferencias |
| `GET /api/movimientos?tienda=T01` | Últimos movimientos |
| `GET /api/motivos` | Motivos de ajuste |
| `POST /api/reiniciar` | Restaura los datos de ejemplo |
| `GET /api/uf` | Valor de la UF consumido desde mindicador.cl, con findic.cl como respaldo |

## Reglas de negocio

1. La predicción promedia las ventas del mismo día de la semana en las últimas cuatro semanas.
2. El punto de reorden cubre 3 días de despacho y 2 de seguridad.
3. El pedido sugerido lleva el stock disponible a 10 días de demanda.
4. Ninguna orden se envía sin la aprobación de una persona.
5. Sin conexión, las ventas quedan en una cola del navegador y se envían al reconectar.

## Guion de demostración (3 minutos)

1. Panel: indicadores y alertas de reposición.
2. Vender: registrar una venta, pasar a sin conexión, vender y reconectar.
3. Reposición: aprobar una orden sugerida (o todas) y recibirla.
4. Conteo: registrar una diferencia pequeña y revisar la merma.
5. Movimientos: mostrar la trazabilidad de cada paso.

## Alcance

Es un prototipo para ejecutar en el propio equipo: escucha solo en `127.0.0.1` y no tiene usuarios ni contraseñas. Las escrituras aceptan solo JSON del mismo origen, con un máximo de 300 por minuto. Antes de publicarlo en internet habría que agregar autenticación, permisos por tienda, cifrado en tránsito y respaldos.
