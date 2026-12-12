import './env.js';
import { neon, neonConfig, Pool } from '@neondatabase/serverless';

let cachedSql = null;

function getDatabaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url || url.includes('TU_USUARIO') || url.includes('TU_HOST')) {
    throw new Error(
      'DATABASE_URL no está configurada correctamente en las variables de entorno.'
    );
  }
  return url;
}

/**
 * Devuelve una instancia reutilizable del cliente HTTP serverless de Neon PostgreSQL.
 * El frontend NUNCA se conecta directo a Neon; todas las consultas pasan por /api/*.
 */
export function getDb() {
  const url = getDatabaseUrl();
  if (!cachedSql) {
    cachedSql = neon(url);
  }
  return cachedSql;
}

/**
 * Crea un Pool WebSocket de @neondatabase/serverless para ejecutar transacciones reales
 * (BEGIN ... SELECT FOR UPDATE ... COMMIT / ROLLBACK).
 */
export function createDbPool() {
  if (!neonConfig.webSocketConstructor && typeof globalThis.WebSocket === 'function') {
    neonConfig.webSocketConstructor = globalThis.WebSocket;
  }
  return new Pool({ connectionString: getDatabaseUrl() });
}

/**
 * Ejecuta una transacción PostgreSQL real y cierra limpiamente cliente y pool al terminar.
 */
export async function withTransaction(fn) {
  const pool = createDbPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignorar error secundario en rollback
    }
    throw err;
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

export { Pool };
export default getDb;
