# Proyecto

MVP académico de inventario perpetuo para el caso de estudio RetailMax (ATY1103). Datos de ejemplo, sin sistemas reales conectados.

## Comandos

- `npm start`: servidor en http://localhost:3000
- `npm test`: pruebas de la API
- `npm run pos`: punto de venta simulado

## Despliegue

No se despliega. Solo se ejecuta en el equipo local.

## Reglas para el asistente

- Sin dependencias externas salvo que se justifique.
- En el front insertar texto con `textContent`; no usar `innerHTML` ni `eval`.
- Mantener la política de seguridad de contenido sin scripts en línea.
- Consultas SQL siempre con parámetros.
- Validar cada campo recibido y responder errores genéricos ante fallas internas.
- Las llamadas a servicios externos van a destinos fijos y con tiempo máximo.
- No guardar secretos ni datos reales en el repositorio.
- Pedir confirmación antes de publicar.

## Excepciones

El servidor no tiene autenticación porque solo escucha en el equipo local.
