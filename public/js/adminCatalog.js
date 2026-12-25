import { processProductImage } from './imageProcessor.js';
import { hideGlobalLoader, showGlobalLoader } from './lottiePlayer.js';

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

export function formatCOP(amount) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `$${copFormatter.format(n)}`;
}

/**
 * Calcula el stock máximo real de un combo:
 * mínimo entre `package_stock_limit` (si existe) y `Math.floor(sumaStockProductosActivos / pick_count)`.
 */
export function calculateComboRealStock(combo, productsById) {
  const pickCount = Math.max(1, Number(combo.pick_count) || 1);
  const eligible = Array.isArray(combo.eligible_products) ? combo.eligible_products : [];

  let totalProductUnits = 0;
  for (const item of eligible) {
    const liveProd = productsById.get(item.product_id);
    const active = liveProd ? liveProd.is_active : item.is_active !== false;
    const stock = liveProd ? Number(liveProd.stock_qty) || 0 : Number(item.stock_qty) || 0;
    if (active) {
      totalProductUnits += Math.max(0, stock);
    }
  }

  const byProducts = Math.floor(totalProductUnits / pickCount);
  const hasLimit =
    combo.package_stock_limit !== null &&
    combo.package_stock_limit !== undefined &&
    combo.package_stock_limit !== '';
  const packageLimit = hasLimit ? Math.max(0, Number(combo.package_stock_limit) || 0) : null;
  const realStock = packageLimit !== null ? Math.min(packageLimit, byProducts) : byProducts;

  return { realStock, byProducts, packageLimit, totalProductUnits };
}

async function uploadWebpToBlob({ dataUrl, folder, filename, oldUrl }) {
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      dataUrl,
      folder,
      filename,
      oldUrl: oldUrl || null,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo subir la imagen WebP a Vercel Blob.');
  }
  return data.url;
}

/**
 * Controlador completo de la pestaña Catálogo (Secciones, Productos y Combos Armables).
 */
export function createCatalogManager({ showToast, onProductsCountChanged } = {}) {
  // Subpestañas del catálogo (Productos / Kits y Combos / Secciones)
  const catalogSubtabBtns = Array.from(
    document.querySelectorAll('#catalog-subtabs [data-catalog-tab]')
  );
  const catalogPanels = {
    products: document.getElementById('catalog-panel-products'),
    combos: document.getElementById('catalog-panel-combos'),
    sections: document.getElementById('catalog-panel-sections'),
  };
  const tabCountProducts = document.getElementById('tab-count-products');
  const tabCountCombos = document.getElementById('tab-count-combos');
  const tabCountSections = document.getElementById('tab-count-sections');
  let activeCatalogTab = 'products';

  function setActiveCatalogTab(tabKey) {
    if (!catalogPanels[tabKey]) return;
    activeCatalogTab = tabKey;
    for (const btn of catalogSubtabBtns) {
      const isSelected = btn.dataset.catalogTab === tabKey;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    }
    for (const [key, panel] of Object.entries(catalogPanels)) {
      if (panel) panel.classList.toggle('hidden', key !== tabKey);
    }
  }

  for (const btn of catalogSubtabBtns) {
    btn.addEventListener('click', () => setActiveCatalogTab(btn.dataset.catalogTab));
  }

  function updateCatalogTabCounts() {
    if (tabCountProducts) tabCountProducts.textContent = String(products.length);
    if (tabCountCombos) tabCountCombos.textContent = String(combos.length);
    if (tabCountSections) tabCountSections.textContent = String(sections.length);
  }

  // Referencias: Secciones
  const formAddSection = document.getElementById('form-add-section');
  const newSectionInput = document.getElementById('new-section-name');
  const btnAddSection = document.getElementById('btn-add-section');
  const sectionsListEl = document.getElementById('sections-list');

  // Referencias: Productos
  const productsQuotaText = document.getElementById('products-quota-text');
  const productsQuotaFill = document.getElementById('products-quota-fill');
  const btnOpenProductModal = document.getElementById('btn-open-product-modal');
  const productsSectionFilters = document.getElementById('products-section-filters');
  const productsListEl = document.getElementById('products-list');

  // Modal Producto
  const modalProduct = document.getElementById('modal-product');
  const modalProductTitle = document.getElementById('modal-product-title');
  const btnCloseProductModal = document.getElementById('btn-close-product-modal');
  const productFormError = document.getElementById('product-form-error');
  const formProduct = document.getElementById('form-product');
  const prodNameInput = document.getElementById('prod-name');
  const prodDescInput = document.getElementById('prod-description');
  const prodDescCount = document.getElementById('prod-desc-count');
  const prodSectionSelect = document.getElementById('prod-section');
  const prodPriceInput = document.getElementById('prod-price');
  const prodPricePreview = document.getElementById('prod-price-preview');
  const prodStockInput = document.getElementById('prod-stock');
  const prodActiveCheckbox = document.getElementById('prod-active');
  const prodImageInput = document.getElementById('prod-image-input');
  const prodImageWorkspace = document.getElementById('prod-image-workspace');
  const prodImagePreview = document.getElementById('prod-image-preview');
  const prodImageBadge = document.getElementById('prod-image-badge');
  const btnProdClearImg = document.getElementById('btn-prod-clear-img');
  const prodRemoveBgRow = document.getElementById('prod-remove-bg-row');
  const prodRemoveBgCheckbox = document.getElementById('prod-remove-bg');
  const btnSaveProduct = document.getElementById('btn-save-product');

  // Referencias: Combos
  const btnOpenComboModal = document.getElementById('btn-open-combo-modal');
  const combosListEl = document.getElementById('combos-list');

  // Modal Combo
  const modalCombo = document.getElementById('modal-combo');
  const modalComboTitle = document.getElementById('modal-combo-title');
  const btnCloseComboModal = document.getElementById('btn-close-combo-modal');
  const comboFormError = document.getElementById('combo-form-error');
  const formCombo = document.getElementById('form-combo');
  const comboNameInput = document.getElementById('combo-name');
  const comboSectionSelect = document.getElementById('combo-section');
  const comboPricingModeSelect = document.getElementById('combo-pricing-mode');
  const comboBasePriceLabel = document.getElementById('combo-base-price-label');
  const comboBasePriceInput = document.getElementById('combo-base-price');
  const comboPricePreview = document.getElementById('combo-price-preview');
  const comboDiscountWrap = document.getElementById('combo-discount-wrap');
  const comboDiscountPctInput = document.getElementById('combo-discount-pct');
  const comboPickCountInput = document.getElementById('combo-pick-count');
  const comboAdvancedDetails = document.getElementById('combo-advanced-details');
  const comboFixedItemsInput = document.getElementById('combo-fixed-items');
  const comboPackageLimitInput = document.getElementById('combo-package-limit');
  const comboEligibleLabel = document.getElementById('combo-eligible-label');
  const comboEligibleHint = document.getElementById('combo-eligible-hint');
  const comboEligibleListEl = document.getElementById('combo-eligible-list');
  const comboLiveStockEl = document.getElementById('combo-live-stock');
  const comboActiveCheckbox = document.getElementById('combo-active');
  const comboImageInput = document.getElementById('combo-image-input');
  const comboImageWorkspace = document.getElementById('combo-image-workspace');
  const comboImagePreview = document.getElementById('combo-image-preview');
  const comboImageBadge = document.getElementById('combo-image-badge');
  const btnComboClearImg = document.getElementById('btn-combo-clear-img');
  const comboRemoveBgRow = document.getElementById('combo-remove-bg-row');
  const comboRemoveBgCheckbox = document.getElementById('combo-remove-bg');
  const btnSaveCombo = document.getElementById('btn-save-combo');

  // Estado del catálogo para la tienda activa
  let currentStore = null;
  let sections = [];
  let products = [];
  let combos = [];
  let activeCount = 0;
  let maxProducts = 30;
  let selectedSectionFilter = 'all';

  // Estado del modal de producto
  let editingProduct = null;
  let prodRawFile = null;
  let prodProcessedDataUrl = null;
  let prodClearedExistingImg = false;

  // Estado del modal de combo
  let editingCombo = null;
  let comboRawFile = null;
  let comboProcessedDataUrl = null;
  let comboClearedExistingImg = false;

  function getSectionsMap() {
    const map = new Map();
    for (const s of sections) map.set(s.id, s);
    return map;
  }

  function getProductsMap() {
    const map = new Map();
    for (const p of products) map.set(p.id, p);
    return map;
  }

  function populateSectionSelect(selectEl, selectedId = '') {
    selectEl.innerHTML = '';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'Sin sección';
    selectEl.appendChild(emptyOpt);

    for (const sec of sections) {
      const opt = document.createElement('option');
      opt.value = sec.id;
      opt.textContent = sec.name;
      if (sec.id === selectedId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }

  // ========================================================
  // RENDER: SECCIONES
  // ========================================================
  function renderSections() {
    updateCatalogTabCounts();
    sectionsListEl.innerHTML = '';
    if (sections.length === 0) {
      sectionsListEl.innerHTML =
        '<div class="empty-state">Aún no tienes secciones. Crea tu primera pestaña arriba (ej. Individuales, Combos).</div>';
      renderSectionFilters();
      return;
    }

    sections.forEach((sec, idx) => {
      const row = document.createElement('div');
      row.className = 'section-row';

      const info = document.createElement('div');
      info.className = 'section-row__info';
      const orderBadge = document.createElement('span');
      orderBadge.className = 'section-row__order';
      orderBadge.textContent = String(idx + 1);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'section-row__name';
      nameSpan.textContent = sec.name;
      info.append(orderBadge, nameSpan);

      const actions = document.createElement('div');
      actions.className = 'section-row__actions';

      const btnUp = document.createElement('button');
      btnUp.type = 'button';
      btnUp.className = 'icon-btn';
      btnUp.title = 'Subir sección';
      btnUp.setAttribute('aria-label', `Subir ${sec.name}`);
      btnUp.textContent = '↑';
      btnUp.disabled = idx === 0;
      btnUp.addEventListener('click', () => moveSection(idx, -1));

      const btnDown = document.createElement('button');
      btnDown.type = 'button';
      btnDown.className = 'icon-btn';
      btnDown.title = 'Bajar sección';
      btnDown.setAttribute('aria-label', `Bajar ${sec.name}`);
      btnDown.textContent = '↓';
      btnDown.disabled = idx === sections.length - 1;
      btnDown.addEventListener('click', () => moveSection(idx, 1));

      const btnRename = document.createElement('button');
      btnRename.type = 'button';
      btnRename.className = 'icon-btn';
      btnRename.title = 'Renombrar sección';
      btnRename.setAttribute('aria-label', `Renombrar ${sec.name}`);
      btnRename.textContent = '✎';
      btnRename.addEventListener('click', () => renameSection(sec));

      const btnDelete = document.createElement('button');
      btnDelete.type = 'button';
      btnDelete.className = 'icon-btn icon-btn--danger';
      btnDelete.title = 'Eliminar sección';
      btnDelete.setAttribute('aria-label', `Eliminar ${sec.name}`);
      btnDelete.textContent = '🗑';
      btnDelete.addEventListener('click', () => deleteSection(sec));

      actions.append(btnUp, btnDown, btnRename, btnDelete);
      row.append(info, actions);
      sectionsListEl.appendChild(row);
    });

    renderSectionFilters();
  }

  function renderSectionFilters() {
    productsSectionFilters.innerHTML = '';
    const pills = [
      { id: 'all', label: `Todos (${products.length})` },
      ...sections.map((s) => ({
        id: s.id,
        label: `${s.name} (${products.filter((p) => p.section_id === s.id).length})`,
      })),
    ];

    if (
      selectedSectionFilter !== 'all' &&
      !sections.some((s) => s.id === selectedSectionFilter)
    ) {
      selectedSectionFilter = 'all';
    }

    for (const pill of pills) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-pill${selectedSectionFilter === pill.id ? ' is-active' : ''}`;
      btn.textContent = pill.label;
      btn.addEventListener('click', () => {
        selectedSectionFilter = pill.id;
        renderSectionFilters();
        renderProducts();
      });
      productsSectionFilters.appendChild(btn);
    }
  }

  async function moveSection(index, direction) {
    if (!currentStore) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sections.length) return;

    const reordered = [...sections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    sections = reordered;
    renderSections();

    try {
      const res = await fetch('/api/catalog/sections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: currentStore.id,
          ordered_ids: sections.map((s) => s.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el orden.');
      sections = data.sections;
      renderSections();
    } catch (err) {
      showToast(err.message, 'error');
      await reloadAll();
    }
  }

  async function renameSection(sec) {
    const nextName = window.prompt('Nuevo nombre para la sección:', sec.name);
    if (nextName === null) return;
    const trimmed = nextName.trim();
    if (!trimmed || trimmed === sec.name) return;

    try {
      const res = await fetch('/api/catalog/sections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: currentStore.id,
          id: sec.id,
          name: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo renombrar la sección.');
      sections = sections.map((s) => (s.id === sec.id ? data.section : s));
      renderSections();
      renderProducts();
      renderCombos();
      showToast('Sección renombrada.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function deleteSection(sec) {
    const ok = window.confirm(
      `¿Eliminar la sección "${sec.name}"? Los productos y combos asociados permanecerán en tu catálogo sin sección.`
    );
    if (!ok) return;

    try {
      const res = await fetch(
        `/api/catalog/sections?store_id=${encodeURIComponent(currentStore.id)}&id=${encodeURIComponent(sec.id)}`,
        { method: 'DELETE', credentials: 'same-origin' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar la sección.');
      sections = sections.filter((s) => s.id !== sec.id);
      products = products.map((p) => (p.section_id === sec.id ? { ...p, section_id: null } : p));
      combos = combos.map((c) => (c.section_id === sec.id ? { ...c, section_id: null } : c));
      renderSections();
      renderProducts();
      renderCombos();
      showToast('Sección eliminada.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  formAddSection.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentStore) return;
    const name = newSectionInput.value.trim();
    if (!name) {
      newSectionInput.focus();
      return;
    }

    btnAddSection.disabled = true;
    try {
      const res = await fetch('/api/catalog/sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ store_id: currentStore.id, name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la sección.');

      sections.push(data.section);
      newSectionInput.value = '';
      renderSections();
      showToast(`Sección "${data.section.name}" creada.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btnAddSection.disabled = false;
    }
  });

  // ========================================================
  // RENDER: PRODUCTOS + CUOTA + STEPPER RAPIDO DE STOCK
  // ========================================================
  function renderQuota() {
    activeCount = products.filter((p) => p.is_active).length;
    productsQuotaText.textContent = `${activeCount} / ${maxProducts} productos`;
    const pct = Math.min(100, Math.round((activeCount / Math.max(1, maxProducts)) * 100));
    productsQuotaFill.style.width = `${pct}%`;
    productsQuotaFill.classList.toggle('is-full', activeCount >= maxProducts);
  }

  function renderProducts() {
    renderQuota();
    updateCatalogTabCounts();
    if (typeof onProductsCountChanged === 'function') {
      onProductsCountChanged(products.length);
    }
    productsListEl.innerHTML = '';

    const filtered =
      selectedSectionFilter === 'all'
        ? products
        : products.filter((p) => p.section_id === selectedSectionFilter);

    if (filtered.length === 0) {
      productsListEl.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;">No hay productos en esta vista todavía. Toca <strong>+ Nuevo producto</strong> para crear el primero.</div>';
      return;
    }

    const secMap = getSectionsMap();

    for (const prod of filtered) {
      const card = document.createElement('article');
      card.className = `item-card${prod.is_active ? '' : ' is-inactive'}`;

      const top = document.createElement('div');
      top.className = 'item-card__top';

      const thumb = document.createElement('div');
      thumb.className = 'item-thumb';
      if (prod.image_url) {
        const img = document.createElement('img');
        img.src = prod.image_url;
        img.alt = prod.name;
        img.loading = 'lazy';
        thumb.appendChild(img);
      } else {
        thumb.textContent = '🛍️';
      }

      const body = document.createElement('div');
      body.className = 'item-card__body';

      const title = document.createElement('h3');
      title.className = 'item-card__title';
      title.textContent = prod.name;

      const price = document.createElement('p');
      price.className = 'item-card__price';
      price.textContent = formatCOP(prod.price_cop);

      const tags = document.createElement('div');
      tags.className = 'item-card__tags';

      const secName = prod.section_id ? secMap.get(prod.section_id)?.name : null;
      if (secName) {
        const secTag = document.createElement('span');
        secTag.className = 'mini-tag';
        secTag.textContent = secName;
        tags.appendChild(secTag);
      }

      const statusTag = document.createElement('span');
      statusTag.className = `mini-tag ${prod.is_active ? 'mini-tag--ok' : 'mini-tag--warn'}`;
      statusTag.textContent = prod.is_active ? 'Activo' : 'Pausado';
      tags.appendChild(statusTag);

      if (prod.description && prod.description.trim()) {
        const desc = document.createElement('p');
        desc.className = 'item-card__desc';
        desc.textContent = prod.description.trim();
        body.append(title, desc, price, tags);
      } else {
        body.append(title, price, tags);
      }
      top.append(thumb, body);

      // Footer con ajuste rápido de stock (- / +) y acciones
      const footer = document.createElement('div');
      footer.className = 'item-card__footer';

      const stepper = document.createElement('div');
      stepper.className = 'stock-stepper';

      const btnMinus = document.createElement('button');
      btnMinus.type = 'button';
      btnMinus.className = 'stock-stepper__btn';
      btnMinus.textContent = '−';
      btnMinus.setAttribute('aria-label', `Restar 1 al stock de ${prod.name}`);
      btnMinus.disabled = prod.stock_qty <= 0;

      const stockVal = document.createElement('span');
      stockVal.className = `stock-stepper__val${prod.stock_qty <= 0 ? ' is-zero' : ''}`;
      stockVal.textContent = `${prod.stock_qty} uds`;

      const btnPlus = document.createElement('button');
      btnPlus.type = 'button';
      btnPlus.className = 'stock-stepper__btn';
      btnPlus.textContent = '+';
      btnPlus.setAttribute('aria-label', `Sumar 1 al stock de ${prod.name}`);

      btnMinus.addEventListener('click', () => adjustProductStock(prod, -1, btnMinus, btnPlus));
      btnPlus.addEventListener('click', () => adjustProductStock(prod, 1, btnMinus, btnPlus));

      stepper.append(btnMinus, stockVal, btnPlus);

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '6px';

      const btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.className = 'btn btn--secondary btn--sm';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => openProductModal(prod));

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'icon-btn icon-btn--danger';
      btnDel.title = 'Eliminar producto';
      btnDel.setAttribute('aria-label', `Eliminar ${prod.name}`);
      btnDel.textContent = '🗑';
      btnDel.addEventListener('click', () => deleteProduct(prod));

      actions.append(btnEdit, btnDel);
      footer.append(stepper, actions);

      card.append(top, footer);
      productsListEl.appendChild(card);
    }
  }

  async function adjustProductStock(prod, delta, btnMinus, btnPlus) {
    if (!currentStore) return;
    btnMinus.disabled = true;
    btnPlus.disabled = true;

    try {
      const res = await fetch('/api/catalog/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: currentStore.id,
          id: prod.id,
          delta,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo ajustar el stock.');

      products = products.map((p) => (p.id === prod.id ? data.product : p));
      renderProducts();
      renderCombos(); // Recalcula el stock máximo real de los combos en pantalla
    } catch (err) {
      showToast(err.message, 'error');
      btnMinus.disabled = prod.stock_qty <= 0;
      btnPlus.disabled = false;
    }
  }

  async function deleteProduct(prod) {
    const ok = window.confirm(
      `¿Eliminar "${prod.name}"? También se borrará su foto en Vercel Blob y se quitará de los combos donde participe.`
    );
    if (!ok) return;

    try {
      const res = await fetch(
        `/api/catalog/products?store_id=${encodeURIComponent(currentStore.id)}&id=${encodeURIComponent(prod.id)}`,
        { method: 'DELETE', credentials: 'same-origin' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar el producto.');

      products = products.filter((p) => p.id !== prod.id);
      combos = combos.map((c) => ({
        ...c,
        eligible_products: (c.eligible_products || []).filter((e) => e.product_id !== prod.id),
      }));
      renderSectionFilters();
      renderProducts();
      renderCombos();
      showToast('Producto eliminado.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ========================================================
  // MODAL PRODUCTO (CON processProductImage 600x600 WebP)
  // ========================================================
  function updateProductPricePreview() {
    const raw = prodPriceInput.value.trim();
    const num = Number(raw);
    if (raw === '' || !Number.isFinite(num) || num <= 0) {
      prodPricePreview.textContent = '';
      prodPricePreview.classList.add('hidden');
      return;
    }
    prodPricePreview.textContent = `${formatCOP(num)} COP`;
    prodPricePreview.classList.remove('hidden');
  }

  function updateProductDescCount() {
    if (!prodDescInput || !prodDescCount) return;
    prodDescCount.textContent = `${prodDescInput.value.length} / 180`;
  }

  function openProductModal(prod = null) {
    editingProduct = prod;
    prodRawFile = null;
    prodProcessedDataUrl = null;
    prodClearedExistingImg = false;
    productFormError.classList.add('hidden');
    formProduct.reset();
    prodImageInput.value = '';
    prodRemoveBgCheckbox.checked = false;

    populateSectionSelect(prodSectionSelect, prod?.section_id || '');

    if (prod) {
      modalProductTitle.textContent = 'Editar producto';
      prodNameInput.value = prod.name;
      if (prodDescInput) prodDescInput.value = prod.description || '';
      prodPriceInput.value = String(prod.price_cop);
      prodStockInput.value = String(prod.stock_qty);
      prodActiveCheckbox.checked = Boolean(prod.is_active);

      if (prod.image_url) {
        prodImagePreview.src = prod.image_url;
        prodImageBadge.textContent = 'Foto guardada';
        prodImageWorkspace.classList.remove('hidden');
        prodRemoveBgRow.classList.add('hidden');
      } else {
        prodImageWorkspace.classList.add('hidden');
      }
    } else {
      modalProductTitle.textContent = 'Nuevo producto';
      if (prodDescInput) prodDescInput.value = '';
      prodStockInput.value = '';
      prodActiveCheckbox.checked = true;
      prodImageWorkspace.classList.add('hidden');
    }

    updateProductPricePreview();
    updateProductDescCount();
    modalProduct.classList.remove('hidden');
    formProduct.scrollTop = 0;
  }

  function closeProductModal() {
    modalProduct.classList.add('hidden');
  }

  async function runProductImagePreview() {
    if (!prodRawFile) return;
    prodImageBadge.textContent = 'Procesando...';
    try {
      const processed = await processProductImage(prodRawFile, {
        removeBg: prodRemoveBgCheckbox.checked,
      });
      prodProcessedDataUrl = processed.dataUrl;
      prodClearedExistingImg = false;
      prodImagePreview.src = processed.dataUrl;
      prodImageBadge.textContent = `${Math.max(1, Math.round(processed.size / 1024))} KB · ${processed.width}×${processed.height} WebP`;
      prodImageWorkspace.classList.remove('hidden');
      prodRemoveBgRow.classList.remove('hidden');
    } catch (err) {
      showToast(err.message || 'No se pudo procesar la foto.', 'error');
    }
  }

  prodImageInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    prodRawFile = file;
    runProductImagePreview();
  });

  prodRemoveBgCheckbox.addEventListener('change', () => {
    runProductImagePreview();
  });

  btnProdClearImg.addEventListener('click', () => {
    prodRawFile = null;
    prodProcessedDataUrl = null;
    prodClearedExistingImg = true;
    prodImageInput.value = '';
    prodImageWorkspace.classList.add('hidden');
  });

  prodPriceInput.addEventListener('input', updateProductPricePreview);
  if (prodDescInput) prodDescInput.addEventListener('input', updateProductDescCount);
  btnOpenProductModal.addEventListener('click', () => openProductModal(null));
  btnCloseProductModal.addEventListener('click', closeProductModal);
  modalProduct.addEventListener('click', (e) => {
    if (e.target === modalProduct) closeProductModal();
  });

  formProduct.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentStore) return;
    productFormError.classList.add('hidden');

    const name = prodNameInput.value.trim();
    const description = prodDescInput ? prodDescInput.value.trim().slice(0, 180) : '';
    const rawPrice = prodPriceInput.value.trim();
    const priceCop = rawPrice === '' ? NaN : Math.round(Number(rawPrice));
    const rawStock = prodStockInput.value.trim();
    const stockQty = rawStock === '' ? 0 : Math.round(Number(rawStock));

    if (name.length < 2) {
      productFormError.textContent = 'Ingresa un nombre válido (mínimo 2 caracteres).';
      productFormError.classList.remove('hidden');
      formProduct.scrollTop = 0;
      return;
    }
    if (!Number.isFinite(priceCop) || priceCop < 0) {
      productFormError.textContent = 'Ingresa un precio válido en COP.';
      productFormError.classList.remove('hidden');
      formProduct.scrollTop = 0;
      return;
    }
    if (!Number.isFinite(stockQty) || stockQty < 0) {
      productFormError.textContent = 'El inventario debe ser un número mayor o igual a 0.';
      productFormError.classList.remove('hidden');
      formProduct.scrollTop = 0;
      return;
    }

    btnSaveProduct.disabled = true;
    const origText = btnSaveProduct.textContent;
    btnSaveProduct.textContent = 'Guardando producto...';

    try {
      let finalImageUrl = prodClearedExistingImg ? '' : editingProduct?.image_url || '';

      if (prodProcessedDataUrl) {
        btnSaveProduct.textContent = 'Subiendo foto WebP...';
        finalImageUrl = await uploadWebpToBlob({
          dataUrl: prodProcessedDataUrl,
          folder: 'products',
          filename: `${name.slice(0, 24)}.webp`,
          oldUrl: editingProduct?.image_url || null,
        });
      }

      const payload = {
        store_id: currentStore.id,
        name,
        description,
        section_id: prodSectionSelect.value || null,
        price_cop: priceCop,
        stock_qty: Math.max(0, stockQty || 0),
        image_url: finalImageUrl,
        is_active: prodActiveCheckbox.checked,
      };
      if (editingProduct) payload.id = editingProduct.id;

      const res = await fetch('/api/catalog/products', {
        method: editingProduct ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        productFormError.textContent = data.error || 'No se pudo guardar el producto.';
        productFormError.classList.remove('hidden');
        return;
      }

      if (editingProduct) {
        products = products.map((p) => (p.id === data.product.id ? data.product : p));
      } else {
        products.unshift(data.product);
      }

      closeProductModal();
      renderSectionFilters();
      renderProducts();
      renderCombos();
      showToast(
        editingProduct ? 'Producto actualizado.' : 'Producto creado en tu catálogo.',
        'success'
      );
    } catch (err) {
      productFormError.textContent = err.message || 'Error al guardar el producto.';
      productFormError.classList.remove('hidden');
    } finally {
      btnSaveProduct.disabled = false;
      btnSaveProduct.textContent = origText;
    }
  });

  // ========================================================
  // RENDER: COMBOS ARMABLES + STOCK REAL AUTOMÁTICO
  // ========================================================
  function renderCombos() {
    updateCatalogTabCounts();
    combosListEl.innerHTML = '';

    if (combos.length === 0) {
      combosListEl.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;">Aún no tienes combos armables. Crea kits o paquetes donde tus clientes elijan sus productos favoritos.</div>';
      return;
    }

    const secMap = getSectionsMap();
    const prodMap = getProductsMap();

    for (const combo of combos) {
      const card = document.createElement('article');
      card.className = `item-card${combo.is_active ? '' : ' is-inactive'}`;

      const top = document.createElement('div');
      top.className = 'item-card__top';

      const thumb = document.createElement('div');
      thumb.className = 'item-thumb';
      if (combo.image_url) {
        const img = document.createElement('img');
        img.src = combo.image_url;
        img.alt = combo.name;
        img.loading = 'lazy';
        thumb.appendChild(img);
      } else {
        thumb.textContent = '🎁';
      }

      const body = document.createElement('div');
      body.className = 'item-card__body';

      const title = document.createElement('h3');
      title.className = 'item-card__title';
      title.textContent = combo.name;

      const isDynamic = combo.pricing_mode === 'dynamic';
      let displayPriceLabel = `${formatCOP(combo.base_price_cop)} (precio fijo)`;

      if (isDynamic) {
        const pickCount = Math.max(1, Number(combo.pick_count) || 1);
        const pool = [];
        for (const item of combo.eligible_products || []) {
          const liveProd = prodMap.get(item.product_id);
          const unitPrice = Number(liveProd?.price_cop ?? item.price_cop) || 0;
          const units = Math.max(0, Number(liveProd?.stock_qty ?? item.stock_qty) || 0);
          for (let k = 0; k < Math.min(units, pickCount); k += 1) {
            pool.push(unitPrice);
          }
        }
        pool.sort((a, b) => a - b);
        const cheapestSum =
          pool.length >= pickCount
            ? pool.slice(0, pickCount).reduce((a, b) => a + b, 0)
            : (combo.eligible_products || [])
                .map((i) => Number(prodMap.get(i.product_id)?.price_cop ?? i.price_cop) || 0)
                .sort((a, b) => a - b)
                .slice(0, 1)
                .reduce((a, b) => a + b * pickCount, 0);
        const grossMin = (Number(combo.base_price_cop) || 0) + cheapestSum;
        const pct = Math.min(100, Math.max(0, Math.round(Number(combo.discount_pct) || 0)));
        const minDynamic = Math.max(0, grossMin - Math.round(grossMin * (pct / 100)));
        displayPriceLabel = `Desde ${formatCOP(minDynamic)}`;
      }

      const price = document.createElement('p');
      price.className = 'item-card__price';
      price.textContent = displayPriceLabel;

      const tags = document.createElement('div');
      tags.className = 'item-card__tags';

      const modeTag = document.createElement('span');
      modeTag.className = 'mini-tag';
      modeTag.textContent = isDynamic ? 'Suma dinámica' : 'Precio fijo';
      tags.appendChild(modeTag);

      const discountPct = Math.min(100, Math.max(0, Math.round(Number(combo.discount_pct) || 0)));
      if (isDynamic && discountPct > 0) {
        const discTag = document.createElement('span');
        discTag.className = 'mini-tag mini-tag--ok';
        discTag.textContent = `-${discountPct}%`;
        tags.appendChild(discTag);
      }

      const pickTag = document.createElement('span');
      pickTag.className = 'mini-tag';
      pickTag.textContent = `Elige ${combo.pick_count}`;
      tags.appendChild(pickTag);

      const secName = combo.section_id ? secMap.get(combo.section_id)?.name : null;
      if (secName) {
        const secTag = document.createElement('span');
        secTag.className = 'mini-tag';
        secTag.textContent = secName;
        tags.appendChild(secTag);
      }

      const stockInfo = calculateComboRealStock(combo, prodMap);
      const stockTag = document.createElement('span');
      stockTag.className = `mini-tag ${stockInfo.realStock > 0 ? 'mini-tag--ok' : 'mini-tag--warn'}`;
      stockTag.textContent = `Stock real: ${stockInfo.realStock} ${stockInfo.realStock === 1 ? 'combo' : 'combos'}`;
      tags.appendChild(stockTag);

      body.append(title, price, tags);
      top.append(thumb, body);

      // Caja de detalle de ítems fijos, desglose de stock y productos elegibles
      const metaBox = document.createElement('div');
      metaBox.className = 'combo-meta-box';

      if (combo.fixed_items_text) {
        const fixedP = document.createElement('div');
        fixedP.innerHTML = `<strong>Incluye:</strong> `;
        fixedP.append(document.createTextNode(combo.fixed_items_text));
        metaBox.appendChild(fixedP);
      }

      const stockExplain = document.createElement('div');
      stockExplain.style.color = 'var(--ink-muted)';
      stockExplain.textContent =
        stockInfo.packageLimit !== null
          ? `Capacidad: mín(${stockInfo.packageLimit} empaques, ${stockInfo.byProducts} por ${stockInfo.totalProductUnits} uds en productos)`
          : `Capacidad: ${stockInfo.byProducts} combos (${stockInfo.totalProductUnits} uds totales en productos elegibles)`;
      metaBox.appendChild(stockExplain);

      const eligibleWrap = document.createElement('div');
      eligibleWrap.className = 'combo-flavors-list';
      for (const item of combo.eligible_products || []) {
        const liveProd = prodMap.get(item.product_id);
        const label = liveProd?.name || item.product_name || 'Producto';
        const refPrice = Number(liveProd?.price_cop ?? item.price_cop) || 0;
        const pill = document.createElement('span');
        pill.className = 'mini-tag';
        pill.textContent = `${label} (${formatCOP(refPrice)})`;
        eligibleWrap.appendChild(pill);
      }
      metaBox.appendChild(eligibleWrap);

      const footer = document.createElement('div');
      footer.className = 'item-card__footer';

      const statusLabel = document.createElement('span');
      statusLabel.className = 'field__hint';
      statusLabel.textContent = combo.is_active ? 'Visible en catálogo' : 'Pausado';

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '6px';

      const btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.className = 'btn btn--secondary btn--sm';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => openComboModal(combo));

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'icon-btn icon-btn--danger';
      btnDel.title = 'Eliminar combo';
      btnDel.setAttribute('aria-label', `Eliminar ${combo.name}`);
      btnDel.textContent = '🗑';
      btnDel.addEventListener('click', () => deleteCombo(combo));

      actions.append(btnEdit, btnDel);
      footer.append(statusLabel, actions);

      card.append(top, metaBox, footer);
      combosListEl.appendChild(card);
    }
  }

  async function deleteCombo(combo) {
    const ok = window.confirm(`¿Eliminar el combo "${combo.name}"?`);
    if (!ok) return;

    try {
      const res = await fetch(
        `/api/catalog/combos?store_id=${encodeURIComponent(currentStore.id)}&id=${encodeURIComponent(combo.id)}`,
        { method: 'DELETE', credentials: 'same-origin' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar el combo.');

      combos = combos.filter((c) => c.id !== combo.id);
      renderCombos();
      showToast('Combo eliminado.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ========================================================
  // MODAL COMBO ARMABLE (PRODUCTOS ELEGIBLES + STOCK EN VIVO)
  // ========================================================
  function isDynamicModeSelected() {
    return comboPricingModeSelect?.value === 'dynamic';
  }

  function updateComboPricingModeUI() {
    const isDynamic = isDynamicModeSelected();
    comboBasePriceLabel.textContent = isDynamic
      ? 'Costo de empaque / ítems fijos (puede ser $0)'
      : 'Precio base del combo (COP)';
    comboBasePriceInput.placeholder = isDynamic ? 'Ej. 0' : 'Ej. 45000';
    comboDiscountWrap.classList.toggle('hidden', !isDynamic);

    if (comboEligibleLabel) {
      comboEligibleLabel.textContent = 'Productos elegibles';
    }
    if (comboEligibleHint) {
      comboEligibleHint.textContent = isDynamic
        ? 'Marca los productos que tus clientes pueden incluir (se usa su precio configurado en Catálogo).'
        : 'Marca los productos que tus clientes pueden elegir al armar este combo.';
    }

    updateComboPricePreview();
  }

  function readEligibleSelectionFromModal() {
    const selected = [];
    const rows = comboEligibleListEl.querySelectorAll('.eligible-row');
    for (const row of rows) {
      const checkbox = row.querySelector('input[type="checkbox"]');
      if (checkbox?.checked) {
        selected.push({
          product_id: checkbox.value,
          surcharge_cop: 0,
        });
      }
    }
    return selected;
  }

  function updateComboLiveStockBanner() {
    const pickCount = Math.max(1, Math.round(Number(comboPickCountInput.value) || 1));
    const rawLimit = comboPackageLimitInput.value.trim();
    const packageLimit = rawLimit === '' ? null : Math.max(0, Math.round(Number(rawLimit) || 0));
    const eligible = readEligibleSelectionFromModal();

    const info = calculateComboRealStock(
      {
        pick_count: pickCount,
        package_stock_limit: packageLimit,
        eligible_products: eligible,
      },
      getProductsMap()
    );

    if (eligible.length === 0) {
      comboLiveStockEl.textContent = 'Marca al menos un producto elegible para calcular el stock real.';
      return;
    }

    const detail =
      info.packageLimit !== null
        ? `mínimo entre ${info.packageLimit} empaques y ${info.byProducts} por inventario de productos (${info.totalProductUnits} uds ÷ ${pickCount})`
        : `${info.totalProductUnits} uds en productos seleccionados ÷ ${pickCount}`;
    comboLiveStockEl.textContent = `Stock máximo real calculado: ${info.realStock} combos (${detail}).`;
  }

  function renderEligibleProductsChecklist(preselected = []) {
    comboEligibleListEl.innerHTML = '';
    const preSet = new Set(preselected.map((e) => e.product_id));

    if (products.length === 0) {
      comboEligibleListEl.innerHTML =
        '<div class="empty-state">Primero crea al menos un producto individual para poder armar combos.</div>';
      return;
    }

    for (const prod of products) {
      const checked = preSet.has(prod.id);

      const row = document.createElement('label');
      row.className = `eligible-row${checked ? ' is-checked' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = prod.id;
      cb.checked = checked;

      const meta = document.createElement('span');
      meta.className = 'eligible-row__meta';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'eligible-row__name';
      nameSpan.textContent = `${prod.name} (${formatCOP(prod.price_cop)})`;
      const stockSpan = document.createElement('span');
      stockSpan.className = 'eligible-row__stock';
      stockSpan.textContent = `${prod.stock_qty} ${prod.stock_qty === 1 ? 'unidad' : 'unidades'}${prod.is_active ? '' : ' · Pausado'}`;
      meta.append(nameSpan, stockSpan);

      cb.addEventListener('change', () => {
        row.classList.toggle('is-checked', cb.checked);
        updateComboLiveStockBanner();
      });

      row.append(cb, meta);
      comboEligibleListEl.appendChild(row);
    }
  }

  function updateComboPricePreview() {
    const raw = comboBasePriceInput.value.trim();
    const num = Number(raw);
    if (raw === '' || !Number.isFinite(num) || num <= 0) {
      comboPricePreview.textContent = '';
      comboPricePreview.classList.add('hidden');
      return;
    }
    comboPricePreview.textContent = `${formatCOP(num)} COP`;
    comboPricePreview.classList.remove('hidden');
  }

  function openComboModal(combo = null) {
    if (products.length === 0) {
      showToast('Primero crea al menos un producto para armar tu primer combo.', 'error');
      return;
    }

    editingCombo = combo;
    comboRawFile = null;
    comboProcessedDataUrl = null;
    comboClearedExistingImg = false;
    comboFormError.classList.add('hidden');
    formCombo.reset();
    comboImageInput.value = '';
    comboRemoveBgCheckbox.checked = false;

    populateSectionSelect(comboSectionSelect, combo?.section_id || '');

    if (combo) {
      modalComboTitle.textContent = 'Editar combo armable';
      comboNameInput.value = combo.name;
      comboPricingModeSelect.value = combo.pricing_mode === 'dynamic' ? 'dynamic' : 'fixed';
      comboBasePriceInput.value = String(combo.base_price_cop ?? 0);
      comboDiscountPctInput.value = String(combo.discount_pct ?? 0);
      comboPickCountInput.value = String(combo.pick_count);
      comboFixedItemsInput.value = combo.fixed_items_text || '';
      comboPackageLimitInput.value =
        combo.package_stock_limit !== null && combo.package_stock_limit !== undefined
          ? String(combo.package_stock_limit)
          : '';
      comboActiveCheckbox.checked = Boolean(combo.is_active);
      renderEligibleProductsChecklist(combo.eligible_products || []);

      if (comboAdvancedDetails) {
        const hasAdvanced = Boolean(
          (combo.fixed_items_text && combo.fixed_items_text.trim()) ||
            (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined)
        );
        comboAdvancedDetails.open = hasAdvanced;
      }

      if (combo.image_url) {
        comboImagePreview.src = combo.image_url;
        comboImageBadge.textContent = 'Foto guardada';
        comboImageWorkspace.classList.remove('hidden');
        comboRemoveBgRow.classList.add('hidden');
      } else {
        comboImageWorkspace.classList.add('hidden');
      }
    } else {
      modalComboTitle.textContent = 'Nuevo combo armable';
      comboPricingModeSelect.value = 'fixed';
      comboBasePriceInput.value = '';
      comboDiscountPctInput.value = '0';
      comboPickCountInput.value = '3';
      comboActiveCheckbox.checked = true;
      if (comboAdvancedDetails) comboAdvancedDetails.open = false;
      renderEligibleProductsChecklist([]);
      comboImageWorkspace.classList.add('hidden');
    }

    updateComboPricingModeUI();
    updateComboLiveStockBanner();
    modalCombo.classList.remove('hidden');
    formCombo.scrollTop = 0;
  }

  function closeComboModal() {
    modalCombo.classList.add('hidden');
  }

  async function runComboImagePreview() {
    if (!comboRawFile) return;
    comboImageBadge.textContent = 'Procesando...';
    try {
      const processed = await processProductImage(comboRawFile, {
        removeBg: comboRemoveBgCheckbox.checked,
      });
      comboProcessedDataUrl = processed.dataUrl;
      comboClearedExistingImg = false;
      comboImagePreview.src = processed.dataUrl;
      comboImageBadge.textContent = `${Math.max(1, Math.round(processed.size / 1024))} KB · ${processed.width}×${processed.height} WebP`;
      comboImageWorkspace.classList.remove('hidden');
      comboRemoveBgRow.classList.remove('hidden');
    } catch (err) {
      showToast(err.message || 'No se pudo procesar la foto del combo.', 'error');
    }
  }

  comboImageInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    comboRawFile = file;
    runComboImagePreview();
  });

  comboRemoveBgCheckbox.addEventListener('change', () => {
    runComboImagePreview();
  });

  btnComboClearImg.addEventListener('click', () => {
    comboRawFile = null;
    comboProcessedDataUrl = null;
    comboClearedExistingImg = true;
    comboImageInput.value = '';
    comboImageWorkspace.classList.add('hidden');
  });

  comboPricingModeSelect.addEventListener('change', updateComboPricingModeUI);
  comboBasePriceInput.addEventListener('input', updateComboPricePreview);
  comboPickCountInput.addEventListener('input', updateComboLiveStockBanner);
  comboPackageLimitInput.addEventListener('input', updateComboLiveStockBanner);
  btnOpenComboModal.addEventListener('click', () => openComboModal(null));
  btnCloseComboModal.addEventListener('click', closeComboModal);
  modalCombo.addEventListener('click', (e) => {
    if (e.target === modalCombo) closeComboModal();
  });

  formCombo.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentStore) return;
    comboFormError.classList.add('hidden');

    const name = comboNameInput.value.trim();
    const pricingMode = isDynamicModeSelected() ? 'dynamic' : 'fixed';
    const rawBase = comboBasePriceInput.value.trim();
    const basePrice = rawBase === '' && pricingMode === 'dynamic' ? 0 : Math.round(Number(rawBase));
    const discountPct =
      pricingMode === 'dynamic'
        ? Math.round(Number(comboDiscountPctInput.value || 0))
        : 0;
    const pickCount = Math.round(Number(comboPickCountInput.value));
    const rawLimit = comboPackageLimitInput.value.trim();
    const packageLimit = rawLimit === '' ? null : Math.round(Number(rawLimit));
    const eligibleProducts = readEligibleSelectionFromModal();

    if (name.length < 2) {
      comboFormError.textContent = 'Ingresa un nombre válido para el combo.';
      comboFormError.classList.remove('hidden');
      return;
    }
    if (!Number.isFinite(basePrice) || basePrice < 0) {
      comboFormError.textContent = 'Ingresa un precio base / costo de empaque válido en COP.';
      comboFormError.classList.remove('hidden');
      return;
    }
    if (pricingMode === 'dynamic' && (!Number.isInteger(discountPct) || discountPct < 0 || discountPct > 100)) {
      comboFormError.textContent = 'El descuento del kit (%) debe ser un número entero entre 0 y 100.';
      comboFormError.classList.remove('hidden');
      return;
    }
    if (!Number.isFinite(pickCount) || pickCount < 1) {
      comboFormError.textContent = 'La cantidad a elegir debe ser al menos 1.';
      comboFormError.classList.remove('hidden');
      return;
    }
    if (eligibleProducts.length === 0) {
      comboFormError.textContent = 'Selecciona al menos un producto elegible para armar el combo.';
      comboFormError.classList.remove('hidden');
      return;
    }

    btnSaveCombo.disabled = true;
    const origText = btnSaveCombo.textContent;
    btnSaveCombo.textContent = 'Guardando combo...';

    try {
      let finalImageUrl = comboClearedExistingImg ? '' : editingCombo?.image_url || '';

      if (comboProcessedDataUrl) {
        btnSaveCombo.textContent = 'Subiendo foto WebP...';
        finalImageUrl = await uploadWebpToBlob({
          dataUrl: comboProcessedDataUrl,
          folder: 'combos',
          filename: `${name.slice(0, 24)}.webp`,
          oldUrl: editingCombo?.image_url || null,
        });
      }

      const payload = {
        store_id: currentStore.id,
        name,
        section_id: comboSectionSelect.value || null,
        pricing_mode: pricingMode,
        base_price_cop: basePrice,
        discount_pct: discountPct,
        pick_count: pickCount,
        fixed_items_text: comboFixedItemsInput.value.trim(),
        package_stock_limit: packageLimit,
        image_url: finalImageUrl,
        is_active: comboActiveCheckbox.checked,
        eligible_products: eligibleProducts,
      };
      if (editingCombo) payload.id = editingCombo.id;

      const res = await fetch('/api/catalog/combos', {
        method: editingCombo ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        comboFormError.textContent = data.error || 'No se pudo guardar el combo.';
        comboFormError.classList.remove('hidden');
        return;
      }

      if (editingCombo) {
        combos = combos.map((c) => (c.id === data.combo.id ? data.combo : c));
      } else {
        combos.unshift(data.combo);
      }

      closeComboModal();
      renderCombos();
      showToast(
        editingCombo ? 'Combo actualizado.' : 'Combo armable creado correctamente.',
        'success'
      );
    } catch (err) {
      comboFormError.textContent = err.message || 'Error al guardar el combo.';
      comboFormError.classList.remove('hidden');
    } finally {
      btnSaveCombo.disabled = false;
      btnSaveCombo.textContent = origText;
    }
  });

  // Cerrar modales con Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeProductModal();
      closeComboModal();
    }
  });

  // ========================================================
  // CARGA DE CATÁLOGO POR TIENDA
  // ========================================================
  async function reloadAll() {
    if (!currentStore) return;
    const qs = `store_id=${encodeURIComponent(currentStore.id)}`;

    sectionsListEl.innerHTML = '<div class="empty-state">Cargando secciones...</div>';
    productsListEl.innerHTML =
      '<div class="empty-state" style="grid-column: 1 / -1;">Cargando productos...</div>';
    combosListEl.innerHTML =
      '<div class="empty-state" style="grid-column: 1 / -1;">Cargando combos...</div>';

    showGlobalLoader('Cargando catálogo...');
    try {
      const [secRes, prodRes, comboRes] = await Promise.all([
        fetch(`/api/catalog/sections?${qs}`, { credentials: 'same-origin' }),
        fetch(`/api/catalog/products?${qs}`, { credentials: 'same-origin' }),
        fetch(`/api/catalog/combos?${qs}`, { credentials: 'same-origin' }),
      ]);

      const [secData, prodData, comboData] = await Promise.all([
        secRes.json(),
        prodRes.json(),
        comboRes.json(),
      ]);

      if (!secRes.ok) throw new Error(secData.error || 'Error cargando secciones.');
      if (!prodRes.ok) throw new Error(prodData.error || 'Error cargando productos.');
      if (!comboRes.ok) throw new Error(comboData.error || 'Error cargando combos.');

      sections = secData.sections || [];
      products = prodData.products || [];
      maxProducts = prodData.max_products || currentStore.max_products || 30;
      combos = comboData.combos || [];

      renderSections();
      renderProducts();
      renderCombos();
    } catch (err) {
      showToast(err.message || 'No se pudo cargar el catálogo.', 'error');
    } finally {
      hideGlobalLoader();
    }
  }

  return {
    async loadStore(store) {
      currentStore = store;
      selectedSectionFilter = 'all';
      maxProducts = store.max_products || 30;
      await reloadAll();
    },
  };
}
