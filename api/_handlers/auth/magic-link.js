import { Resend } from 'resend';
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

function getAppUrl(req) {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);

    if (!isValidEmail(email)) {
      return sendJson(res, 400, {
        error: 'Ingresa un correo electrónico válido.',
      });
    }

    const sql = getDb();
    const rawToken = generateMagicToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos
    const initialRole = resolveRoleForEmail(email);

    // Pre-registra o actualiza rol super_admin si corresponde al correo maestro
    await sql`
      INSERT INTO users (email, role)
      VALUES (${email}, ${initialRole})
      ON CONFLICT (email) DO UPDATE
        SET role = CASE WHEN ${initialRole} = 'super_admin' THEN 'super_admin' ELSE users.role END
    `;

    // Limpia tokens previos vencidos o ya usados y guarda el nuevo token hasheado
    await sql`
      DELETE FROM magic_tokens
      WHERE email = ${email} AND (expires_at < NOW() OR used = TRUE)
    `;

    await sql`
      INSERT INTO magic_tokens (email, token_hash, expires_at)
      VALUES (${email}, ${tokenHash}, ${expiresAt.toISOString()})
    `;

    const verifyUrl = `${getAppUrl(req)}/api/auth/verify?token=${encodeURIComponent(rawToken)}`;

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey || apiKey === 're_...') {
      return sendJson(res, 500, {
        error:
          'RESEND_API_KEY no está configurada. Usa el acceso con correo y contraseña o configura tu clave de Resend.',
      });
    }

    const resend = new Resend(apiKey);
    const fromAddress = process.env.RESEND_FROM || 'Tiendita <onboarding@resend.dev>';

    const { error: resendError } = await resend.emails.send({
      from: fromAddress,
      to: email,
      subject: 'Tu enlace mágico para entrar a Tiendita',
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; color: #1c1917; background: #faf8f5; border-radius: 16px;">
          <h1 style="font-size: 22px; margin: 0 0 12px; color: #1f4d36;">Tu enlace mágico de Tiendita</h1>
          <p style="font-size: 15px; line-height: 1.6; margin: 0 0 24px; color: #44403c;">
            Haz clic en el siguiente botón para ingresar de forma segura a tu panel de administración. Este enlace expira en <strong>15 minutos</strong> y solo puede usarse una vez.
          </p>
          <a href="${verifyUrl}" style="display: inline-block; background: #1f4d36; color: #ffffff; text-decoration: none; font-weight: 600; padding: 14px 26px; border-radius: 12px; font-size: 15px;">
            Entrar a mi Tiendita
          </a>
          <p style="font-size: 12px; line-height: 1.5; margin: 24px 0 0; color: #78716c; word-break: break-all;">
            Si el botón no funciona, copia y pega este enlace en tu navegador:<br />
            <a href="${verifyUrl}" style="color: #1f4d36;">${verifyUrl}</a>
          </p>
          <hr style="border: none; border-top: 1px solid #e7e5e4; margin: 24px 0 16px;" />
          <p style="font-size: 12px; color: #a8a29e; margin: 0;">
            Creado con Tiendita · Desarrollado por Nikofreelance
          </p>
        </div>
      `,
    });

    if (resendError) {
      console.error('[magic-link] Resend error:', resendError);
      return sendJson(res, 502, {
        error: 'No pudimos enviar el correo en este momento. Intenta de nuevo o usa correo y contraseña.',
      });
    }

    return sendJson(res, 200, {
      ok: true,
      message: 'Te enviamos un enlace mágico a tu correo. Revisa tu bandeja de entrada o spam.',
    });
  } catch (err) {
    console.error('[magic-link] Error:', err);
    return sendJson(res, 500, {
      error: 'Ocurrió un error al generar el enlace mágico.',
    });
  }
}
