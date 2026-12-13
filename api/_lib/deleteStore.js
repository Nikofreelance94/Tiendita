import { del } from '@vercel/blob';
import { loadLocalEnv } from './env.js';
import { getDb } from './db.js';
import { isUuid } from './storeAccess.js';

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
 * Elimina permanentemente una tienda limpiando todas sus imágenes en Vercel Blob
 * (logo, fondo Canva, fotos de productos y fotos de combos) y borrando la fila en Neon
 * (ON DELETE CASCADE elimina secciones, productos, combos, pedidos y logs de IA).
 */
export async function deleteStoreCompletely(rawStoreId) {
  loadLocalEnv();
  const storeId = String(rawStoreId || '').trim();
  if (!isUuid(storeId)) {
    throw new Error('Identificador de tienda inválido.');
  }

  const sql = getDb();

  // 1. Recolectar todas las URLs de imágenes asociadas a la tienda en Neon
  const [storeRows, productRows, comboRows] = await Promise.all([
    sql`
      SELECT
        id,
        name,
        slug,
        brand_theme->>'logo_url' AS logo_url,
        canva_bg_url
      FROM stores
      WHERE id = ${storeId}
      LIMIT 1
    `,
    sql`
      SELECT image_url
      FROM products
      WHERE store_id = ${storeId}
        AND image_url IS NOT NULL
        AND image_url <> ''
    `,
    sql`
      SELECT image_url
      FROM combos
      WHERE store_id = ${storeId}
        AND image_url IS NOT NULL
        AND image_url <> ''
    `,
  ]);

  if (!storeRows.length) {
    return { found: false, store: null, deletedBlobsCount: 0 };
  }

  const store = storeRows[0];
  const candidateUrls = [
    store.logo_url,
    store.canva_bg_url,
    ...productRows.map((p) => p.image_url),
    ...comboRows.map((c) => c.image_url),
  ];

  const blobUrls = Array.from(
    new Set(candidateUrls.filter((url) => isVercelBlobUrl(url)).map((u) => u.trim()))
  );

  // 2. Eliminar imágenes en Vercel Blob dentro de try/catch para no detener el borrado si falta alguna
  let deletedBlobsCount = 0;
  if (blobUrls.length > 0) {
    const auth = resolveBlobAuth();
    if (auth) {
      try {
        await del(blobUrls, auth);
        deletedBlobsCount = blobUrls.length;
      } catch (batchErr) {
        console.warn('[deleteStoreCompletely] Fallback borrado individual en Blob:', batchErr?.message);
        for (const url of blobUrls) {
          try {
            await del(url, auth);
            deletedBlobsCount += 1;
          } catch (singleErr) {
            console.warn('[deleteStoreCompletely] Blob omitido:', singleErr?.message);
          }
        }
      }
    }
  }

  // 3. Borrar la tienda en Neon (ON DELETE CASCADE limpia todo el árbol dependiente)
  const deletedRows = await sql`
    DELETE FROM stores
    WHERE id = ${storeId}
    RETURNING id, name, slug
  `;

  return {
    found: deletedRows.length > 0,
    store: deletedRows[0] || null,
    deletedBlobsCount,
  };
}
