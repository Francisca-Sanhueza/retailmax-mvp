# Inventario de datos: retailmax-mvp

> Actualizado: 27-11-2026 · Estado: vigente

El proyecto no trata datos personales ni datos reales de ninguna empresa.

| Dato | Para qué | Dónde queda | Terceros | Cómo se borra |
| --- | --- | --- | --- | --- |
| Tiendas y productos de ejemplo | Mostrar el inventario | SQLite local (`datos/`) | Ninguno | Borrar `datos/` |
| Ventas, stock, órdenes y ajustes | Funcionamiento del prototipo | SQLite local (`datos/`) | Ninguno | Botón de reinicio o borrar `datos/` |
| Valor de la UF | Referencia en pantalla | Memoria del servidor, una hora | mindicador.cl y findic.cl; no reciben datos del sistema | Al detener el servidor |

## Cookies y almacenamiento del navegador

No usa cookies.

| Nombre | Para qué | Duración | ¿Esencial? |
| --- | --- | --- | --- |
| `tienda` | Recordar la tienda elegida | Hasta borrar los datos del sitio | Sí |
| `conectado` | Recordar el modo sin conexión | Hasta borrar los datos del sitio | Sí |
| `cola` | Ventas pendientes de envío | Hasta enviarlas | Sí |

## Secretos

No usa.
