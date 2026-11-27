import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { abrir } from './db.js';
import { crearServidor } from './app.js';

const datos = new URL('../datos/', import.meta.url);
mkdirSync(datos, { recursive: true });
const db = abrir(process.env.BD ?? fileURLToPath(new URL('retailmax.db', datos)));
const puerto = Number(process.env.PORT) || 3000;

crearServidor(db).listen(puerto, '127.0.0.1', () => {
  console.log(`RetailMax disponible en http://localhost:${puerto}`);
});
