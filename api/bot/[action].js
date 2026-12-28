import { sendJson } from '../_lib/auth.js';
import settingsHandler from '../_handlers/bot/settings.js';
import simulateHandler from '../_handlers/bot/simulate.js';

const ROUTES = {
  settings: settingsHandler,
  simulate: simulateHandler,
};

function resolveAction(req) {
  if (req.query?.action) {
    return Array.isArray(req.query.action) ? req.query.action[0] : String(req.query.action);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/bot\/([^/]+)/);
  return match ? match[1] : '';
}

export default async function handler(req, res) {
  const action = resolveAction(req);
  const target = ROUTES[action];
  if (!target) {
    return sendJson(res, 404, { error: 'Ruta del asistente no encontrada.' });
  }
  return target(req, res);
}
