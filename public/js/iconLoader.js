// Tiendita — Cargador ligero de íconos SVG inline con caché en memoria (currentColor)

const ICON_MAP = Object.freeze({
  catalog: '/assets/icons/icon-catalog.svg',
  orders: '/assets/icons/icon-orders.svg',
  brand: '/assets/icons/icon-brand.svg',
  graphics: '/assets/icons/icon-graphics.svg',
  'share-link': '/assets/icons/icon-share-link.svg',
});

const svgTextCache = new Map();
const svgTemplateCache = new Map();

/**
 * Restringe estrictamente la carga a la lista blanca exacta de los 5 íconos oficiales.
 */
function resolveIconUrl(name) {
  const key = String(name || '').trim();
  if (!key) return '';
  if (Object.prototype.hasOwnProperty.call(ICON_MAP, key)) {
    return ICON_MAP[key];
  }
  return '';
}

function sanitizeSvgToTemplate(rawSvgText) {
  const cleaned = String(rawSvgText || '').replace(/fill:\s*["']currentColor["']/gi, 'fill: currentColor');
  const parser = new DOMParser();
  const doc = parser.parseFromString(cleaned, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg || doc.querySelector('parsererror')) {
    return null;
  }

  // Eliminar elementos potencialmente peligrosos y <defs>/<style>/IDs de Illustrator
  svg
    .querySelectorAll('script, foreignObject, iframe, object, embed, style, defs')
    .forEach((el) => el.remove());
  svg.removeAttribute('id');
  svg.removeAttribute('data-name');
  svg.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      const attrVal = String(attr.value || '').trim().toLowerCase();
      if (attrName.startsWith('on') || attrVal.startsWith('javascript:')) {
        el.removeAttribute(attr.name);
      }
    }
    el.removeAttribute('id');
    el.removeAttribute('data-name');
    el.removeAttribute('class');
  });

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
