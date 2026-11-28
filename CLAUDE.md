# CLAUDE.md: retailmax-mvp

## Proyecto

- Qué hace: MVP académico de inventario perpetuo para el caso de estudio RetailMax (ATY1103).
- Nivel 2 (servidor con funciones y datos de ejemplo, sin cuentas ni datos reales).
- Datos: ver `docs/inventario-datos.md`.

## Comandos

```bash
npm start      # servidor en http://localhost:3000
npm test       # pruebas de la API
npm run pos    # punto de venta simulado, con el servidor en marcha
```

## Despliegue

- No se despliega en internet: se ejecuta en el equipo local.
- CI en cada push a `main` y en cada pull request: pruebas y búsqueda de secretos.
- Volver atrás: `git revert` del cambio.

## Reglas para el asistente

- Plan corto antes de un cambio grande; cambios pequeños.
- Mostrar el resultado de cada prueba y decir lo que no se probó.
- Pedir confirmación antes de publicar o borrar.
- No escribir secretos ni datos reales en el repositorio.
- Entrada externa: validar en el servidor; nunca insertarla como HTML ni concatenarla en consultas o comandos.
- Mantener la política de contenido sin scripts ni estilos en línea.
- Sin dependencias ni terceros que no se justifiquen y se anoten en el inventario y la CSP.
- No desactivar controles ni pruebas para que algo pase.
- Actualizar la documentación en el mismo cambio.

## Excepciones aceptadas

| Excepción | Motivo | Responsable | Vence |
| --- | --- | --- | --- |
| Sin autenticación (los perfiles se eligen sin contraseña) | Solo escucha en el equipo local | Equipo del proyecto | Antes de publicarlo en internet |
| Sin HTTPS ni HSTS | Tráfico local | Equipo del proyecto | Antes de publicarlo en internet |
