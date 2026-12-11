import { del } from '@vercel/blob';
import { loadLocalEnv } from './env.js';
import { getDb } from './db.js';
import { getSession, sendJson } from './auth.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(val) {
  return typeof val === 'string' && UUID_RE.test(val.trim());
}

export function getQueryParam(req, name) {
  const url = new URL(req.url, 'http://localhost');
  return url.searchParams.get(name);
}

/**
 * Verifica sesión autenticada y pertenencia estricta de `storeId` al usuario actual.
 * Si falla, envía la respuesta HTTP correspondiente y devuelve null.
 */
export async function requireOwnedStore(req, res, rawStoreId) {
  loadLocalEnv();
  const session = await getSession(req);
  if (!session) {
    sendJson(res, 401, { error: 'Debes iniciar sesión para administrar el catálogo.' });
    return null;
  }

  const storeId = String(rawStoreId || '').trim();
  if (!isUuid(storeId)) {
    sendJson(res, 400, { error: 'Identificador de tienda (store_id) inválido.' });
    return null;
  }

  const sql = getDb();
  const rows = await sql`
    SELECT id, owner_id, slug, name, plan, max_products
    FROM stores
    WHERE id = ${storeId} AND owner_id = ${session.userId}
    LIMIT 1
  `;

  if (!rows.length) {
    sendJson(res, 403, { error: 'No tienes permiso para acceder a esta tienda.' });
    return null;
  }

  return { session, store: rows[0], sql };
}

/**
 * Verifica que un section_id opcional pertenezca a la misma tienda.
 */
export async function resolveOwnedSectionId(sql, storeId, rawSectionId) {
  if (rawSectionId === undefined || rawSectionId === null || rawSectionId === '') {
    return { valid: true, value: null };
  }
  const sectionId = String(rawSectionId).trim();
  if (!isUuid(sectionId)) {
    return { valid: false, error: 'La sección seleccionada no es válida.' };
  }
  const rows = await sql`
    SELECT id FROM sections WHERE id = ${sectionId} AND store_id = ${storeId} LIMIT 1
  `;
  if (!rows.length) {
    return { valid: false, error: 'La sección seleccionada no pertenece a esta tienda.' };
  }
  return { valid: true, value: sectionId };
}

function isVercelBlobUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.endsWith('.blob.vercel-storage.com')
    );
  } catch {
    return false;
  }
}

function resolveBlobAuth() {
  loadLocalEnv();
  const rwToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (rwToken && rwToken !== 'vercel_blob_rw_...' && !rwToken.includes('AQUI_TU_TOKEN')) {
    return { token: rwToken };
  }
  if (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID) {
    return {
      oidcToken: process.env.VERCEL_OIDC_TOKEN,
      storeId: process.env.BLOB_STORE_ID,
    };
  }
  return null;
}

/**
 * Elimina de forma segura un archivo gestionado en Vercel Blob.
 */
export async function deleteBlobIfManaged(url) {
  if (!isVercelBlobUrl(url)) return false;
  const auth = resolveBlobAuth();
  if (!auth) return false;
  try {
    await del(url.trim(), auth);
    return true;
  } catch (err) {
    console.warn('[catalog] No se pudo borrar archivo en Vercel Blob:', err?.message);
    return false;
  }
}
