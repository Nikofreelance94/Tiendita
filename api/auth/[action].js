import { sendJson } from '../_lib/auth.js';
import magicLinkHandler from '../_handlers/auth/magic-link.js';
import verifyHandler from '../_handlers/auth/verify.js';
import passwordHandler from '../_handlers/auth/password.js';
import setPasswordHandler from '../_handlers/auth/set-password.js';
import meHandler from '../_handlers/auth/me.js';
import logoutHandler from '../_handlers/auth/logout.js';
import googleHandler from '../_handlers/auth/google.js';
import googleCallbackHandler from '../_handlers/auth/google-callback.js';
import configHandler from '../_handlers/auth/config.js';

const ROUTES = {
  'magic-link': magicLinkHandler,
  verify: verifyHandler,
  password: passwordHandler,
  'set-password': setPasswordHandler,
  me: meHandler,
  logout: logoutHandler,
  google: googleHandler,
  'google-callback': googleCallbackHandler,
  config: configHandler,
};

function resolveAction(req) {
  if (req.query?.action) {
    return Array.isArray(req.query.action) ? req.query.action[0] : String(req.query.action);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/auth\/([^/]+)/);
  return match ? match[1] : '';
}

export default async function handler(req, res) {
  const action = resolveAction(req);
  const target = ROUTES[action];
  if (!target) {
    return sendJson(res, 404, { error: 'Ruta de autenticación no encontrada.' });
  }
  return target(req, res);
}
