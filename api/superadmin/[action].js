import { sendJson } from '../_lib/auth.js';
import superadminIndexHandler from '../_handlers/superadmin/index.js';
import botConfigHandler from '../_handlers/superadmin/bot-config.js';

const ROUTES = {
  index: superadminIndexHandler,
  list: superadminIndexHandler,
  'bot-config': botConfigHandler,
};

function resolveAction(req) {
  if (req.query?.action) {
    return Array.isArray(req.query.action) ? req.query.action[0] : String(req.query.action);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/superadmin\/([^/]+)/);
  return match ? match[1] : 'index';
}

export default async function handler(req, res) {
  const action = resolveAction(req);
  const target = ROUTES[action];
  if (!target) {
    return sendJson(res, 404, { error: 'Ruta de Super-Admin no encontrada.' });
  }
  return target(req, res);
}
