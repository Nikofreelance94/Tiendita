import { getDb } from '../../_lib/db.js';
import {
  hashToken,
  normalizeEmail,
  resolveRoleForEmail,
  setSessionCookie,
  signSessionToken,
} from '../../_lib/auth.js';

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  try {
    const url = new URL(req.url, 'http://localhost');
    const rawToken = url.searchParams.get('token');

    if (!rawToken || rawToken.length < 16) {
      return redirect(res, '/login?error=enlace_invalido');
    }

    const sql = getDb();
    const tokenHash = hashToken(rawToken);

    // Consumo atómico de un solo uso verificando expiración
    const consumed = await sql`
      UPDATE magic_tokens
      SET used = TRUE
      WHERE token_hash = ${tokenHash}
        AND used = FALSE
        AND expires_at > NOW()
      RETURNING email
    `;

    if (!consumed.length) {
      return redirect(res, '/login?error=enlace_expirado');
    }

    const email = normalizeEmail(consumed[0].email);
    const role = resolveRoleForEmail(email);

    const users = await sql`
      INSERT INTO users (email, role)
      VALUES (${email}, ${role})
      ON CONFLICT (email) DO UPDATE
        SET role = CASE WHEN ${role} = 'super_admin' THEN 'super_admin' ELSE users.role END
      RETURNING id, email, role
    `;

    const user = users[0];
    const sessionJwt = await signSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    setSessionCookie(res, sessionJwt);
    return redirect(res, '/admin');
  } catch (err) {
    console.error('[verify] Error:', err);
    return redirect(res, '/login?error=error_verificacion');
  }
}
