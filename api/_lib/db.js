import './env.js';
import { neon } from '@neondatabase/serverless';

let cachedSql = null;

/**
 * Devuelve una instancia reutilizable del cliente serverless de Neon PostgreSQL.
 * El frontend NUNCA se conecta directo a Neon; todas las consultas pasan por /api/*.
 */
export function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes('TU_USUARIO') || url.includes('TU_HOST')) {
    throw new Error(
      'DATABASE_URL no está configurada correctamente en las variables de entorno.'
    );
  }
  if (!cachedSql) {
    cachedSql = neon(url);
  }
  return cachedSql;
}

export default getDb;
