import { del } from '@vercel/blob';
import { loadLocalEnv } from './env.js';
import { getDb } from './db.js';
import { getSession, sendJson, verifyCsrfOrigin } from './auth.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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
  if (MUTATING_METHODS.has(String(req?.method || '').toUpperCase())) {
    if (!verifyCsrfOrigin(req, res)) {
      return null;
    }
  }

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

function extractBlobStorePrefixFromToken() {
  loadLocalEnv();
  const explicitHost = String(process.env.BLOB_PUBLIC_HOST || '').trim().toLowerCase();
  if (explicitHost) return { exactHost: explicitHost };

  const storeIdEnv = String(process.env.BLOB_STORE_ID || '').trim().toLowerCase();
  if (storeIdEnv) {
    const cleanId = storeIdEnv.replace(/^store_/i, '');
    if (cleanId) return { storePrefix: cleanId };
  }

  const rwToken = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  const match = rwToken.match(/^vercel_blob_rw_([^_]+)_/i);
  if (match?.[1]) {
    return { storePrefix: match[1].toLowerCase() };
  }

  return {};
}

export function isOwnedVercelBlobUrl(url, { storeId = '', userId = '', expectedHost = '' } = {}) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;

    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('.blob.vercel-storage.com')) return false;

    if (expectedHost && host !== String(expectedHost).toLowerCase()) {
      return false;
    }

    const hostConstraint = extractBlobStorePrefixFromToken();
    if (hostConstraint.exactHost && host !== hostConstraint.exactHost) {
      return false;
    }
    if (
      hostConstraint.storePrefix &&
      !host.startsWith(`${hostConstraint.storePrefix}.`)
    ) {
      return false;
    }

    const pathname = parsed.pathname || '';
    if (pathname.includes('..') || pathname.includes('\\')) return false;

    const cleanStoreId = String(storeId || '').trim();
    const cleanUserId = String(userId || '').trim();

    if (cleanStoreId && pathname.startsWith(`/stores/${cleanStoreId}/`)) {
      return true;
    }
    // Compatibilidad controlada únicamente con blobs previos de este mismo usuario
    if (cleanUserId && pathname.startsWith(`/tiendita/${cleanUserId}/`)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function resolveBlobAuth() {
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
 * Elimina de forma segura un archivo gestionado en Vercel Blob perteneciente a la tienda.
 */
export async function deleteBlobIfManaged(url, ownership = {}) {
  if (!isOwnedVercelBlobUrl(url, ownership)) return false;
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
