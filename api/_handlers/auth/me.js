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
      SELECT id, email, role, created_at
      FROM users
      WHERE id = ${session.userId}
      LIMIT 1
    `;

    if (!rows.length) {
      clearSessionCookie(res);
      return sendJson(res, 401, { authenticated: false, user: null });
    }

    return sendJson(res, 200, {
      authenticated: true,
      user: rows[0],
    });
  } catch (err) {
    console.error('[me] Error:', err);
    return sendJson(res, 500, { error: 'No se pudo verificar la sesión.' });
  }
}
