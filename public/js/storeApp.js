// Tiendita — Tienda Pública Dinámica (/{slug}) y Checkout Seguro hacia WhatsApp

import { mountInlineLottie } from './lottiePlayer.js';

const ARCHETYPES = {
  artesanal:
    'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap',
  minimal:
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Space+Grotesk:wght@600;700&display=swap',
  vibrante:
    'https://fonts.googleapis.com/css2?family=DM+Sans:wght@500;700;800&family=Syne:wght@700;800&display=swap',
  pastel:
    'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Quicksand:wght@500;600;700&display=swap',
};

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(amount) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(amount) || 0)))}`;
}

function hexToRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  if (clean.length !== 6) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function getContrastTextColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.42 ? '#1C1917' : '#FFFFFF';
}

function applyBrandTheme(brandTheme = {}) {
  const archetype = ARCHETYPES[brandTheme.archetype] ? brandTheme.archetype : 'artesanal';
  document.documentElement.setAttribute('data-archetype', archetype);

  if (archetype !== 'artesanal') {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = ARCHETYPES[archetype];
    document.head.appendChild(link);
  }

  const primary = brandTheme.primary || brandTheme.colors?.primary || '#4A2C5A';
  const secondary = brandTheme.secondary || brandTheme.colors?.secondary || '#F8F3EC';
  const accent = brandTheme.accent || brandTheme.colors?.accent || '#D96B43';

  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--brand-primary', primary);
  rootStyle.setProperty('--brand-secondary', secondary);
  rootStyle.setProperty('--brand-accent', accent);
  rootStyle.setProperty('--brand-on-primary', getContrastTextColor(primary));
  rootStyle.setProperty('--brand-on-secondary', getContrastTextColor(secondary));
  rootStyle.setProperty('--brand-on-accent', getContrastTextColor(accent));
}

function buildWaLink(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  const full = digits.startsWith('57') && digits.length === 12 ? digits : `57${digits}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

// ========================================================
// REFERENCIAS DOM
// ========================================================
const bannerEl = document.getElementById('store-banner');
const heroEl = document.getElementById('store-hero');
const logoImgEl = document.getElementById('store-logo-img');
const monogramEl = document.getElementById('store-monogram');
const storeNameEl = document.getElementById('store-name');
const storePaymentsEl = document.getElementById('store-payments');

const sectionTabsBar = document.getElementById('section-tabs-bar');
const sectionTabsScroll = document.getElementById('section-tabs-scroll');

const viewLoading = document.getElementById('view-loading');
const storeLoadingAnimEl = document.getElementById('store-loading-anim');
const viewNotFound = document.getElementById('view-not-found');
const notFoundMsg = document.getElementById('not-found-msg');
const viewSoldOutAll = document.getElementById('view-sold-out-all');
const soldOutAllMsg = document.getElementById('sold-out-all-msg');
const btnSoldOutWhatsapp = document.getElementById('btn-sold-out-whatsapp');
const catalogRoot = document.getElementById('catalog-root');

const cartBar = document.getElementById('cart-bar');
const btnOpenCheckout = document.getElementById('btn-open-checkout');
const cartCountBadge = document.getElementById('cart-count-badge');
const cartSubtotalLabel = document.getElementById('cart-subtotal-label');
const storeFooter = document.getElementById('store-footer');

// Combo Bottom Sheet
const comboSheet = document.getElementById('combo-sheet');
const comboSheetTitle = document.getElementById('combo-sheet-title');
const comboSheetFixed = document.getElementById('combo-sheet-fixed');
const comboProgressText = document.getElementById('combo-progress-text');
const comboLivePrice = document.getElementById('combo-live-price');
const comboDiscountLine = document.getElementById('combo-discount-line');
const comboProgressFill = document.getElementById('combo-progress-fill');
const comboFlavorsContainer = document.getElementById('combo-flavors-container');
const btnCloseComboSheet = document.getElementById('btn-close-combo-sheet');
const btnConfirmCombo = document.getElementById('btn-confirm-combo');

// Lightbox de foto ampliada
const mediaLightbox = document.getElementById('media-lightbox');
const btnCloseLightbox = document.getElementById('btn-close-lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxTitle = document.getElementById('lightbox-title');
const lightboxPrice = document.getElementById('lightbox-price');
const lightboxDesc = document.getElementById('lightbox-desc');

// Sincronizar --vvh con visualViewport (teclado virtual en Android Chrome)
function syncStoreVisualViewport() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  if (h > 0) {
    document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
  }
}
syncStoreVisualViewport();
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncStoreVisualViewport);
  window.visualViewport.addEventListener('scroll', syncStoreVisualViewport);
}
window.addEventListener('resize', syncStoreVisualViewport);

const ZOOM_ICON_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';

function openMediaLightbox({ imageUrl, name, description, priceLabel }) {
  if (!mediaLightbox || !imageUrl) return;
  lightboxImg.src = imageUrl;
  lightboxImg.alt = name || 'Imagen de producto';
  lightboxTitle.textContent = name || '';
  lightboxPrice.textContent = priceLabel || '';
  const cleanDesc = String(description || '').trim();
  if (cleanDesc) {
    lightboxDesc.textContent = cleanDesc;
    lightboxDesc.classList.remove('hidden');
  } else {
    lightboxDesc.textContent = '';
    lightboxDesc.classList.add('hidden');
  }
  mediaLightbox.classList.remove('hidden');
}

function closeMediaLightbox() {
  if (!mediaLightbox) return;
  mediaLightbox.classList.add('hidden');
  if (lightboxImg) lightboxImg.removeAttribute('src');
}

if (btnCloseLightbox) {
  btnCloseLightbox.addEventListener('click', closeMediaLightbox);
}
if (mediaLightbox) {
  mediaLightbox.addEventListener('click', (e) => {
    if (e.target === mediaLightbox) closeMediaLightbox();
  });
}

// Checkout Bottom Sheet
const checkoutSheet = document.getElementById('checkout-sheet');
const btnCloseCheckout = document.getElementById('btn-close-checkout');
const checkoutForm = document.getElementById('checkout-form');
const checkoutError = document.getElementById('checkout-error');
const checkoutSuccessAnimEl = document.getElementById('checkout-success-anim');
const checkoutSuccess = document.getElementById('checkout-success');
const checkoutItemsList = document.getElementById('checkout-items-list');
const checkoutNameInput = document.getElementById('checkout-name');
const checkoutPaymentsEl = document.getElementById('checkout-payments');
const checkoutWebsiteHp = document.getElementById('checkout-website');
const checkoutTotalLabel = document.getElementById('checkout-total-label');
const btnSubmitOrder = document.getElementById('btn-submit-order');
const btnFallbackWhatsapp = document.getElementById('btn-fallback-whatsapp');
const turnstileContainer = document.getElementById('turnstile-container');

const toastEl = document.getElementById('store-toast');

// ========================================================
// ESTADO DE LA TIENDA Y CARRITO
// ========================================================
let storeData = null;
let sections = [];
let products = [];
let combos = [];
let productsById = new Map();
let combosById = new Map();
let turnstileSiteKey = '';
let turnstileWidgetId = null;
let turnstileToken = '';
let turnstilePromiseResolver = null;
let turnstileResetTimer = null;
let turnstileInitPromise = null;

// Carrito: array de líneas
// Producto: { key, item_type: 'product', product_id, quantity }
// Combo: { key, item_type: 'combo', combo_id, quantity, selected_components: [{ product_id, name, quantity, surcharge_cop }] }
let cart = [];
let selectedPaymentMethod = '';
let activeCombo = null;
let comboDraftPicks = new Map(); // product_id -> qty
let cooldownUntil = 0;
let cooldownInterval = null;
let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

// ========================================================
// CÁLCULO DE STOCK EN TIEMPO REAL CONSIDERANDO EL CARRITO
// ========================================================
function getProductReservedInCart(productId) {
  let used = 0;
  for (const line of cart) {
    if (line.item_type === 'product' && line.product_id === productId) {
      used += line.quantity;
    } else if (line.item_type === 'combo') {
      for (const comp of line.selected_components) {
        if (comp.product_id === productId) {
          used += comp.quantity * line.quantity;
        }
      }
    }
  }
  return used;
}

function getComboReservedPackages(comboId) {
  return cart
    .filter((l) => l.item_type === 'combo' && l.combo_id === comboId)
    .reduce((acc, l) => acc + l.quantity, 0);
}

function getProductRemainingStock(productId) {
  const prod = productsById.get(productId);
  if (!prod) return 0;
  return Math.max(0, prod.stock_qty - getProductReservedInCart(productId));
}

function getComboBaseMaxStock(combo) {
  const pickCount = Math.max(1, Number(combo.pick_count) || 1);
  const totalFlavorUnits = (combo.eligible_products || []).reduce(
    (sum, item) => sum + Math.max(0, Number(item.stock_qty) || 0),
    0
  );
  const byFlavors = Math.floor(totalFlavorUnits / pickCount);
  if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
    return Math.max(0, Math.min(Number(combo.package_stock_limit), byFlavors));
  }
  return Math.max(0, byFlavors);
}

function getComboRemainingStock(combo) {
  const pickCount = Math.max(1, Number(combo.pick_count) || 1);
  const totalRemainingFlavorUnits = (combo.eligible_products || []).reduce(
    (sum, item) => sum + getProductRemainingStock(item.product_id),
    0
  );
  const byFlavors = Math.floor(totalRemainingFlavorUnits / pickCount);

  if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
    const remainingPackages = Math.max(
      0,
      Number(combo.package_stock_limit) - getComboReservedPackages(combo.id)
    );
    return Math.min(remainingPackages, byFlavors);
  }
  return byFlavors;
}

function getCartProductDirectQty(productId) {
  const line = cart.find((l) => l.item_type === 'product' && l.product_id === productId);
  return line ? line.quantity : 0;
}

function updateDirectProductCart(productId, delta) {
  const prod = productsById.get(productId);
  if (!prod) return;

  if (delta > 0 && getProductRemainingStock(productId) < delta) {
    showToast(`No hay más unidades disponibles de ${prod.name}.`);
    return;
  }

  const idx = cart.findIndex((l) => l.item_type === 'product' && l.product_id === productId);
  if (idx === -1 && delta > 0) {
    cart.push({
      key: `prod:${productId}`,
      item_type: 'product',
      product_id: productId,
      quantity: delta,
    });
  } else if (idx !== -1) {
    const nextQty = cart[idx].quantity + delta;
    if (nextQty <= 0) {
      cart.splice(idx, 1);
    } else {
      cart[idx].quantity = nextQty;
    }
  }

  renderCatalog();
  renderCartBar();
  if (!checkoutSheet.classList.contains('hidden')) {
    renderCheckoutItems();
  }
}

function getComboDiscountPct(combo) {
  if (combo.pricing_mode !== 'dynamic') return 0;
  return Math.min(100, Math.max(0, Math.round(Number(combo.discount_pct) || 0)));
}

function getComboDisplayMinPrice(combo) {
  if (combo.pricing_mode !== 'dynamic') {
    return Math.max(0, Number(combo.base_price_cop) || 0);
  }

  const pickCount = Math.max(1, Number(combo.pick_count) || 1);
  const availablePrices = [];
  for (const item of combo.eligible_products || []) {
    const unitPrice = Math.max(0, Number(item.price_cop) || 0);
    const units = Math.max(0, Number(item.stock_qty) || 0);
    for (let k = 0; k < Math.min(units, pickCount); k += 1) {
      availablePrices.push(unitPrice);
    }
  }
  availablePrices.sort((a, b) => a - b);

  let cheapestSum = 0;
  if (availablePrices.length >= pickCount) {
    cheapestSum = availablePrices.slice(0, pickCount).reduce((a, b) => a + b, 0);
  } else {
    const fallbackPrices = (combo.eligible_products || [])
      .map((item) => Math.max(0, Number(item.price_cop) || 0))
      .sort((a, b) => a - b);
    cheapestSum = fallbackPrices.length > 0 ? fallbackPrices[0] * pickCount : 0;
  }

  const grossSubtotal = Math.max(0, Number(combo.base_price_cop) || 0) + cheapestSum;
  const discountPct = getComboDiscountPct(combo);
  const discountCop = Math.round(grossSubtotal * (discountPct / 100));
  return Math.max(0, grossSubtotal - discountCop);
}

function calculateComboPricingBreakdown(combo, components) {
  const base = Math.max(0, Number(combo.base_price_cop) || 0);
  if (combo.pricing_mode === 'dynamic') {
    const productsSum = (components || []).reduce(
      (acc, c) => acc + Math.max(0, Number(c.price_cop) || 0) * (Number(c.quantity) || 0),
      0
    );
    const grossSubtotal = base + productsSum;
    const discountPct = getComboDiscountPct(combo);
    const discountCop = Math.round(grossSubtotal * (discountPct / 100));
    const total = Math.max(0, grossSubtotal - discountCop);
    return { grossSubtotal, discountPct, discountCop, total };
  }
  const surchargeSum = (components || []).reduce(
    (acc, c) => acc + Math.max(0, Number(c.surcharge_cop) || 0) * (Number(c.quantity) || 0),
    0
  );
  const total = base + surchargeSum;
  return { grossSubtotal: total, discountPct: 0, discountCop: 0, total };
}

function calculateComboUnitPrice(combo, components) {
  return calculateComboPricingBreakdown(combo, components).total;
}

function getCartTotals() {
  let itemCount = 0;
  let subtotal = 0;

  for (const line of cart) {
    itemCount += line.quantity;
    if (line.item_type === 'product') {
      const prod = productsById.get(line.product_id);
      if (prod) subtotal += prod.price_cop * line.quantity;
    } else if (line.item_type === 'combo') {
      const combo = combosById.get(line.combo_id);
      if (combo) {
        subtotal += calculateComboUnitPrice(combo, line.selected_components) * line.quantity;
      }
    }
  }

  return { itemCount, subtotal };
}

function renderCartBar() {
  const { itemCount, subtotal } = getCartTotals();
  const hasItems = itemCount > 0;
  cartBar.classList.toggle('hidden', !hasItems);
  storeFooter.classList.toggle('has-cart', hasItems);
  cartCountBadge.textContent = String(itemCount);
  cartSubtotalLabel.textContent = `${formatCOP(subtotal)} →`;
}

// ========================================================
// RENDER DEL CATÁLOGO (PESTAÑAS STICKY + AGOTADOS AL FINAL)
// ========================================================
function renderCatalog() {
  catalogRoot.innerHTML = '';
  sectionTabsScroll.innerHTML = '';

  // Verificar si TODA la tienda tiene 0 stock disponible
  const totalAvailableProducts = products.some((p) => p.stock_qty > 0);
  const totalAvailableCombos = combos.some((c) => getComboBaseMaxStock(c) > 0);
  const hasAnyCatalogItem = products.length > 0 || combos.length > 0;

  if (hasAnyCatalogItem && !totalAvailableProducts && !totalAvailableCombos) {
    sectionTabsBar.classList.add('hidden');
    catalogRoot.classList.add('hidden');
    soldOutAllMsg.textContent = `Por ahora agotamos todos los productos de esta tanda en ${storeData.name}. Escríbenos por WhatsApp para entrar a la lista de espera de la próxima tanda.`;
    btnSoldOutWhatsapp.href = buildWaLink(
      storeData.whatsapp_number,
      `Hola ${storeData.name}, vi que la tanda actual está agotada. ¿Me avisas cuando abran la próxima tanda?`
    );
    viewSoldOutAll.classList.remove('hidden');
    return;
  }

  viewSoldOutAll.classList.add('hidden');
  catalogRoot.classList.remove('hidden');

  if (!hasAnyCatalogItem) {
    sectionTabsBar.classList.add('hidden');
    catalogRoot.innerHTML =
      '<div class="state-card"><span class="state-card__emoji">🧁</span><h2>Catálogo en preparación</h2><p>Esta tienda está cargando sus productos. Vuelve pronto.</p></div>';
    return;
  }

  // Agrupar productos y combos por sección
  const groupedSections = sections.map((sec) => ({
    id: sec.id,
    name: sec.name,
    items: [
      ...combos
        .filter((c) => c.section_id === sec.id)
        .map((c) => ({ kind: 'combo', data: c, soldOut: getComboBaseMaxStock(c) <= 0 })),
      ...products
        .filter((p) => p.section_id === sec.id)
        .map((p) => ({ kind: 'product', data: p, soldOut: p.stock_qty <= 0 })),
    ],
  }));

  const validSecIds = new Set(sections.map((s) => s.id));
  const unsectionedItems = [
    ...combos
      .filter((c) => !c.section_id || !validSecIds.has(c.section_id))
      .map((c) => ({ kind: 'combo', data: c, soldOut: getComboBaseMaxStock(c) <= 0 })),
    ...products
      .filter((p) => !p.section_id || !validSecIds.has(p.section_id))
      .map((p) => ({ kind: 'product', data: p, soldOut: p.stock_qty <= 0 })),
  ];

  if (unsectionedItems.length > 0) {
    groupedSections.push({
      id: 'general',
      name: groupedSections.length > 0 ? 'Más productos' : 'Catálogo',
      items: unsectionedItems,
    });
  }

  const nonEmptySections = groupedSections.filter((g) => g.items.length > 0);

  // Renderizar barra sticky de pestañas si hay más de 1 sección
  if (nonEmptySections.length > 1) {
    sectionTabsBar.classList.remove('hidden');
    nonEmptySections.forEach((sec, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `section-tab-btn${idx === 0 ? ' is-active' : ''}`;
      btn.textContent = sec.name;
      btn.dataset.target = `sec-${sec.id}`;
      btn.addEventListener('click', () => {
        for (const el of sectionTabsScroll.querySelectorAll('.section-tab-btn')) {
          el.classList.toggle('is-active', el === btn);
        }
        const target = document.getElementById(`sec-${sec.id}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      sectionTabsScroll.appendChild(btn);
    });
  } else {
    sectionTabsBar.classList.add('hidden');
  }

  // Renderizar cada sección con los agotados ordenados al final
  for (const sec of nonEmptySections) {
    const sectionEl = document.createElement('section');
    sectionEl.className = 'catalog-section';
    sectionEl.id = `sec-${sec.id}`;

    const h2 = document.createElement('h2');
    h2.className = 'catalog-section__title';
    h2.textContent = sec.name;
    sectionEl.appendChild(h2);

    const grid = document.createElement('div');
    grid.className = 'catalog-grid';

    // Agotados siempre al final de su sección
    const sortedItems = [...sec.items].sort((a, b) => Number(a.soldOut) - Number(b.soldOut));

    for (const entry of sortedItems) {
      if (entry.kind === 'product') {
        grid.appendChild(buildProductCard(entry.data, entry.soldOut));
      } else {
        grid.appendChild(buildComboCard(entry.data, entry.soldOut));
      }
    }

    sectionEl.appendChild(grid);
    catalogRoot.appendChild(sectionEl);
  }
}

function buildProductCard(prod, isSoldOut) {
  const card = document.createElement('article');
  card.className = `product-card${isSoldOut ? ' is-soldout' : ''}`;

  const row = document.createElement('div');
  row.className = 'product-card__row';

  const media = document.createElement(prod.image_url ? 'button' : 'div');
  media.className = `product-card__media${prod.image_url ? ' product-card__media--clickable' : ''}`;
  if (prod.image_url) {
    media.type = 'button';
    media.setAttribute('aria-label', `Ver foto ampliada de ${prod.name}`);
    const img = document.createElement('img');
    img.src = prod.image_url;
    img.alt = prod.name;
    img.loading = 'lazy';
    const zoomBadge = document.createElement('span');
    zoomBadge.className = 'media-zoom-badge';
    zoomBadge.innerHTML = ZOOM_ICON_SVG;
    media.append(img, zoomBadge);
    media.addEventListener('click', () =>
      openMediaLightbox({
        imageUrl: prod.image_url,
        name: prod.name,
        description: prod.description || '',
        priceLabel: formatCOP(prod.price_cop),
      })
    );
  } else {
    media.textContent = '🛍️';
  }
  if (isSoldOut) {
    const ribbon = document.createElement('span');
    ribbon.className = 'soldout-ribbon';
    ribbon.textContent = 'Agotado';
    media.appendChild(ribbon);
  }

  const info = document.createElement('div');
  info.className = 'product-card__info';

  const name = document.createElement('h3');
  name.className = 'product-card__name';
  name.textContent = prod.name;

  const cleanDesc = String(prod.description || '').trim();
  const descEl = cleanDesc ? document.createElement('p') : null;
  if (descEl) {
    descEl.className = 'product-card__desc product-card__desc--clamp';
    descEl.textContent = cleanDesc;
  }

  const price = document.createElement('p');
  price.className = 'product-card__price';
  price.textContent = formatCOP(prod.price_cop);

  const remaining = getProductRemainingStock(prod.id);
  const stockBadge = document.createElement('span');
  stockBadge.className = `stock-badge${isSoldOut ? ' stock-badge--soldout' : ''}`;
  stockBadge.textContent = isSoldOut
    ? 'Agotado en esta tanda'
    : `${remaining} ${remaining === 1 ? 'disponible' : 'disponibles'}`;

  if (descEl) {
    info.append(name, descEl, price, stockBadge);
  } else {
    info.append(name, price, stockBadge);
  }
  row.append(media, info);

  const actions = document.createElement('div');
  actions.className = 'product-card__actions';

  if (isSoldOut) {
    const waitBtn = document.createElement('a');
    waitBtn.className = 'store-btn store-btn--waitlist';
    waitBtn.target = '_blank';
    waitBtn.rel = 'noopener';
    waitBtn.href = buildWaLink(
      storeData.whatsapp_number,
      `Hola ${storeData.name}, quiero anotarme en la lista de espera para la próxima tanda de: ${prod.name}.`
    );
    waitBtn.textContent = '🔔 Avísame para la próxima tanda';
    actions.appendChild(waitBtn);
  } else {
    const qtyInCart = getCartProductDirectQty(prod.id);
    const control = document.createElement('div');
    control.className = 'qty-control';

    const btnMinus = document.createElement('button');
    btnMinus.type = 'button';
    btnMinus.className = 'qty-btn qty-btn--minus';
    btnMinus.textContent = '−';
    btnMinus.setAttribute('aria-label', `Quitar ${prod.name}`);
    btnMinus.disabled = qtyInCart <= 0;
    btnMinus.addEventListener('click', () => updateDirectProductCart(prod.id, -1));

    const val = document.createElement('span');
    val.className = 'qty-val';
    val.textContent = String(qtyInCart);

    const btnPlus = document.createElement('button');
    btnPlus.type = 'button';
    btnPlus.className = 'qty-btn';
    btnPlus.textContent = '+';
    btnPlus.setAttribute('aria-label', `Agregar ${prod.name}`);
    btnPlus.disabled = remaining <= 0;
    btnPlus.addEventListener('click', () => updateDirectProductCart(prod.id, 1));

    control.append(btnMinus, val, btnPlus);
    actions.appendChild(control);
  }

  card.append(row, actions);
  return card;
}

function buildComboCard(combo, isSoldOut) {
  const card = document.createElement('article');
  card.className = `product-card${isSoldOut ? ' is-soldout' : ''}`;

  const row = document.createElement('div');
  row.className = 'product-card__row';

  const media = document.createElement(combo.image_url ? 'button' : 'div');
  media.className = `product-card__media${combo.image_url ? ' product-card__media--clickable' : ''}`;
  const comboPriceText =
    combo.pricing_mode === 'dynamic'
      ? `Desde ${formatCOP(getComboDisplayMinPrice(combo))}`
      : (combo.eligible_products || []).some((item) => Number(item.surcharge_cop) > 0)
        ? `Desde ${formatCOP(combo.base_price_cop)}`
        : formatCOP(combo.base_price_cop);

  if (combo.image_url) {
    media.type = 'button';
    media.setAttribute('aria-label', `Ver foto ampliada de ${combo.name}`);
    const img = document.createElement('img');
    img.src = combo.image_url;
    img.alt = combo.name;
    img.loading = 'lazy';
    const zoomBadge = document.createElement('span');
    zoomBadge.className = 'media-zoom-badge';
    zoomBadge.innerHTML = ZOOM_ICON_SVG;
    media.append(img, zoomBadge);
    const pickWordLb = combo.pick_count === 1 ? 'producto' : 'productos';
    const comboLbDesc = combo.fixed_items_text
      ? `Elige ${combo.pick_count} ${pickWordLb} · ${combo.fixed_items_text}`
      : `Combo armable · Elige ${combo.pick_count} ${pickWordLb}`;
    media.addEventListener('click', () =>
      openMediaLightbox({
        imageUrl: combo.image_url,
        name: combo.name,
        description: comboLbDesc,
        priceLabel: comboPriceText,
      })
    );
  } else {
    media.textContent = '🎁';
  }
  if (isSoldOut) {
    const ribbon = document.createElement('span');
    ribbon.className = 'soldout-ribbon';
    ribbon.textContent = 'Agotado';
    media.appendChild(ribbon);
  }

  const info = document.createElement('div');
  info.className = 'product-card__info';

  const name = document.createElement('h3');
  name.className = 'product-card__name';
  name.textContent = combo.name;

  const desc = document.createElement('p');
  desc.className = 'product-card__desc';
  const pickWord = combo.pick_count === 1 ? 'producto' : 'productos';
  desc.textContent = combo.fixed_items_text
    ? `Elige ${combo.pick_count} ${pickWord} · ${combo.fixed_items_text}`
    : `Combo armable · Elige ${combo.pick_count} ${pickWord}`;

  const priceRow = document.createElement('div');
  priceRow.className = 'product-card__price-row';

  const price = document.createElement('p');
  price.className = 'product-card__price';
  const discountPct = getComboDiscountPct(combo);
  if (combo.pricing_mode === 'dynamic') {
    price.textContent = `Desde ${formatCOP(getComboDisplayMinPrice(combo))}`;
  } else {
    const hasSurcharges = (combo.eligible_products || []).some(
      (item) => Number(item.surcharge_cop) > 0
    );
    price.textContent = hasSurcharges
      ? `Desde ${formatCOP(combo.base_price_cop)}`
      : formatCOP(combo.base_price_cop);
  }
  priceRow.appendChild(price);

  if (discountPct > 0) {
    const discountBadge = document.createElement('span');
    discountBadge.className = 'discount-badge';
    discountBadge.textContent = `-${discountPct}%`;
    priceRow.appendChild(discountBadge);
  }

  const remaining = getComboRemainingStock(combo);
  const stockBadge = document.createElement('span');
  stockBadge.className = `stock-badge${isSoldOut ? ' stock-badge--soldout' : ''}`;
  stockBadge.textContent = isSoldOut
    ? 'Agotado en esta tanda'
    : `${remaining} ${remaining === 1 ? 'combo disponible' : 'combos disponibles'}`;

  info.append(name, desc, priceRow, stockBadge);
  row.append(media, info);

  const actions = document.createElement('div');
  actions.className = 'product-card__actions';

  if (isSoldOut) {
    const waitBtn = document.createElement('a');
    waitBtn.className = 'store-btn store-btn--waitlist';
    waitBtn.target = '_blank';
    waitBtn.rel = 'noopener';
    waitBtn.href = buildWaLink(
      storeData.whatsapp_number,
      `Hola ${storeData.name}, quiero anotarme en la lista de espera para la próxima tanda del combo: ${combo.name}.`
    );
    waitBtn.textContent = '🔔 Avísame para la próxima tanda';
    actions.appendChild(waitBtn);
  } else {
    const btnArm = document.createElement('button');
    btnArm.type = 'button';
    btnArm.className = 'store-btn store-btn--primary store-btn--full';
    btnArm.textContent =
      remaining > 0 ? `Armar combo (elige ${combo.pick_count})` : 'Sin stock adicional';
    btnArm.disabled = remaining <= 0;
    btnArm.addEventListener('click', () => openComboSheet(combo));
    actions.appendChild(btnArm);
  }

  card.append(row, actions);
  return card;
}

// ========================================================
// BOTTOM SHEET: CONFIGURADOR DE COMBO ARMABLE
// ========================================================
function openComboSheet(combo) {
  if (getComboRemainingStock(combo) <= 0) {
    showToast('Ya alcanzaste el stock disponible de este combo en tu carrito.');
    return;
  }

  activeCombo = combo;
  comboDraftPicks = new Map();

  comboSheetTitle.textContent = combo.name;
  if (combo.fixed_items_text) {
    comboSheetFixed.textContent = combo.fixed_items_text;
    comboSheetFixed.classList.remove('hidden');
  } else {
    comboSheetFixed.classList.add('hidden');
  }

  renderComboSheetState();
  comboSheet.classList.remove('hidden');
}

function closeComboSheet() {
  comboSheet.classList.add('hidden');
  activeCombo = null;
}

function renderComboSheetState() {
  if (!activeCombo) return;

  const isDynamic = activeCombo.pricing_mode === 'dynamic';
  const targetCount = Math.max(1, Number(activeCombo.pick_count) || 1);
  let totalPicked = 0;

  const eligibleMap = new Map(
    (activeCombo.eligible_products || []).map((e) => [e.product_id, e])
  );

  const draftComponents = [];
  for (const [pid, qty] of comboDraftPicks.entries()) {
    totalPicked += qty;
    const item = eligibleMap.get(pid);
    if (item && qty > 0) {
      draftComponents.push({
        product_id: pid,
        quantity: qty,
        price_cop: Number(item.price_cop) || 0,
        surcharge_cop: Number(item.surcharge_cop) || 0,
      });
    }
  }

  const breakdown = calculateComboPricingBreakdown(activeCombo, draftComponents);
  const livePrice = breakdown.total;
  comboProgressText.textContent = `Elige ${totalPicked} de ${targetCount} ${targetCount === 1 ? 'producto' : 'productos'}`;
  comboLivePrice.textContent = formatCOP(livePrice);
  comboProgressFill.style.width = `${Math.min(100, Math.round((totalPicked / targetCount) * 100))}%`;

  if (comboDiscountLine) {
    if (isDynamic && breakdown.discountPct > 0 && totalPicked > 0 && breakdown.discountCop > 0) {
      comboDiscountLine.innerHTML = '';
      const strikeSpan = document.createElement('span');
      strikeSpan.className = 'price-strike';
      strikeSpan.textContent = formatCOP(breakdown.grossSubtotal);
      const discSpan = document.createElement('span');
      discSpan.textContent = `Descuento ${breakdown.discountPct}%: −${formatCOP(breakdown.discountCop)}`;
      comboDiscountLine.append(strikeSpan, discSpan);
      comboDiscountLine.classList.remove('hidden');
    } else {
      comboDiscountLine.textContent = '';
      comboDiscountLine.classList.add('hidden');
    }
  }

  btnConfirmCombo.disabled = totalPicked !== targetCount;
  btnConfirmCombo.textContent =
    totalPicked === targetCount
      ? `Agregar al carrito — ${formatCOP(livePrice)}`
      : `Te ${targetCount - totalPicked === 1 ? 'falta' : 'faltan'} ${targetCount - totalPicked} — ${formatCOP(livePrice)}`;

  comboFlavorsContainer.innerHTML = '';

  // Ordenar productos con stock > 0 primero y agotados al final
  const sortedFlavors = [...(activeCombo.eligible_products || [])].sort((a, b) => {
    const remA = getProductRemainingStock(a.product_id) <= 0 ? 1 : 0;
    const remB = getProductRemainingStock(b.product_id) <= 0 ? 1 : 0;
    return remA - remB;
  });

  for (const flavor of sortedFlavors) {
    const availableInCart = getProductRemainingStock(flavor.product_id);
    const pickedQty = comboDraftPicks.get(flavor.product_id) || 0;
    const remainingForDraft = Math.max(0, availableInCart - pickedQty);
    const isOut = availableInCart <= 0;

    const row = document.createElement('div');
    row.className = `flavor-row${isOut ? ' is-disabled' : ''}`;

    const left = document.createElement('div');
    const nameEl = document.createElement('span');
    nameEl.className = 'flavor-row__name';
    nameEl.textContent = flavor.product_name;

    if (isDynamic) {
      const badge = document.createElement('span');
      badge.className = 'surcharge-tag';
      badge.textContent = formatCOP(flavor.price_cop);
      nameEl.appendChild(badge);
    } else if (flavor.surcharge_cop > 0) {
      const badge = document.createElement('span');
      badge.className = 'surcharge-tag';
      badge.textContent = `+${formatCOP(flavor.surcharge_cop)}`;
      nameEl.appendChild(badge);
    }

    const metaEl = document.createElement('span');
    metaEl.className = 'flavor-row__meta';
    metaEl.textContent = isOut
      ? 'Agotado'
      : `${availableInCart} ${availableInCart === 1 ? 'disponible' : 'disponibles'}`;

    left.append(nameEl, metaEl);

    const ctrl = document.createElement('div');
    ctrl.className = 'qty-control';

    const btnMinus = document.createElement('button');
    btnMinus.type = 'button';
    btnMinus.className = 'qty-btn qty-btn--minus';
    btnMinus.textContent = '−';
    btnMinus.disabled = pickedQty <= 0;
    btnMinus.addEventListener('click', () => {
      const next = pickedQty - 1;
      if (next <= 0) comboDraftPicks.delete(flavor.product_id);
      else comboDraftPicks.set(flavor.product_id, next);
      renderComboSheetState();
    });

    const val = document.createElement('span');
    val.className = 'qty-val';
    val.textContent = String(pickedQty);

    const btnPlus = document.createElement('button');
    btnPlus.type = 'button';
    btnPlus.className = 'qty-btn';
    btnPlus.textContent = '+';
    btnPlus.disabled = isOut || remainingForDraft <= 0 || totalPicked >= targetCount;
    btnPlus.addEventListener('click', () => {
      if (remainingForDraft <= 0 || totalPicked >= targetCount) return;
      comboDraftPicks.set(flavor.product_id, pickedQty + 1);
      renderComboSheetState();
    });

    ctrl.append(btnMinus, val, btnPlus);
    row.append(left, ctrl);
    comboFlavorsContainer.appendChild(row);
  }
}

btnConfirmCombo.addEventListener('click', () => {
  if (!activeCombo) return;
  const eligibleMap = new Map(
    (activeCombo.eligible_products || []).map((e) => [e.product_id, e])
  );

  const isDynamic = activeCombo.pricing_mode === 'dynamic';
  const components = [];
  for (const [pid, qty] of comboDraftPicks.entries()) {
    const info = eligibleMap.get(pid);
    if (!info || qty <= 0) continue;
    components.push({
      product_id: pid,
      name: info.product_name,
      quantity: qty,
      price_cop: Number(info.price_cop) || 0,
      surcharge_cop: isDynamic ? 0 : Number(info.surcharge_cop) || 0,
      pricing_mode: isDynamic ? 'dynamic' : 'fixed',
    });
  }

  components.sort((a, b) => a.product_id.localeCompare(b.product_id));
  const signature = components.map((c) => `${c.product_id}:${c.quantity}`).join('|');
  const key = `combo:${activeCombo.id}:${signature}`;

  const existing = cart.find((l) => l.key === key);
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.push({
      key,
      item_type: 'combo',
      combo_id: activeCombo.id,
      quantity: 1,
      selected_components: components,
    });
  }

  const addedName = activeCombo.name;
  closeComboSheet();
  renderCatalog();
  renderCartBar();
  showToast(`"${addedName}" agregado a tu pedido.`);
});

btnCloseComboSheet.addEventListener('click', closeComboSheet);
comboSheet.addEventListener('click', (e) => {
  if (e.target === comboSheet) closeComboSheet();
});

// ========================================================
// CLOUDFLARE TURNSTILE PRE-CARGADO (INTERACTION-ONLY)
// ========================================================
function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-turnstile="1"]');
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('No cargó Turnstile')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.turnstile = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('No se pudo cargar Cloudflare Turnstile.'));
    document.head.appendChild(script);
  });
}

function resetTurnstileWidget() {
  turnstileToken = '';
  if (window.turnstile && turnstileWidgetId !== null) {
    try {
      window.turnstile.reset(turnstileWidgetId);
    } catch {
      // Ignorar si el widget aún no terminó de montar
    }
  }
}

async function ensureTurnstileWidget() {
  if (!turnstileSiteKey || !turnstileContainer) return;
  if (turnstileWidgetId !== null) return;
  if (turnstileInitPromise) return turnstileInitPromise;

  turnstileInitPromise = (async () => {
    await loadTurnstileScript();
    if (!window.turnstile || turnstileWidgetId !== null) return;

    turnstileWidgetId = window.turnstile.render(turnstileContainer, {
      sitekey: turnstileSiteKey,
      execution: 'render',
      appearance: 'interaction-only',
      retry: 'auto',
      'retry-interval': 1500,
      callback(token) {
        clearTimeout(turnstileResetTimer);
        turnstileToken = token || '';
        if (turnstilePromiseResolver && turnstileToken) {
          const resolve = turnstilePromiseResolver;
          turnstilePromiseResolver = null;
          resolve(turnstileToken);
        }
      },
      'expired-callback'() {
        turnstileToken = '';
        resetTurnstileWidget();
      },
      'error-callback'() {
        turnstileToken = '';
        clearTimeout(turnstileResetTimer);
        turnstileResetTimer = setTimeout(() => {
          resetTurnstileWidget();
        }, 1200);
      },
    });
  })().finally(() => {
    turnstileInitPromise = null;
  });

  return turnstileInitPromise;
}

async function obtainTurnstileToken(timeoutMs = 8000) {
  if (!turnstileSiteKey) return '';
  if (turnstileToken) return turnstileToken;

  try {
    await ensureTurnstileWidget();
  } catch {
    return '';
  }

  if (turnstileToken) return turnstileToken;
  if (!window.turnstile || turnstileWidgetId === null) return '';

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (turnstilePromiseResolver) {
        turnstilePromiseResolver = null;
        resolve('');
      }
    }, timeoutMs);

    turnstilePromiseResolver = (tok) => {
      clearTimeout(timer);
      resolve(tok);
    };

    try {
      if (typeof window.turnstile.getResponse === 'function') {
        const existingResp = window.turnstile.getResponse(turnstileWidgetId);
        if (existingResp) {
          turnstileToken = existingResp;
          clearTimeout(timer);
          turnstilePromiseResolver = null;
          resolve(existingResp);
          return;
        }
      }
      if (typeof window.turnstile.execute === 'function') {
        window.turnstile.execute(turnstileWidgetId);
      }
    } catch {
      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch {
        // Esperar hasta que expire timeoutMs
      }
    }
  });
}

// ========================================================
// BOTTOM SHEET: CHECKOUT Y ENVÍO A WHATSAPP
// ========================================================
function renderCheckoutPaymentChips() {
  checkoutPaymentsEl.innerHTML = '';
  const methods = storeData?.payment_methods || [];
  if (!selectedPaymentMethod && methods.length > 0) {
    selectedPaymentMethod = methods[0];
  }

  for (const method of methods) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSelected = method === selectedPaymentMethod;
    btn.className = `payment-chip${isSelected ? ' is-selected' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(isSelected));
    btn.textContent = method;
    btn.addEventListener('click', () => {
      selectedPaymentMethod = method;
      renderCheckoutPaymentChips();
    });
    checkoutPaymentsEl.appendChild(btn);
  }
}

function canIncrementCartLine(line) {
  if (!line) return false;
  if (line.item_type === 'product') {
    return getProductRemainingStock(line.product_id) >= 1;
  }
  if (line.item_type === 'combo') {
    const combo = combosById.get(line.combo_id);
    if (!combo) return false;
    if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
      const remainingPackages =
        Number(combo.package_stock_limit) - getComboReservedPackages(combo.id);
      if (remainingPackages < 1) return false;
    }
    for (const comp of line.selected_components || []) {
      const needed = Number(comp.quantity) || 0;
      if (needed > 0 && getProductRemainingStock(comp.product_id) < needed) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function updateCartLineQuantity(index, delta) {
  const line = cart[index];
  if (!line) return;

  if (delta > 0) {
    if (!canIncrementCartLine(line)) {
      showToast('Alcanzaste el máximo disponible en inventario.');
      return;
    }
    line.quantity += 1;
  } else if (delta < 0) {
    if (line.quantity <= 1) {
      cart.splice(index, 1);
    } else {
      line.quantity -= 1;
    }
  }

  renderCatalog();
  renderCartBar();
  renderCheckoutItems();
  if (cart.length === 0) closeCheckout();
}

function renderCheckoutItems() {
  checkoutItemsList.innerHTML = '';
  const { subtotal } = getCartTotals();
  checkoutTotalLabel.textContent = formatCOP(subtotal);

  if (cart.length === 0) {
    checkoutItemsList.innerHTML = '<p class="product-card__desc">Tu carrito está vacío.</p>';
    btnSubmitOrder.disabled = true;
    return;
  }

  if (Date.now() >= cooldownUntil) {
    btnSubmitOrder.disabled = false;
  }

  cart.forEach((line, index) => {
    const row = document.createElement('div');
    row.className = 'cart-line';

    const left = document.createElement('div');
    left.style.minWidth = '0';
    const title = document.createElement('p');
    title.className = 'cart-line__title';

    const sub = document.createElement('p');
    sub.className = 'cart-line__sub';

    let linePrice = 0;
    let itemLabel = '';

    if (line.item_type === 'product') {
      const prod = productsById.get(line.product_id);
      if (!prod) return;
      itemLabel = prod.name;
      title.textContent = prod.name;
      sub.textContent = `${formatCOP(prod.price_cop)} c/u`;
      linePrice = prod.price_cop * line.quantity;
    } else {
      const combo = combosById.get(line.combo_id);
      if (!combo) return;
      itemLabel = combo.name;
      const unitPrice = calculateComboUnitPrice(combo, line.selected_components);
      title.textContent = combo.name;
      sub.textContent = line.selected_components
        .map((c) => {
          if (combo.pricing_mode === 'dynamic') {
            return `${c.quantity}× ${c.name} (${formatCOP(c.price_cop)})`;
          }
          return `${c.quantity}× ${c.name}${c.surcharge_cop > 0 ? ` (+${formatCOP(c.surcharge_cop)})` : ''}`;
        })
        .join(' · ');
      linePrice = unitPrice * line.quantity;
    }

    left.append(title, sub);

    const right = document.createElement('div');
    right.className = 'cart-line__right';

    const priceEl = document.createElement('span');
    priceEl.className = 'cart-line__price';
    priceEl.textContent = formatCOP(linePrice);

    const canAddMore = canIncrementCartLine(line);
    const controlsRow = document.createElement('div');
    controlsRow.className = 'cart-line__controls';

    const stepper = document.createElement('div');
    stepper.className = 'qty-control qty-control--compact';

    const btnMinus = document.createElement('button');
    btnMinus.type = 'button';
    btnMinus.className = 'qty-btn qty-btn--minus';
    btnMinus.textContent = '−';
    btnMinus.setAttribute('aria-label', `Restar 1 a ${itemLabel}`);
    btnMinus.addEventListener('click', () => updateCartLineQuantity(index, -1));

    const valEl = document.createElement('span');
    valEl.className = 'qty-val';
    valEl.textContent = String(line.quantity);

    const btnPlus = document.createElement('button');
    btnPlus.type = 'button';
    btnPlus.className = 'qty-btn';
    btnPlus.textContent = '+';
    btnPlus.setAttribute('aria-label', `Sumar 1 a ${itemLabel}`);
    btnPlus.disabled = !canAddMore;
    btnPlus.addEventListener('click', () => updateCartLineQuantity(index, 1));

    stepper.append(btnMinus, valEl, btnPlus);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'cart-remove-btn';
    removeBtn.textContent = 'Quitar';
    removeBtn.addEventListener('click', () => {
      cart.splice(index, 1);
      renderCatalog();
      renderCartBar();
      renderCheckoutItems();
      if (cart.length === 0) closeCheckout();
    });

    controlsRow.append(stepper, removeBtn);
    right.append(priceEl, controlsRow);

    if (!canAddMore) {
      const maxHint = document.createElement('span');
      maxHint.className = 'cart-line__max-hint';
      maxHint.textContent = 'Máximo disponible';
      right.appendChild(maxHint);
    }

    row.append(left, right);
    checkoutItemsList.appendChild(row);
  });
}

function openCheckout() {
  if (cart.length === 0) return;
  checkoutError.classList.add('hidden');
  checkoutSuccess.classList.add('hidden');
  if (checkoutSuccessAnimEl) {
    checkoutSuccessAnimEl.classList.add('hidden');
    checkoutSuccessAnimEl.innerHTML = '';
  }
  btnFallbackWhatsapp.classList.add('hidden');
  renderCheckoutItems();
  renderCheckoutPaymentChips();
  checkoutSheet.classList.remove('hidden');
  ensureTurnstileWidget().catch(() => {});
}

function closeCheckout() {
  checkoutSheet.classList.add('hidden');
}

function startSubmitCooldown(seconds = 5) {
  cooldownUntil = Date.now() + seconds * 1000;
  btnSubmitOrder.disabled = true;

  const tick = () => {
    const leftSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
    if (leftSec <= 0) {
      clearInterval(cooldownInterval);
      cooldownInterval = null;
      btnSubmitOrder.disabled = cart.length === 0;
      btnSubmitOrder.textContent = 'Confirmar y enviar por WhatsApp →';
    } else {
      btnSubmitOrder.textContent = `Espera ${leftSec}s...`;
    }
  };

  tick();
  clearInterval(cooldownInterval);
  cooldownInterval = setInterval(tick, 500);
}

checkoutForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  checkoutError.classList.add('hidden');
  checkoutSuccess.classList.add('hidden');
  if (checkoutSuccessAnimEl) {
    checkoutSuccessAnimEl.classList.add('hidden');
    checkoutSuccessAnimEl.innerHTML = '';
  }
  btnFallbackWhatsapp.classList.add('hidden');

  if (Date.now() < cooldownUntil) return;
  if (cart.length === 0) return;

  const customerName = checkoutNameInput.value.trim();
  if (customerName.length < 2) {
    checkoutError.textContent = 'Por favor escribe tu nombre para identificar el pedido.';
    checkoutError.classList.remove('hidden');
    checkoutNameInput.focus();
    return;
  }

  if (!selectedPaymentMethod) {
    checkoutError.textContent = 'Selecciona un medio de pago.';
    checkoutError.classList.remove('hidden');
    return;
  }

  // 1. Esperar automáticamente a Turnstile (hasta 8s) sin mostrar error prematuro
  let token = '';
  if (turnstileSiteKey) {
    if (!turnstileToken) {
      btnSubmitOrder.disabled = true;
      btnSubmitOrder.textContent = 'Verificando seguridad...';
    }
    token = await obtainTurnstileToken(8000);

    if (!token) {
      resetTurnstileWidget();
      btnSubmitOrder.disabled = cart.length === 0;
      btnSubmitOrder.textContent = 'Confirmar y enviar por WhatsApp →';
      checkoutError.textContent =
        'No pudimos completar la verificación automática. Toca de nuevo para reintentar.';
      checkoutError.classList.remove('hidden');
      return;
    }
  }

  // 2. Aplicar cooldown de 5 segundos al botón para evitar envíos duplicados
  startSubmitCooldown(5);

  try {
    const payload = {
      slug: storeData.slug,
      customer_name: customerName,
      payment_method: selectedPaymentMethod,
      website: checkoutWebsiteHp.value || '',
      turnstile_token: token,
      items: cart.map((line) =>
        line.item_type === 'product'
          ? {
              item_type: 'product',
              product_id: line.product_id,
              quantity: line.quantity,
            }
          : {
              item_type: 'combo',
              combo_id: line.combo_id,
              quantity: line.quantity,
              selected_components: line.selected_components.map((c) => ({
                product_id: c.product_id,
                quantity: c.quantity,
              })),
            }
      ),
    };

    const res = await fetch('/api/submit-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    resetTurnstileWidget();

    if (!res.ok) {
      checkoutError.textContent = data.error || 'No se pudo procesar tu pedido.';
      checkoutError.classList.remove('hidden');
      return;
    }

    // Pedido registrado correctamente
    cart = [];
    renderCatalog();
    renderCartBar();

    // Pre-cargar e inicializar Cloudflare Turnstile desde el inicio para que el token esté listo al hacer checkout
    if (turnstileSiteKey) {
      ensureTurnstileWidget().catch(() => {});
    }
    renderCheckoutItems();

    checkoutSuccess.textContent = `¡Pedido ${data.order_code} creado por ${formatCOP(data.total_cop)}! Abriendo WhatsApp...`;
    checkoutSuccess.classList.remove('hidden');

    if (checkoutSuccessAnimEl) {
      checkoutSuccessAnimEl.classList.remove('hidden');
      mountInlineLottie(checkoutSuccessAnimEl, {
        path: '/assets/lottie/tiendita-success.json',
        loop: false,
        autoplay: true,
        size: 88,
      });
    }

    if (data.whatsapp_url) {
      btnFallbackWhatsapp.href = data.whatsapp_url;
      btnFallbackWhatsapp.classList.remove('hidden');
      // Redirección directa sin popups para no bloquear la apertura de WhatsApp en móviles
      window.location.href = data.whatsapp_url;
    }
  } catch {
    checkoutError.textContent = 'Error de conexión al enviar tu pedido. Intenta nuevamente.';
    checkoutError.classList.remove('hidden');
  }
});

btnOpenCheckout.addEventListener('click', openCheckout);
btnCloseCheckout.addEventListener('click', closeCheckout);
checkoutSheet.addEventListener('click', (e) => {
  if (e.target === checkoutSheet) closeCheckout();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMediaLightbox();
    closeComboSheet();
    closeCheckout();
  }
});

// ========================================================
// INICIALIZACIÓN: EXTRAER SLUG Y CARGAR TIENDA PÚBLICA
// ========================================================
let storeLoaderAnim = null;

function stopStoreLoaderAnim() {
  if (storeLoaderAnim) {
    try {
      storeLoaderAnim.destroy();
    } catch {
      // Ignorar
    }
    storeLoaderAnim = null;
  }
}

async function initStore() {
  if (storeLoadingAnimEl) {
    mountInlineLottie(storeLoadingAnimEl, {
      path: '/assets/lottie/tiendita-loader.json',
      loop: true,
      autoplay: true,
      size: 64,
      fallbackImgSrc: '/assets/brand/isotipo-ti-green.svg',
      fallbackAlt: 'Cargando',
    }).then((anim) => {
      if (viewLoading.classList.contains('hidden')) {
        if (anim) {
          try {
            anim.destroy();
          } catch {
            // Ignorar
          }
        }
      } else {
        storeLoaderAnim = anim;
      }
    });
  }

  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';

  if (!slug) {
    stopStoreLoaderAnim();
    viewLoading.classList.add('hidden');
    viewNotFound.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch(`/api/public/store?slug=${encodeURIComponent(slug)}`);
    const data = await res.json();

    if (!res.ok || !data.store) {
      stopStoreLoaderAnim();
      viewLoading.classList.add('hidden');
      notFoundMsg.textContent =
        data.error || 'Esta tienda no existe o se encuentra temporalmente inactiva.';
      viewNotFound.classList.remove('hidden');
      return;
    }

    storeData = data.store;
    sections = Array.isArray(data.sections) ? data.sections : [];
    products = Array.isArray(data.products) ? data.products : [];
    combos = Array.isArray(data.combos) ? data.combos : [];
    turnstileSiteKey = data.turnstile_site_key || '';

    productsById = new Map(products.map((p) => [p.id, p]));
    combosById = new Map(combos.map((c) => [c.id, c]));

    // Aplicar identidad visual dinámica y metadatos Open Graph
    applyBrandTheme(storeData.brand_theme || {});
    document.title = `${storeData.name} — Tiendita`;
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', `${storeData.name} — Catálogo en Tiendita`);
    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute('content', `https://tiendita.nikofreelance.app/${storeData.slug}`);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) {
      ogDesc.setAttribute(
        'content',
        storeData.banner_text || `Explora el catálogo de ${storeData.name} y haz tu pedido directo por WhatsApp.`
      );
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta && storeData.brand_theme?.primary) {
      themeMeta.setAttribute('content', storeData.brand_theme.primary);
    }

    // Banner opcional
    if (storeData.banner_text && storeData.banner_text.trim()) {
      bannerEl.textContent = storeData.banner_text.trim();
      bannerEl.classList.remove('hidden');
    }

    // Encabezado de marca
    storeNameEl.textContent = storeData.name;
    monogramEl.textContent = storeData.name.trim().charAt(0).toUpperCase();
    const logoUrl = storeData.brand_theme?.logo_url || storeData.brand_theme?.logoUrl || '';
    if (logoUrl) {
      logoImgEl.src = logoUrl;
      logoImgEl.alt = `Logo de ${storeData.name}`;
      logoImgEl.classList.remove('hidden');
      monogramEl.classList.add('hidden');
    }

    storePaymentsEl.innerHTML = '';
    for (const method of storeData.payment_methods || []) {
      const pill = document.createElement('span');
      pill.className = 'store-pill';
      pill.textContent = method;
      storePaymentsEl.appendChild(pill);
    }

    stopStoreLoaderAnim();
    viewLoading.classList.add('hidden');
    heroEl.classList.remove('hidden');

    renderCatalog();
    renderCartBar();

    // Pre-cargar e inicializar Cloudflare Turnstile desde el inicio para que el token esté listo al hacer checkout
    if (turnstileSiteKey) {
      ensureTurnstileWidget().catch(() => {});
    }
  } catch {
    stopStoreLoaderAnim();
    viewLoading.classList.add('hidden');
    notFoundMsg.textContent = 'No pudimos cargar el catálogo. Revisa tu conexión e intenta de nuevo.';
    viewNotFound.classList.remove('hidden');
  }
}

initStore();
