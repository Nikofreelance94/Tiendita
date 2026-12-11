import './env.js';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE_NAME = 'tiendita_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 días

function getJwtSecretBytes() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'JWT_SECRET debe estar configurada con al menos 32 caracteres.'
    );
  }
  return new TextEncoder().encode(secret);
}

function isProduction() {
  if ((process.env.APP_URL || '').startsWith('http://localhost')) {
    return false;
  }
  return (
    process.env.VERCEL_ENV === 'production' ||
    process.env.VERCEL_ENV === 'preview' ||
    process.env.NODE_ENV === 'production' ||
    (process.env.APP_URL || '').startsWith('https://')
  );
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
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      algorithms: ['HS256'],
    });
    if (!payload.sub || !payload.email) return null;
    return {
      userId: String(payload.sub),
      email: String(payload.email),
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
 * Establece la cookie HttpOnly de sesión en la respuesta.
 */
export function setSessionCookie(res, token) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (isProduction()) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Borra la cookie de sesión.
 */
export function clearSessionCookie(res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isProduction()) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

/**
 * Hash seguro de contraseña con crypto.scryptSync nativo de Node (sin dependencias externas).
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifica una contraseña contra el hash almacenado usando comparación en tiempo constante.
 */
export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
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
