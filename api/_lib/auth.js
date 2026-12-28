import { loadLocalEnv } from './env.js';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE_NAME = 'tiendita_session';
export const OAUTH_STATE_COOKIE_NAME = 'td_oauth_state';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 días
const OAUTH_STATE_MAX_AGE_SECONDS = 600; // 10 minutos
const DEFAULT_APP_URL = 'https://tiendita.nikofreelance.app';

function appendSetCookie(res, cookieValue) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieValue);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieValue]);
    return;
  }
  res.setHeader('Set-Cookie', [String(existing), cookieValue]);
}

function getJwtSecretBytes() {
  loadLocalEnv();
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret || secret.length < 32) {
    const err = new Error(
      '[auth] ERROR CRÍTICO: JWT_SECRET no está configurada o tiene menos de 32 caracteres. Configúrala en .env.local o en Vercel Environment Variables.'
    );
    console.error(err.message);
    throw err;
  }
  return new TextEncoder().encode(secret);
}

function isLocalhostHost(host) {
  const clean = String(host || '')
    .toLowerCase()
    .split(':')[0]
    .trim();
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
}

function shouldUseSecureCookie(req = null) {
  loadLocalEnv();
  if (req?.headers) {
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    if (host) {
      if (isLocalhostHost(host)) return false;
      const proto = String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (proto === 'https') return true;
      if (proto === 'http') return false;
      // Host no-localhost sin x-forwarded-proto (p.ej. producción detrás de proxy HTTPS)
      return true;
    }
  }
  if (process.env.VERCEL_ENV === 'production' || process.env.VERCEL_ENV === 'preview') {
    return true;
  }
  const appUrl = String(process.env.APP_URL || '').trim();
  if (appUrl.startsWith('http://localhost') || appUrl.startsWith('http://127.0.0.1')) {
    return false;
  }
  return process.env.NODE_ENV === 'production' || appUrl.startsWith('https://');
}

/**
 * Firma un JWT de sesión con HS256 mediante `jose`.
 */
export async function signSessionToken({ userId, email, role }) {
  return new SignJWT({ email, role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretBytes());
}

/**
 * Verifica un JWT de sesión. Devuelve { userId, email, role } o null si es inválido/expirado.
 */
export async function verifySessionToken(token) {
  if (!token) return null;
  let secretBytes;
  try {
    secretBytes = getJwtSecretBytes();
  } catch {
    // getJwtSecretBytes() ya imprimió el error descriptivo en consola del servidor
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, secretBytes, {
      algorithms: ['HS256'],
    });
    if (!payload.sub || !payload.email) return null;
    return {
      userId: String(payload.sub),
      email: normalizeEmail(payload.email),
      role: String(payload.role || 'owner'),
    };
  } catch {
    return null;
  }
}

/**
 * Parsea la cabecera Cookie de una petición HTTP.
 */
export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  if (!header) return cookies;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

/**
 * Obtiene la sesión actual desde la cookie HttpOnly.
 */
export async function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  return verifySessionToken(token);
}

/**
 * Establece la cookie HttpOnly de sesión en la respuesta (sin Domain fijo para no bloquear subdominios).
 */
export function setSessionCookie(res, token, req = null) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  appendSetCookie(res, parts.join('; '));
}

/**
 * Borra la cookie de sesión.
 */
export function clearSessionCookie(res, req = null) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  appendSetCookie(res, parts.join('; '));
}

/**
 * Guarda el state CSRF de OAuth 2.0 en una cookie HttpOnly temporal (10 min).
 */
export function setOAuthStateCookie(res, state, req = null) {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${encodeURIComponent(state)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${OAUTH_STATE_MAX_AGE_SECONDS}`,
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  appendSetCookie(res, parts.join('; '));
}

/**
 * Limpia la cookie temporal del state CSRF de OAuth 2.0.
 */
export function clearOAuthStateCookie(res, req = null) {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  appendSetCookie(res, parts.join('; '));
}

/**
 * Resuelve la URL base para callbacks OAuth.
 * En producción usa SIEMPRE APP_URL fijo (con fallback al dominio oficial).
 * Solo permite http://localhost:3000 cuando VERCEL_ENV !== 'production'.
 */
export function resolveOAuthBaseUrl(req = null) {
  loadLocalEnv();
  const isProd = process.env.VERCEL_ENV === 'production';

  if (!isProd) {
    const rawHost = String(
      req?.headers?.['x-forwarded-host'] || req?.headers?.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();

    if (rawHost === 'localhost:3000' || rawHost === '127.0.0.1:3000') {
      return `http://${rawHost}`;
    }
  }

  const configured = String(process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }

  return DEFAULT_APP_URL;
}

function getAllowedCsrfOrigins(req) {
  loadLocalEnv();
  const allowed = new Set();

  const addOrigin = (urlStr) => {
    try {
      const u = new URL(urlStr);
      allowed.add(u.origin.toLowerCase());
    } catch {
      // Ignorar URL inválida
    }
  };

  addOrigin(DEFAULT_APP_URL);
  const appUrl = String(process.env.APP_URL || '').trim();
  if (appUrl) addOrigin(appUrl);

  // Permitir despliegues de Preview en Vercel (sin debilitar producción)
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) {
    addOrigin(`https://${String(process.env.VERCEL_URL).trim()}`);
  }

  // Permitir localhost solo fuera de producción
  if (process.env.VERCEL_ENV !== 'production') {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
    const reqHost = String(
      req?.headers?.['x-forwarded-host'] || req?.headers?.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (reqHost && isLocalhostHost(reqHost)) {
      allowed.add(`http://${reqHost}`);
      allowed.add(`https://${reqHost}`);
    }
  }

  return allowed;
}

/**
 * Protección CSRF basada en validación de Origin / Referer para endpoints
 * mutantes (POST, PUT, PATCH, DELETE) autenticados por cookie.
 * Devuelve true si la petición es válida; si falla, responde 403 y devuelve false.
 */
export function verifyCsrfOrigin(req, res) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const fetchSite = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') {
    sendJson(res, 403, { error: 'Solicitud rechazada por validación de origen.' });
    return false;
  }

  const allowedOrigins = getAllowedCsrfOrigins(req);
  const rawOrigin = String(req?.headers?.origin || '').trim();
  const rawReferer = String(req?.headers?.referer || '').trim();

  let candidateOrigin = '';
  if (rawOrigin) {
    try {
      candidateOrigin = new URL(rawOrigin).origin.toLowerCase();
    } catch {
      candidateOrigin = '';
    }
  } else if (rawReferer) {
    try {
      candidateOrigin = new URL(rawReferer).origin.toLowerCase();
    } catch {
      candidateOrigin = '';
    }
  }

  if (!candidateOrigin || !allowedOrigins.has(candidateOrigin)) {
    sendJson(res, 403, { error: 'Solicitud rechazada por validación de origen.' });
    return false;
  }

  return true;
}

/**
 * Hash seguro de contraseña con crypto.scryptSync nativo de Node (sin dependencias externas).
 * Formato guardado: "<32-char-hex-salt>:<128-char-hex-64byte-key>".
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifica una contraseña contra el hash almacenado usando comparación en tiempo constante.
 */
export function verifyPassword(password, storedHash) {
  try {
    const clean = String(storedHash || '').trim();
    if (!clean || !clean.includes(':')) return false;
    const parts = clean.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    if (!salt || !keyHex || keyHex.length !== 128 || !/^[0-9a-f]+$/i.test(keyHex)) {
      return false;
    }
    const derived = crypto.scryptSync(String(password), salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch (err) {
    console.error('[auth] Error verificando password_hash:', err);
    return false;
  }
}

/**
 * Genera un token criptográficamente aleatorio para enlaces mágicos.
 */
export function generateMagicToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Calcula SHA-256 en hexadecimal para almacenar el hash del token en BD.
 */
export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/**
 * Normaliza un correo electrónico y valida su formato básico.
 */
export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Determina el rol inicial del usuario según SUPERADMIN_EMAIL.
 */
export function resolveRoleForEmail(email) {
  const superEmail = normalizeEmail(process.env.SUPERADMIN_EMAIL);
  if (superEmail && normalizeEmail(email) === superEmail) {
    return 'super_admin';
  }
  return 'owner';
}

/**
 * Lee y parsea el cuerpo JSON de una petición Serverless de Vercel.
 */
export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

/**
 * Envía respuesta JSON con encabezados seguros de no-cache para endpoints de API.
 */
export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}
