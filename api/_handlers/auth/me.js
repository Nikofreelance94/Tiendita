import { getDb } from '../../_lib/db.js';
import { clearSessionCookie, getSession, sendJson } from '../../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 401, { authenticated: false, user: null });
    }

    const sql = getDb();
    const rows = await sql`
      SELECT id, email, role, password_hash, created_at
      FROM users
      WHERE id = ${session.userId}
      LIMIT 1
    `;

    if (!rows.length) {
      clearSessionCookie(res, req);
      return sendJson(res, 401, { authenticated: false, user: null });
    }

    const row = rows[0];
    return sendJson(res, 200, {
      authenticated: true,
      user: {
        id: row.id,
        email: row.email,
        role: row.role,
        has_password: Boolean(String(row.password_hash || '').trim()),
        created_at: row.created_at,
      },
    });
  } catch (err) {
    console.error('[me] Error:', err);
    return sendJson(res, 500, { error: 'No se pudo verificar la sesión.' });
  }
}
