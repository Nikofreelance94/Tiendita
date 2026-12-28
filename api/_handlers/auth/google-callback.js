import crypto from 'node:crypto';
import { loadLocalEnv } from '../../_lib/env.js';
import { getDb } from '../../_lib/db.js';
import {
  OAUTH_STATE_COOKIE_NAME,
  clearOAuthStateCookie,
  normalizeEmail,
  parseCookies,
  resolveOAuthBaseUrl,
  resolveRoleForEmail,
  setSessionCookie,
  signSessionToken,
} from '../../_lib/auth.js';
import { sendWelcomeEmail } from '../../_lib/emailTemplates.js';

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const OAUTH_FETCH_TIMEOUT_MS = 10000;
const WELCOME_EMAIL_TIMEOUT_MS = 3500;

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function timingSafeEqualStrings(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string' || !expected || !actual) {
    return false;
  }
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  // Limpiar siempre la cookie CSRF temporal sin importar el resultado
  clearOAuthStateCookie(res, req);

  try {
    loadLocalEnv();
    const parsedUrl = new URL(req.url, 'http://localhost');
    const oauthError = parsedUrl.searchParams.get('error');
    const code = String(parsedUrl.searchParams.get('code') || '').trim();
    const queryState = String(parsedUrl.searchParams.get('state') || '').trim();

    if (oauthError) {
      return redirect(res, '/login?error=google_cancelled');
    }

    const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) {
      console.error('[google-callback] Credenciales de Google OAuth no configuradas.');
      return redirect(res, '/login?error=google_unavailable');
    }

    const cookies = parseCookies(req);
    const cookieState = String(cookies[OAUTH_STATE_COOKIE_NAME] || '').trim();

    if (!code || !timingSafeEqualStrings(cookieState, queryState)) {
      return redirect(res, '/login?error=google_failed');
    }

    const baseUrl = resolveOAuthBaseUrl(req);
    const redirectUri = `${baseUrl}/api/auth/google-callback`;

    // 1. Intercambio de authorization code por access_token en servidor
    const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
    });

    if (!tokenRes.ok) {
      console.error('[google-callback] Error intercambiando código con Google. HTTP:', tokenRes.status);
      return redirect(res, '/login?error=google_failed');
    }

    const tokenData = await tokenRes.json().catch(() => null);
    const accessToken = String(tokenData?.access_token || '').trim();
    if (!accessToken) {
      console.error('[google-callback] Respuesta de Google sin access_token.');
      return redirect(res, '/login?error=google_failed');
    }

    // 2. Consulta del perfil verificado en OpenID Connect userinfo
    const profileRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
    });

    if (!profileRes.ok) {
      console.error('[google-callback] Error consultando userinfo de Google. HTTP:', profileRes.status);
      return redirect(res, '/login?error=google_failed');
    }

    const profile = await profileRes.json().catch(() => null);
    if (!profile || !profile.email || profile.email_verified !== true) {
      return redirect(res, '/login?error=google_unverified');
    }

    const googleId = String(profile.sub || '').trim();
    const email = normalizeEmail(profile.email);
    if (!googleId || !email) {
      return redirect(res, '/login?error=google_failed');
    }

    const fullName = String(profile.name || profile.given_name || '')
      .trim()
      .slice(0, 100);

    // 3. Registro o vinculación unificada en Neon (cero duplicados + anti pre-account takeover)
    const sql = getDb();
    const existingRows = await sql`
      SELECT id, email, role, google_id, full_name, password_hash, email_verified
      FROM users
      WHERE google_id = ${googleId} OR LOWER(email) = ${email}
      ORDER BY (google_id = ${googleId}) DESC
      LIMIT 1
    `;

    let user;
    let isNewUser = false;

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      const needsGoogleId = !existing.google_id;
      const needsFullName =
        !String(existing.full_name || '').trim() && Boolean(fullName);
      const needsEmailVerified = existing.email_verified !== true;
      // Si existía una cuenta creada solo con contraseña sin verificación previa de correo,
      // invalidamos ese password_hash no verificado al vincular Google (evita pre-account takeover).
      const shouldInvalidateUnverifiedPassword =
        !existing.google_id &&
        existing.email_verified !== true &&
        Boolean(String(existing.password_hash || '').trim());

      if (needsGoogleId || needsFullName || needsEmailVerified || shouldInvalidateUnverifiedPassword) {
        const updated = await sql`
          UPDATE users
          SET
            google_id = COALESCE(google_id, ${googleId}),
            full_name = CASE
              WHEN TRIM(COALESCE(full_name, '')) = '' THEN ${fullName}
              ELSE full_name
            END,
            password_hash = CASE
              WHEN ${shouldInvalidateUnverifiedPassword} THEN NULL
              ELSE password_hash
            END,
            email_verified = TRUE
          WHERE id = ${existing.id}
          RETURNING id, email, role
        `;
        user = updated[0] || existing;
      } else {
        user = existing;
      }
      isNewUser = false;
    } else {
      const role = resolveRoleForEmail(email);
      try {
        const inserted = await sql`
          INSERT INTO users (email, google_id, full_name, role, email_verified)
          VALUES (${email}, ${googleId}, ${fullName}, ${role}, TRUE)
          RETURNING id, email, role
        `;
        user = inserted[0];
        isNewUser = true;
      } catch (insertErr) {
        // Protección ante doble solicitud concurrente
        if (insertErr?.code === '23505') {
          const fallbackRows = await sql`
            SELECT id, email, role
            FROM users
            WHERE google_id = ${googleId} OR LOWER(email) = ${email}
            LIMIT 1
          `;
          if (!fallbackRows.length) throw insertErr;
          user = fallbackRows[0];
          isNewUser = false;
        } else {
          throw insertErr;
        }
      }
    }

    // 4. Correo de bienvenida no bloqueante (solo usuarios nuevos)
    if (isNewUser) {
      let timerId;
      try {
        await Promise.race([
          sendWelcomeEmail({ to: email, fullName }),
          new Promise((_, reject) => {
            timerId = setTimeout(
              () => reject(new Error('Timeout enviando correo de bienvenida')),
              WELCOME_EMAIL_TIMEOUT_MS
            );
          }),
        ]);
      } catch (emailErr) {
        console.error('[google-callback] Falló el envío del correo de bienvenida:', emailErr);
      } finally {
        clearTimeout(timerId);
      }
    }

    // 5. Emisión de sesión estándar compatible con /api/auth/me y /admin
    const sessionJwt = await signSessionToken({
      userId: user.id,
      email: normalizeEmail(user.email),
      role: user.role,
    });
    setSessionCookie(res, sessionJwt, req);

    return redirect(res, '/admin');
  } catch (err) {
    console.error('[google-callback] Error procesando callback de Google:', err);
    return redirect(res, '/login?error=google_failed');
  }
}
