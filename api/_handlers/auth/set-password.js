import { getDb } from '../../_lib/db.js';
import {
  getSession,
  hashPassword,
  readJsonBody,
  sendJson,
  verifyCsrfOrigin,
  verifyPassword,
} from '../../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  if (!verifyCsrfOrigin(req, res)) {
    return;
  }

  try {
    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 401, {
        error: 'Debes iniciar sesión para configurar tu contraseña.',
      });
    }

    const body = await readJsonBody(req);
    const currentPassword = String(body.current_password || body.currentPassword || '');
    const newPassword = String(body.new_password || body.newPassword || body.password || '');
    const confirmPassword =
      body.confirm_password !== undefined || body.confirmPassword !== undefined
        ? String(body.confirm_password ?? body.confirmPassword ?? '')
        : null;

    if (newPassword.length < 8) {
      return sendJson(res, 400, {
        error: 'La nueva contraseña debe tener al menos 8 caracteres.',
      });
    }

    if (newPassword.length > 128) {
      return sendJson(res, 400, {
        error: 'La contraseña es demasiado larga (máximo 128 caracteres).',
      });
    }

    if (confirmPassword !== null && confirmPassword !== newPassword) {
      return sendJson(res, 400, {
        error: 'Las contraseñas no coinciden.',
      });
    }

    const sql = getDb();
    const rows = await sql`
      SELECT id, email, password_hash
      FROM users
      WHERE id = ${session.userId}
      LIMIT 1
    `;

    if (!rows.length) {
      return sendJson(res, 401, { error: 'Cuenta no encontrada.' });
    }

    const user = rows[0];
    const existingHash = String(user.password_hash || '').trim();

    // Si ya tenía contraseña configurada, exigir la contraseña actual antes de cambiarla
    if (existingHash) {
      if (!currentPassword) {
        return sendJson(res, 400, {
          error: 'Ingresa tu contraseña actual para poder cambiarla.',
        });
      }
      if (!verifyPassword(currentPassword, existingHash)) {
        return sendJson(res, 401, {
          error: 'Tu contraseña actual no es correcta.',
        });
      }
    }

    const nextHash = hashPassword(newPassword);
    await sql`
      UPDATE users
      SET password_hash = ${nextHash}
      WHERE id = ${user.id}
    `;

    return sendJson(res, 200, {
      ok: true,
      has_password: true,
      message: existingHash
        ? 'Contraseña actualizada correctamente.'
        : 'Contraseña establecida correctamente. Ya puedes iniciar sesión con correo y contraseña.',
    });
  } catch (err) {
    console.error('[set-password] Error:', err);
    return sendJson(res, 500, {
      error: 'No se pudo guardar la contraseña. Intenta de nuevo.',
    });
  }
}
