import { sendJson } from '../_lib/auth.js';
import brandAssistantHandler from '../_handlers/ai/brand-assistant.js';
import copywriterHandler from '../_handlers/ai/copywriter.js';

const ROUTES = {
  'brand-assistant': brandAssistantHandler,
  copywriter: copywriterHandler,
};

function resolveAction(req) {
  if (req.query?.action) {
    return Array.isArray(req.query.action) ? req.query.action[0] : String(req.query.action);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/ai\/([^/]+)/);
  return match ? match[1] : '';
}

export default async function handler(req, res) {
  const action = resolveAction(req);
  const target = ROUTES[action];
  if (!target) {
    return sendJson(res, 404, { error: 'Ruta de IA no encontrada.' });
  }
  return target(req, res);
}
