import { sendJson } from '../_lib/auth.js';
import listOrdersHandler from '../_handlers/orders/index.js';
import confirmOrderHandler from '../_handlers/orders/confirm.js';
import cancelOrderHandler from '../_handlers/orders/cancel.js';
import testWebhookHandler from '../_handlers/orders/test-webhook.js';

const ROUTES = {
  list: listOrdersHandler,
  index: listOrdersHandler,
  confirm: confirmOrderHandler,
  cancel: cancelOrderHandler,
  'test-webhook': testWebhookHandler,
};

function resolveAction(req) {
  if (req.query?.action) {
    return Array.isArray(req.query.action) ? req.query.action[0] : String(req.query.action);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/orders\/([^/]+)/);
  return match ? match[1] : 'list';
}

export default async function handler(req, res) {
  const action = resolveAction(req);
  const target = ROUTES[action];
  if (!target) {
    return sendJson(res, 404, { error: 'Acción de pedidos no encontrada.' });
  }
  return target(req, res);
}
