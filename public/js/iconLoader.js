// Tiendita — Cargador ligero de íconos SVG inline con caché en memoria (currentColor)

const ICON_MAP = {
  catalog: '/assets/icons/icon-catalog.svg',
  orders: '/assets/icons/icon-orders.svg',
  brand: '/assets/icons/icon-brand.svg',
  graphics: '/assets/icons/icon-graphics.svg',
  'share-link': '/assets/icons/icon-share-link.svg',
};

const svgTextCache = new Map();
const svgTemplateCache = new Map();

function resolveIconUrl(nameOrPath) {
  const key = String(nameOrPath || '').trim();
  if (!key) return '';
  if (ICON_MAP[key]) return ICON_MAP[key];
  const shortKey = key.replace(/^\/?assets\/icons\//, '').replace(/^icon-/, '').replace(/\.svg$/i, '');
  if (ICON_MAP[shortKey]) return ICON_MAP[shortKey];
  if (key.startsWith('/')) return key;
  return `/assets/icons/${key.endsWith('.svg') ? key : `${key}.svg`}`;
}

function sanitizeSvgToTemplate(rawSvgText) {
  const cleaned = String(rawSvgText || '').replace(/fill:\s*["']currentColor["']/gi, 'fill: currentColor');
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg || doc.querySelector('parsererror')) {
    return null;
  }

  // Eliminar <defs>/<style> e IDs de Illustrator para evitar colisiones entre íconos inline
  svg.querySelectorAll('style, defs').forEach((el) => el.remove());
  svg.removeAttribute('id');
  svg.removeAttribute('data-name');
  svg.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  svg.querySelectorAll('[data-name]').forEach((el) => el.removeAttribute('data-name'));
  svg.querySelectorAll('[class]').forEach((el) => el.removeAttribute('class'));

  // Garantizar herencia dinámica de color CSS (currentColor) en rellenos y trazos
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const shapes = svg.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line');
  shapes.forEach((shape) => {
    const fillAttr = shape.getAttribute('fill');
    const strokeAttr = shape.getAttribute('stroke');
    if (fillAttr !== 'none') {
      shape.setAttribute('fill', 'currentColor');
    }
    if (strokeAttr && strokeAttr !== 'none') {
      shape.setAttribute('stroke', 'currentColor');
    }
  });

  return svg;
}

async function fetchSvgTemplate(url) {
  if (svgTemplateCache.has(url)) {
    return svgTemplateCache.get(url);
  }

  let promise = svgTextCache.get(url);
  if (!promise) {
    promise = fetch(url, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        const tpl = sanitizeSvgToTemplate(text);
        if (tpl) svgTemplateCache.set(url, tpl);
        return tpl;
      })
      .catch(() => {
        svgTextCache.delete(url);
        return null;
      });
    svgTextCache.set(url, promise);
  }

  return promise;
}

/**
 * Devuelve un nodo <svg> clonado del ícono solicitado, listo para insertar inline.
 */
export async function loadIcon(name, { size = 22, className = '' } = {}) {
  const url = resolveIconUrl(name);
  if (!url) return null;

  const tpl = await fetchSvgTemplate(url);
  if (!tpl) return null;

  const node = tpl.cloneNode(true);
  const px = Number(size) > 0 ? Number(size) : 22;
  node.setAttribute('width', String(px));
  node.setAttribute('height', String(px));
  if (className) {
    node.setAttribute('class', className);
  }
  return node;
}

/**
 * Monta un ícono SVG inline dentro de un elemento contenedor.
 */
export async function mountIcon(container, name, options = {}) {
  if (!container) return null;
  const svg = await loadIcon(name, options);
  if (!svg) return null;
  container.innerHTML = '';
  container.appendChild(svg);
  return svg;
}

/**
 * Hidrata todos los elementos `[data-td-icon]` dentro de `root` (por defecto `document`).
 */
export async function hydrateIcons(root = document) {
  if (!root) return;
  const targets = Array.from(root.querySelectorAll('[data-td-icon]'));
  await Promise.all(
    targets.map((el) => {
      const iconName = el.getAttribute('data-td-icon');
      const sizeAttr = Number(el.getAttribute('data-td-icon-size')) || 22;
      return mountIcon(el, iconName, { size: sizeAttr });
    })
  );
}
