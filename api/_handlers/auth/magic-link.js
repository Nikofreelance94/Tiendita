import { Resend } from 'resend';
import { loadLocalEnv } from '../../_lib/env.js';
import { getDb } from '../../_lib/db.js';
import {
  generateMagicToken,
  hashToken,
  isValidEmail,
  normalizeEmail,
  readJsonBody,
  resolveRoleForEmail,
  sendJson,
} from '../../_lib/auth.js';
import { checkWindowRateLimit, getClientIp } from '../../_lib/rateLimit.js';
import { verifyTurnstileToken } from '../../_lib/turnstile.js';

const DEFAULT_APP_URL = 'https://tiendita.nikofreelance.app';
const DEFAULT_FROM_EMAIL = 'Tiendita <hola@nikofreelance.app>';
const MAGIC_LINK_MAX_ATTEMPTS = 3;
const MAGIC_LINK_WINDOW_SECONDS = 15 * 60; // 15 minutos

function escapeHtmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAppUrl() {
  const configured = String(process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return DEFAULT_APP_URL;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    loadLocalEnv();
    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);

    if (!isValidEmail(email)) {
      return sendJson(res, 400, {
        error: 'Ingresa un correo electrónico válido.',
      });
    }

    // 1. Rate limiting persistente en Neon (máx. 3 cada 15 min por IP y por correo, antes de tocar Resend)
    const clientIp = getClientIp(req);
    const [ipRate, emailRate] = await Promise.all([
      checkWindowRateLimit({
        key: `ml:ip:${clientIp}`,
        maxAttempts: MAGIC_LINK_MAX_ATTEMPTS,
        windowSeconds: MAGIC_LINK_WINDOW_SECONDS,
      }),
      checkWindowRateLimit({
        key: `ml:email:${email}`,
        maxAttempts: MAGIC_LINK_MAX_ATTEMPTS,
        windowSeconds: MAGIC_LINK_WINDOW_SECONDS,
      }),
    ]);

    if (!ipRate.allowed || !emailRate.allowed) {
      const retryAfter = Math.max(ipRate.retryAfterSeconds, emailRate.retryAfterSeconds);
      res.setHeader('Retry-After', String(retryAfter));
      return sendJson(res, 429, {
        error:
          'Solicitaste varios enlaces en pocos minutos. Espera unos minutos antes de pedir otro o ingresa con Google.',
      });
    }

    // 2. Verificación obligatoria de Cloudflare Turnstile en servidor
    const turnstileCheck = await verifyTurnstileToken(body.turnstile_token, clientIp);
    if (!turnstileCheck.ok) {
      return sendJson(res, turnstileCheck.status, { error: turnstileCheck.error });
    }

    const apiKey = String(process.env.RESEND_API_KEY || '').trim();
    if (!apiKey || apiKey === 're_...') {
      console.error('[magic-link] RESEND_API_KEY no está configurada.');
      return sendJson(res, 500, {
        error:
          'El servicio de correo no está disponible en este momento. Puedes ingresar con Google o contraseña.',
      });
    }

    const sql = getDb();
    const rawToken = generateMagicToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos
    const initialRole = resolveRoleForEmail(email);

    // Pre-registra o actualiza rol super_admin buscando siempre por LOWER(email)
    const existingUsers = await sql`
      SELECT id, email, role
      FROM users
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    if (existingUsers.length > 0) {
      const existing = existingUsers[0];
      if (initialRole === 'super_admin' && existing.role !== 'super_admin') {
        await sql`
          UPDATE users
          SET role = 'super_admin', email = ${email}
          WHERE id = ${existing.id}
        `;
      } else if (existing.email !== email) {
        await sql`
          UPDATE users
          SET email = ${email}
          WHERE id = ${existing.id}
        `;
      }
    } else {
      await sql`
        INSERT INTO users (email, role)
        VALUES (${email}, ${initialRole})
      `;
    }

    // Limpia tokens previos vencidos o ya usados y guarda el nuevo token hasheado
    await sql`
      DELETE FROM magic_tokens
      WHERE LOWER(email) = ${email} AND (expires_at < NOW() OR used = TRUE)
    `;

    await sql`
      INSERT INTO magic_tokens (email, token_hash, expires_at)
      VALUES (${email}, ${tokenHash}, ${expiresAt.toISOString()})
    `;

    const verifyUrl = `${getAppUrl()}/api/auth/verify?token=${encodeURIComponent(rawToken)}`;
    const safeVerifyUrl = escapeHtmlAttr(verifyUrl);
    const fromAddress =
      String(process.env.RESEND_FROM_EMAIL || '').trim() || DEFAULT_FROM_EMAIL;

    const resend = new Resend(apiKey);
    const { error: resendError } = await resend.emails.send({
      from: fromAddress,
      to: email,
      subject: 'Tu enlace mágico para entrar a Tiendita',
      html: `
        <div style="margin:0;padding:32px 16px;background-color:#F7F5F0;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#181D1B;">
          <div style="max-width:520px;margin:0 auto;padding:36px 28px;background-color:#FFFFFF;border:1px solid rgba(24,29,27,0.12);border-radius:20px;">
            <img src="https://tiendita.nikofreelance.app/assets/brand/logo-email-green.png" alt="Tiendita" width="160" style="display:block;margin:0 auto 20px;">
            <h1 style="font-family:'Bitter',Georgia,serif;font-size:22px;font-weight:900;line-height:1.25;margin:0 0 12px;color:#143A2F;text-align:center;">
              Tu enlace mágico está listo
            </h1>
            <p style="font-size:15px;line-height:1.6;margin:0 0 24px;color:#181D1B;text-align:center;">
              Qué alegría tenerte por aquí. Toca el botón de abajo para entrar de forma segura a tu panel de administración. Este enlace es personal, de un solo uso y expira en <strong>15 minutos</strong>.
            </p>
            <div style="text-align:center;margin:0 0 24px;">
              <a href="${safeVerifyUrl}" style="display:inline-block;background-color:#143A2F;color:#F7F5F0;text-decoration:none;font-weight:600;padding:14px 28px;border-radius:12px;font-size:15px;">
                Entrar a mi Tiendita
              </a>
            </div>
            <p style="font-size:12px;line-height:1.55;margin:0 0 20px;color:#4D695F;word-break:break-all;text-align:center;">
              Si el botón no abre, copia y pega este enlace en tu navegador:<br />
              <a href="${safeVerifyUrl}" style="color:#143A2F;">${safeVerifyUrl}</a>
            </p>
            <hr style="border:none;border-top:1px solid rgba(24,29,27,0.12);margin:24px 0 16px;" />
            <p style="font-size:13px;font-weight:600;color:#143A2F;margin:0 0 6px;text-align:center;">
              Tiendita · te acompaña
            </p>
            <p style="font-size:11px;color:#66706C;margin:0;text-align:center;">
              Creado con <a href="https://tiendita.nikofreelance.app/" style="color:#143A2F;text-decoration:underline;">Tiendita</a> · Desarrollado por <a href="https://www.nikofreelance.app/" style="color:#143A2F;text-decoration:underline;">Nikofreelance</a>
            </p>
          </div>
        </div>
      `,
    });

    if (resendError) {
      console.error('[magic-link] Resend error:', resendError);
      const detail = String(resendError.message || '').trim();
      const friendly =
        detail && /domain|verify|from|api key/i.test(detail)
          ? `No se pudo enviar el correo (verifica el remitente o clave de Resend): ${detail}`
          : 'No pudimos enviar el correo con el enlace mágico en este momento. Intenta de nuevo en unos segundos o usa correo y contraseña.';
      return sendJson(res, 502, { error: friendly });
    }

    return sendJson(res, 200, {
      ok: true,
      message:
        'Te enviamos un enlace mágico a tu correo. Revisa tu bandeja de entrada o carpeta de spam.',
    });
  } catch (err) {
    console.error('[magic-link] Error:', err);
    return sendJson(res, 500, {
      error: 'Ocurrió un error al generar el enlace mágico.',
    });
  }
}
