import { put, del } from '@vercel/blob';
import { loadLocalEnv } from './_lib/env.js';
import { getSession, readJsonBody, sendJson } from './_lib/auth.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_IMAGE_BYTES = 200 * 1024; // Margen de seguridad (cliente comprime a <= 150KB WebP)
const ALLOWED_FOLDERS = new Set(['logos', 'products', 'combos', 'banners']);

function isValidWebpBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  const riff = buf.toString('ascii', 0, 4);
  const webp = buf.toString('ascii', 8, 12);
  return riff === 'RIFF' && webp === 'WEBP';
}

function isVercelBlobUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.endsWith('.blob.vercel-storage.com')
    );
  } catch {
    return false;
  }
}

function sanitizeFilename(name) {
  const clean = String(name || 'imagen')
    .toLowerCase()
    .replace(/\.webp$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${clean || 'imagen'}.webp`;
}

async function readRawBuffer(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (typeof req.body === 'string' && req.body.length > 0) {
    return Buffer.from(req.body, 'binary');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'binary') : chunk;
    total += buf.length;
    if (total > MAX_IMAGE_BYTES + 1024) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

/**
 * Resuelve credenciales de Vercel Blob:
 * - Soporta token estático (BLOB_READ_WRITE_TOKEN)
 * - Soporta autenticación OIDC moderna de Vercel (BLOB_STORE_ID + VERCEL_OIDC_TOKEN)
 */
function resolveBlobAuth() {
  const rwToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (rwToken && rwToken !== 'vercel_blob_rw_...' && !rwToken.includes('AQUI_TU_TOKEN')) {
    return { token: rwToken };
  }

  const oidcToken = process.env.VERCEL_OIDC_TOKEN;
  const storeId = process.env.BLOB_STORE_ID;
  if (oidcToken && storeId) {
    return { oidcToken, storeId };
  }

  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    loadLocalEnv();
    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 401, { error: 'Debes iniciar sesión para subir imágenes.' });
    }

    const blobAuth = resolveBlobAuth();
    if (!blobAuth) {
      return sendJson(res, 500, {
        error:
          'Vercel Blob no está configurado. Define BLOB_READ_WRITE_TOKEN o conecta un Blob store público (BLOB_STORE_ID + VERCEL_OIDC_TOKEN).',
      });
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let imageBuffer;
    let folder = 'logos';
    let filename = 'logo.webp';
    let oldUrl = null;

    if (contentType.includes('application/json')) {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || body.imageBase64 || '');
      const match = dataUrl.match(/^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        return sendJson(res, 400, {
          error: 'La imagen debe enviarse comprimida en formato WebP válido.',
        });
      }
      imageBuffer = Buffer.from(match[1], 'base64');
      folder = ALLOWED_FOLDERS.has(body.folder) ? body.folder : 'logos';
      filename = sanitizeFilename(body.filename || 'logo');
      oldUrl = body.oldUrl || null;
    } else if (contentType.includes('image/webp')) {
      imageBuffer = await readRawBuffer(req);
      const rawFolder = String(req.headers['x-folder'] || 'logos');
      folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : 'logos';
      filename = sanitizeFilename(req.headers['x-filename'] || 'logo');
      oldUrl = req.headers['x-old-url'] ? String(req.headers['x-old-url']) : null;
    } else {
      return sendJson(res, 415, {
        error: 'Tipo de contenido no soportado. Envía image/webp o JSON con dataUrl WebP.',
      });
    }

    if (!imageBuffer || imageBuffer.length === 0) {
      return sendJson(res, 400, { error: 'La imagen está vacía.' });
    }

    if (imageBuffer.length > MAX_IMAGE_BYTES) {
      return sendJson(res, 413, {
        error: `La imagen supera el límite permitido (${Math.round(MAX_IMAGE_BYTES / 1024)} KB).`,
      });
    }

    if (!isValidWebpBuffer(imageBuffer)) {
      return sendJson(res, 400, {
        error: 'El archivo no corresponde a una imagen WebP válida.',
      });
    }

    const blobPath = `tiendita/${session.userId}/${folder}/${filename}`;
    const uploaded = await put(blobPath, imageBuffer, {
      access: 'public',
      contentType: 'image/webp',
      addRandomSuffix: true,
      ...blobAuth,
    });

    let deletedOld = false;
    if (oldUrl && oldUrl !== uploaded.url && isVercelBlobUrl(oldUrl)) {
      try {
        await del(oldUrl, blobAuth);
        deletedOld = true;
      } catch (delErr) {
        console.warn('[upload] No se pudo borrar el archivo previo en Blob:', delErr?.message);
      }
    }

    return sendJson(res, 200, {
      ok: true,
      url: uploaded.url,
      pathname: uploaded.pathname,
      size: imageBuffer.length,
      deletedOld,
    });
  } catch (err) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, {
        error: 'La imagen supera el tamaño máximo permitido.',
      });
    }
    console.error('[upload] Error:', err);
    const detail = err?.message || '';
    if (detail.toLowerCase().includes('private store')) {
      return sendJson(res, 500, {
        error:
          'Tu Vercel Blob store está en modo Privado. Debe ser Público para mostrar logos y fotos del catálogo.',
      });
    }
    return sendJson(res, 500, { error: 'No se pudo subir la imagen a Vercel Blob.' });
  }
}
