import { put, del } from '@vercel/blob';
import { loadLocalEnv } from './_lib/env.js';
import { readJsonBody, sendJson } from './_lib/auth.js';
import {
  isOwnedVercelBlobUrl,
  requireOwnedStore,
  resolveBlobAuth,
} from './_lib/storeAccess.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_IMAGE_BYTES = 500 * 1024; // Tope estricto de 500 KB en servidor
const ALLOWED_FOLDERS = new Set(['logos', 'products', 'combos', 'banners']);
const DATA_URL_RE = /^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/i;

/**
 * Valida el tipo real del archivo mediante magic bytes (solo WebP, JPEG y PNG).
 * Bloquea explícitamente SVG, HTML, XML, scripts y cualquier otro formato.
 */
function detectRealImageFormat(buf) {
  if (!buf || buf.length < 12) return null;

  // Rechazo defensivo contra SVG / HTML / XML disfrazados
  const headText = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return null;
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  return null;
}

function sanitizeFilename(name, ext) {
  const clean = String(name || 'imagen')
    .toLowerCase()
    .replace(/\.(webp|png|jpe?g)$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${clean || 'imagen'}.${ext}`;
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    loadLocalEnv();

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let imageBuffer;
    let rawStoreId = '';
    let folder = 'logos';
    let rawFilename = 'logo';
    let oldUrl = null;

    if (contentType.includes('application/json')) {
      const body = await readJsonBody(req);
      rawStoreId = body.store_id || body.storeId || req.headers['x-store-id'] || '';

      const ctx = await requireOwnedStore(req, res, rawStoreId);
      if (!ctx) return;

      const dataUrl = String(body.dataUrl || body.imageBase64 || '');
      const match = dataUrl.match(DATA_URL_RE);
      if (!match) {
        return sendJson(res, 400, {
          error: 'Formato de imagen no permitido. Solo se aceptan WebP, JPEG o PNG.',
        });
      }
      // Estimación rápida previa al decodificado base64 para evitar picos de memoria
      if (match[2].length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 16) {
        return sendJson(res, 413, {
          error: 'La imagen supera el límite máximo permitido (500 KB).',
        });
      }
      imageBuffer = Buffer.from(match[2], 'base64');
      folder = ALLOWED_FOLDERS.has(body.folder) ? body.folder : 'logos';
      rawFilename = body.filename || 'logo';
      oldUrl = body.oldUrl || null;

      return await finalizeUpload({
        ctx,
        res,
        imageBuffer,
        folder,
        rawFilename,
        oldUrl,
      });
    }

    if (
      contentType.includes('image/webp') ||
      contentType.includes('image/jpeg') ||
      contentType.includes('image/png')
    ) {
      rawStoreId = String(req.headers['x-store-id'] || '');
      const ctx = await requireOwnedStore(req, res, rawStoreId);
      if (!ctx) return;

      imageBuffer = await readRawBuffer(req);
      const rawFolder = String(req.headers['x-folder'] || 'logos');
      folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : 'logos';
      rawFilename = String(req.headers['x-filename'] || 'logo');
      oldUrl = req.headers['x-old-url'] ? String(req.headers['x-old-url']) : null;

      return await finalizeUpload({
        ctx,
        res,
        imageBuffer,
        folder,
        rawFilename,
        oldUrl,
      });
    }

    return sendJson(res, 415, {
      error: 'Tipo de contenido no soportado. Solo se permiten imágenes WebP, JPEG o PNG.',
    });
  } catch (err) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, {
        error: 'La imagen supera el límite máximo permitido (500 KB).',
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

async function finalizeUpload({ ctx, res, imageBuffer, folder, rawFilename, oldUrl }) {
  const blobAuth = resolveBlobAuth();
  if (!blobAuth) {
    return sendJson(res, 500, {
      error: 'El almacenamiento de imágenes no está disponible en este momento.',
    });
  }

  if (!imageBuffer || imageBuffer.length === 0) {
    return sendJson(res, 400, { error: 'La imagen está vacía.' });
  }

  if (imageBuffer.length > MAX_IMAGE_BYTES) {
    return sendJson(res, 413, {
      error: `La imagen supera el límite máximo permitido (${Math.round(MAX_IMAGE_BYTES / 1024)} KB).`,
    });
  }

  const detected = detectRealImageFormat(imageBuffer);
  if (!detected) {
    return sendJson(res, 400, {
      error: 'El archivo no corresponde a una imagen válida (solo WebP, JPEG o PNG).',
    });
  }

  const filename = sanitizeFilename(rawFilename, detected.ext);
  const blobPath = `stores/${ctx.store.id}/${folder}/${filename}`;
  const uploaded = await put(blobPath, imageBuffer, {
    access: 'public',
    contentType: detected.contentType,
    addRandomSuffix: true,
    ...blobAuth,
  });

  let uploadedHost = '';
  try {
    uploadedHost = new URL(uploaded.url).hostname.toLowerCase();
  } catch {
    uploadedHost = '';
  }

  let deletedOld = false;
  if (
    oldUrl &&
    oldUrl !== uploaded.url &&
    isOwnedVercelBlobUrl(oldUrl, {
      storeId: ctx.store.id,
      userId: ctx.session.userId,
      expectedHost: uploadedHost,
    })
  ) {
    try {
      await del(oldUrl.trim(), blobAuth);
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
}
