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

La base de datos se crea sola en `datos/` con 140 días de ventas de ejemplo. El botón **Reiniciar datos de ejemplo** vuelve al estado inicial. Al iniciar en un día posterior, los datos de ejemplo se generan de nuevo para que lleguen hasta el día anterior.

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
| Front | `public/` | Nueve secciones en HTML, CSS y JavaScript que consumen la API |
| Back | `server/app.js` | Servidor HTTP, API REST, permisos y auditoría |
| Reglas | `server/logica.js` | Ventas, devoluciones, reposición, conteos y alertas |
| Modelo | `server/modelo.js` | Predicción de demanda y medición de su error |
| SAP y robot | `server/sap.js` | Interfaz simulada, conciliación y excepciones |
| Datos | `server/db.js` | Base de datos SQLite, datos de ejemplo y depuración |
| Cliente externo | `scripts/pos.js` | Punto de venta simulado |

## Cobertura del backlog

| Historias | Dónde se ven |
| --- | --- |
| HU01 a HU04: ventas, cola sin conexión, duplicados y consulta de stock | Vender e Inventario |
| HU05, HU07 y HU13: SAP, conciliación y excepciones | SAP y robot |
| HU06, HU08, HU14 y HU16: depuración, predicción, error y promociones | Demanda |
| HU09 y HU17: alertas y acción en sala | Panel (también en celular) |
| HU10: órdenes sugeridas y aprobadas | Reposición |
| HU11: conteo priorizado | Conteo |
| HU12: quiebre, sobrestock y merma | Panel |
| HU15: perfiles y auditoría | Selector de perfil y Auditoría |

Verlas en el prototipo no significa darlas por terminadas: SAP, el punto de venta y el robot son simulados.

## API

Las escrituras exigen la cabecera `X-Perfil` (`admin`, `jefatura`, `control`, `planificador`, `ti` o `gerencia`). Sin ella solo se puede consultar. Es un perfil de demostración, sin contraseña.

| Método y ruta | Uso |
| --- | --- |
| `GET /api/tiendas`, `/api/perfiles`, `/api/opciones` | Listas de apoyo |
| `GET /api/resumen?tienda=T01` | Indicadores, ventas de 14 días y alertas |
| `GET /api/cadena` | Comparación entre tiendas |
| `GET /api/inventario?tienda=T01` | Stock, punto de reorden, pedido sugerido y pronóstico |
| `POST /api/ventas`, `POST /api/devoluciones` | Mueven stock. Repetir el mismo `txId` no lo hace dos veces |
| `GET /api/ordenes?tienda=T01`, `POST /api/ordenes` | Consulta y aprueba órdenes |
| `POST /api/ordenes/{id}/recibir` | Recibe la mercadería |
| `GET /api/conteos?tienda=T01`, `POST /api/conteos` | Prioridad, registro y nuevo conteo |
| `POST /api/alertas` | Marca la acción sobre una alerta |
| `GET /api/demanda?tienda=T01&sku=SKU1001` | Error del modelo, depuración y promoción |
| `POST /api/depurar` | Vuelve a depurar el historial |
| `GET /api/sap?tienda=T01`, `POST /api/sap` | Estado de SAP y simulación de su caída |
| `POST /api/robot` | Ejecuta el robot |
| `POST /api/excepciones/{id}/resolver` | Resuelve una excepción |
| `GET /api/movimientos?tienda=T01` | Últimos movimientos |
| `GET /api/auditoria` | Registro de auditoría (perfiles autorizados) |
| `POST /api/reiniciar` | Restaura los datos de ejemplo |
| `GET /api/uf` | Valor de la UF desde mindicador.cl, con findic.cl como respaldo |

## Reglas de negocio

1. La predicción es una regresión regularizada con día de la semana, tendencia y promoción.
2. El punto de reorden cubre 3 días de despacho y 2 de seguridad.
3. El pedido sugerido lleva el stock disponible a 10 días de demanda.
4. Ninguna orden se crea sin la aprobación de una persona.
5. Sin conexión, las ventas y devoluciones quedan en una cola del navegador.
6. El error semanal del modelo sobre 12 % genera un aviso.

## Guion de demostración (3 minutos)

1. Panel: alertas y comparación de tiendas.
2. Vender: pasar a sin conexión, vender, reconectar y reenviar un duplicado.
3. SAP y robot: simular la caída, aprobar una orden en Reposición, restablecer y resolver las excepciones.
4. Reposición y Conteo: recibir la mercadería y registrar una diferencia pequeña.
5. Demanda: comparar el modelo y simular una promoción.
6. Cambiar a Planificador, intentar una venta y revisar Auditoría con el perfil Gerencia.

## Alcance

Es un prototipo para ejecutar en el propio equipo: escucha solo en `127.0.0.1` y no tiene usuarios ni contraseñas. Las escrituras aceptan solo JSON del mismo origen, con un máximo de 300 por minuto. Antes de publicarlo en internet habría que agregar autenticación, permisos por tienda, cifrado en tránsito y respaldos.
