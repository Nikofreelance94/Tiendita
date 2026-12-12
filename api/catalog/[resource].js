import { sendJson } from '../_lib/auth.js';
import sectionsHandler from '../_handlers/catalog/sections.js';
import productsHandler from '../_handlers/catalog/products.js';
import combosHandler from '../_handlers/catalog/combos.js';

const ROUTES = {
  sections: sectionsHandler,
  products: productsHandler,
  combos: combosHandler,
};

function resolveResource(req) {
  if (req.query?.resource) {
    return Array.isArray(req.query.resource) ? req.query.resource[0] : String(req.query.resource);
  }
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const match = pathname.match(/^\/api\/catalog\/([^/]+)/);
  return match ? match[1] : '';
}

export default async function handler(req, res) {
  const resource = resolveResource(req);
  const target = ROUTES[resource];
  if (!target) {
    return sendJson(res, 404, { error: 'Recurso de catálogo no encontrado.' });
  }
  return target(req, res);
}
