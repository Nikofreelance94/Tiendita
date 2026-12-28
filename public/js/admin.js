import { createBrandStudio } from './brandOnboarding.js';
import { createCatalogManager } from './adminCatalog.js';
import { createOrdersManager } from './adminOrders.js';
import { createAssistantManager } from './adminAssistant.js';
import { createGraphicsStudio } from './adminGraphics.js';
import { hydrateIcons } from './iconLoader.js';
import {
  hideGlobalLoader,
  showGlobalLoader,
  showSuccessFeedback,
} from './lottiePlayer.js';

const DEFAULT_PAYMENTS = ['Nequi', 'Daviplata', 'Efectivo contra entrega'];
const PUBLIC_HOST = 'tiendita.nikofreelance.app';
const PUBLIC_ORIGIN = `https://${PUBLIC_HOST}`;

// Mantener --vvh sincronizada con el alto visible real (teclado virtual en Android Chrome)
function syncVisualViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  if (h > 0) {
    document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
  }
}
syncVisualViewportHeight();
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncVisualViewportHeight);
  window.visualViewport.addEventListener('scroll', syncVisualViewportHeight);
}
window.addEventListener('resize', syncVisualViewportHeight);

// Referencias de header y vistas principales
const viewLoading = document.getElementById('view-loading');
const viewOnboarding = document.getElementById('view-onboarding');
const viewDashboard = document.getElementById('view-dashboard');
const bottomNav = document.getElementById('admin-bottom-nav');

const storeSwitcherWrap = document.getElementById('store-switcher-wrap');
const storeSelector = document.getElementById('store-selector');
const btnCopyStoreLink = document.getElementById('btn-copy-store-link');
const btnNewStore = document.getElementById('btn-new-store');
const btnCancelNewStore = document.getElementById('btn-cancel-new-store');
const btnViewStore = document.getElementById('btn-view-store');
const btnSuperadmin = document.getElementById('btn-superadmin');
const userEmailBadge = document.getElementById('user-email-badge');
const btnLogout = document.getElementById('btn-logout');

// Menú popover compacto del encabezado en móvil (<768px)
const btnMobileMenu = document.getElementById('btn-mobile-menu');
const mobileHeaderPopover = document.getElementById('mobile-header-popover');
const mobileMenuEmail = document.getElementById('mobile-menu-email');
const mobileBtnCopyLink = document.getElementById('mobile-btn-copy-link');
const mobileBtnViewStore = document.getElementById('mobile-btn-view-store');
const mobileBtnNewStore = document.getElementById('mobile-btn-new-store');
const mobileBtnSuperadmin = document.getElementById('mobile-btn-superadmin');
const mobileBtnLogout = document.getElementById('mobile-btn-logout');

// Puente de Identidad Visual hacia Catálogo
const brandEmptyCatalogBridge = document.getElementById('brand-empty-catalog-bridge');
const btnBrandGotoCatalogTop = document.getElementById('btn-brand-goto-catalog-top');
const btnBrandGotoCatalog = document.getElementById('btn-brand-goto-catalog');

// Navegación inferior (Pedidos / Catálogo / Marca / Gráficos)
const bottomNavButtons = Array.from(document.querySelectorAll('#admin-bottom-nav [data-nav]'));
const navViews = {
  orders: document.getElementById('nav-view-orders'),
  catalog: document.getElementById('nav-view-catalog'),
  brand: document.getElementById('nav-view-brand'),
  graphics: document.getElementById('nav-view-graphics'),
};

// Onboarding / Crear tienda
const onboardingTitle = document.getElementById('onboarding-title');
const onboardingSubtitle = document.getElementById('onboarding-subtitle');
const onboardingError = document.getElementById('onboarding-error');
const onboardingSubmitError = document.getElementById('onboarding-submit-error');
const formCreateStore = document.getElementById('form-create-store');
const createNameInput = document.getElementById('create-name');
const createSlugGroup = document.getElementById('create-slug-group');
const createSlugInput = document.getElementById('create-slug');
const createOriginPrefix = document.getElementById('create-origin-prefix');
const createUrlPreview = document.getElementById('create-url-preview');
const createUrlSlug = document.getElementById('create-url-slug');
const createWhatsappGroup = document.getElementById('create-whatsapp-group');
const createWhatsappInput = document.getElementById('create-whatsapp');
const createBannerInput = document.getElementById('create-banner');
const createPaymentsChips = document.getElementById('create-payments-chips');
const createPaymentInput = document.getElementById('create-payment-input');
const createPaymentAddBtn = document.getElementById('create-payment-add');
const btnSubmitCreateStore = document.getElementById('btn-submit-create-store');
const errCreateName = document.getElementById('err-create-name');
const errCreateSlug = document.getElementById('err-create-slug');
const errCreateWhatsapp = document.getElementById('err-create-whatsapp');
const errCreatePayments = document.getElementById('err-create-payments');

// Subpestañas dentro de Pedidos (Pedidos vs Asistente)
const ordersSubtabButtons = Array.from(
  document.querySelectorAll('#orders-subtabs [data-orders-tab]')
);
const ordersPanels = {
  orders: document.getElementById('orders-panel-inbox'),
  assistant: document.getElementById('orders-panel-assistant'),
};

function setActiveOrdersSubtab(tabKey) {
  if (!ordersPanels[tabKey]) return;
  for (const btn of ordersSubtabButtons) {
    const isSelected = btn.dataset.ordersTab === tabKey;
    btn.classList.toggle('is-active', isSelected);
    btn.setAttribute('aria-selected', String(isSelected));
  }
  for (const [key, panel] of Object.entries(ordersPanels)) {
    if (panel) panel.classList.toggle('hidden', key !== tabKey);
  }
}

for (const btn of ordersSubtabButtons) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.ordersTab;
    setActiveOrdersSubtab(key);
    if (key === 'assistant') {
      assistantManager.reload();
    }
  });
}

// Sub-secciones dentro de la pestaña Marca
const adminTabButtons = Array.from(document.querySelectorAll('.admin-tab'));
const sectionIdentity = document.getElementById('section-identity');
const sectionSettings = document.getElementById('section-settings');

// Formulario de edición de tienda
const settingsError = document.getElementById('settings-error');
const formEditStore = document.getElementById('form-edit-store');
const editNameInput = document.getElementById('edit-name');
const editSlugInput = document.getElementById('edit-slug');
const editOriginPrefix = document.getElementById('edit-origin-prefix');
const editWhatsappInput = document.getElementById('edit-whatsapp');
const editBannerInput = document.getElementById('edit-banner');
const editPaymentsChips = document.getElementById('edit-payments-chips');
const editPaymentInput = document.getElementById('edit-payment-input');
const editPaymentAddBtn = document.getElementById('edit-payment-add');
const editWebhookInput = document.getElementById('edit-webhook');
const btnTestWebhook = document.getElementById('btn-test-webhook');
const webhookTestFeedback = document.getElementById('webhook-test-feedback');
const btnSaveSettings = document.getElementById('btn-save-settings');

// Bloque compacto de contraseña de cuenta
const accountPasswordDesc = document.getElementById('account-password-desc');
const accountPasswordFeedback = document.getElementById('account-password-feedback');
const formAccountPassword = document.getElementById('form-account-password');
const accountCurrentPwWrap = document.getElementById('account-current-pw-wrap');
const accountCurrentPwInput = document.getElementById('account-current-pw');
const accountNewPwInput = document.getElementById('account-new-pw');
const accountConfirmPwInput = document.getElementById('account-confirm-pw');
const btnSaveAccountPassword = document.getElementById('btn-save-account-password');

// Modal de eliminación permanente de tienda (Zona de peligro)
const btnOpenDeleteStore = document.getElementById('btn-open-delete-store');
const modalDeleteStore = document.getElementById('modal-delete-store');
const btnCloseDeleteStore = document.getElementById('btn-close-delete-store');
const btnCancelDeleteStore = document.getElementById('btn-cancel-delete-store');
const deleteStoreError = document.getElementById('delete-store-error');
const deleteStoreNameEl = document.getElementById('delete-store-name');
const deleteStoreSlugTarget = document.getElementById('delete-store-slug-target');
const deleteStoreSlugInput = document.getElementById('delete-store-slug-input');
const formDeleteStore = document.getElementById('form-delete-store');
const btnConfirmDeleteStore = document.getElementById('btn-confirm-delete-store');

const toastEl = document.getElementById('toast');

let stores = [];
let activeStoreId = null;
let currentUserHasPassword = false;
let activeMainNav = 'catalog';
let createSlugTouched = false;
let createPayments = [...DEFAULT_PAYMENTS];
let editPayments = [...DEFAULT_PAYMENTS];
let toastTimer = null;
let copyLinkFeedbackTimer = null;

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback abajo si el navegador restringe Clipboard API
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function showToast(message, type = 'success') {
  toastEl.textContent = message;
  toastEl.className = `toast toast--${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 3400);
}

function normalizeSlugClient(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function renderChips(container, list, onRemove) {
  container.innerHTML = '';
  for (let i = 0; i < list.length; i += 1) {
    const label = list[i];
    const chip = document.createElement('span');
    chip.className = 'chip';

    const textNode = document.createElement('span');
    textNode.textContent = label;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'chip__remove';
    removeBtn.setAttribute('aria-label', `Quitar ${label}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => onRemove(i));

    chip.append(textNode, removeBtn);
    container.appendChild(chip);
  }
}

const mobileHeaderMql = window.matchMedia('(max-width: 767px)');
const compactSlugMql = window.matchMedia('(max-width: 519px)');

function updateOriginLabels() {
  const fullHost = `${PUBLIC_HOST}/`;
  if (createOriginPrefix) {
    createOriginPrefix.textContent = compactSlugMql.matches ? '/' : fullHost;
  }
  if (editOriginPrefix) {
    editOriginPrefix.textContent = compactSlugMql.matches ? '/' : fullHost;
  }
}

function updateCreateUrlPreview() {
  const slug = normalizeSlugClient(createSlugInput.value) || 'tu-tienda';
  if (createUrlSlug) {
    createUrlSlug.textContent = slug;
  } else if (createUrlPreview) {
    createUrlPreview.textContent = `${PUBLIC_ORIGIN}/${slug}`;
  }
}

function setCreateFieldError(inputOrGroup, errEl, message) {
  if (inputOrGroup) inputOrGroup.classList.add('is-invalid');
  if (errEl) {
    errEl.textContent = message;
    errEl.classList.remove('hidden');
  }
}

function clearCreateFieldError(inputOrGroup, errEl) {
  if (inputOrGroup) inputOrGroup.classList.remove('is-invalid');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

function clearAllCreateFieldErrors() {
  clearCreateFieldError(createNameInput, errCreateName);
  clearCreateFieldError(createSlugGroup || createSlugInput, errCreateSlug);
  clearCreateFieldError(createWhatsappGroup || createWhatsappInput, errCreateWhatsapp);
  clearCreateFieldError(createPaymentInput, errCreatePayments);
  if (onboardingError) {
    onboardingError.textContent = '';
    onboardingError.classList.add('hidden');
  }
  if (onboardingSubmitError) {
    onboardingSubmitError.textContent = '';
    onboardingSubmitError.classList.add('hidden');
  }
}

function normalizeColombianWhatsappClient(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('57')) {
    return digits.slice(2);
  }
  return digits;
}

function setBrandCatalogBridgeVisible(isEmpty) {
  if (brandEmptyCatalogBridge) {
    brandEmptyCatalogBridge.classList.toggle('hidden', !isEmpty);
  }
}

function closeMobileHeaderMenu() {
  if (!mobileHeaderPopover || !btnMobileMenu) return;
  mobileHeaderPopover.classList.add('hidden');
  btnMobileMenu.setAttribute('aria-expanded', 'false');
}

function toggleMobileHeaderMenu() {
  if (!mobileHeaderPopover || !btnMobileMenu) return;
  const willOpen = mobileHeaderPopover.classList.contains('hidden');
  mobileHeaderPopover.classList.toggle('hidden', !willOpen);
  btnMobileMenu.setAttribute('aria-expanded', String(willOpen));
}

function getActiveStore() {
  return stores.find((s) => s.id === activeStoreId) || null;
}

function setActiveMainNav(target) {
  if (!navViews[target]) return;
  activeMainNav = target;
  try {
    localStorage.setItem('tiendita_admin_nav', target);
  } catch {
    // Ignorar
  }

  for (const [key, el] of Object.entries(navViews)) {
    el.classList.toggle('hidden', key !== target);
  }
  for (const btn of bottomNavButtons) {
    const isActive = btn.dataset.nav === target;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

for (const btn of bottomNavButtons) {
  btn.addEventListener('click', () => {
    const target = btn.dataset.nav;
    setActiveMainNav(target);
    if (target === 'orders') {
      ordersManager.reload();
    } else if (target === 'graphics') {
      const active = getActiveStore();
      if (active) graphicsStudio.refresh(active);
    }
  });
}

function syncAiQuotaBadges(quota) {
  brandStudio.setQuotaDisplay(quota);
  graphicsStudio.setQuotaDisplay(quota);
}

const brandStudio = createBrandStudio({
  showToast,
  onAiQuotaUpdated: syncAiQuotaBadges,
  onStoreUpdated(updated) {
    stores = stores.map((s) => (s.id === updated.id ? updated : s));
    renderStoreSelector();
    syncHeaderStoreLink();
    populateSettingsForm(updated);
    graphicsStudio.refresh(updated);
  },
});

const catalogManager = createCatalogManager({
  showToast,
  onProductsCountChanged(count) {
    setBrandCatalogBridgeVisible(count === 0);
  },
});

const graphicsStudio = createGraphicsStudio({
  showToast,
  onAiQuotaUpdated: syncAiQuotaBadges,
  onStoreUpdated(updated) {
    stores = stores.map((s) => (s.id === updated.id ? updated : s));
  },
});

const assistantManager = createAssistantManager({
  showToast,
});

const ordersManager = createOrdersManager({
  showToast,
  async onInventoryChanged() {
    const active = getActiveStore();
    if (active) {
      await catalogManager.loadStore(active);
      await graphicsStudio.refresh(active);
    }
  },
  onGoToCatalog() {
    setActiveMainNav('catalog');
  },
});

function syncHeaderStoreLink() {
  const active = getActiveStore();
  if (active) {
    const publicUrl = `${PUBLIC_ORIGIN}/${active.slug}`;
    btnViewStore.href = `/${active.slug}`;
    btnViewStore.classList.remove('hidden');
    if (btnCopyStoreLink) {
      btnCopyStoreLink.classList.remove('hidden');
      btnCopyStoreLink.dataset.url = publicUrl;
      btnCopyStoreLink.title = `Copiar ${publicUrl}`;
    }
    if (mobileBtnViewStore) {
      mobileBtnViewStore.href = `/${active.slug}`;
      mobileBtnViewStore.classList.remove('hidden');
    }
    if (mobileBtnCopyLink) {
      mobileBtnCopyLink.classList.remove('hidden');
      mobileBtnCopyLink.dataset.url = publicUrl;
    }
  } else {
    btnViewStore.classList.add('hidden');
    if (btnCopyStoreLink) {
      btnCopyStoreLink.classList.add('hidden');
      btnCopyStoreLink.dataset.url = '';
    }
    if (mobileBtnViewStore) {
      mobileBtnViewStore.classList.add('hidden');
    }
    if (mobileBtnCopyLink) {
      mobileBtnCopyLink.classList.add('hidden');
      mobileBtnCopyLink.dataset.url = '';
    }
  }
}

async function handleCopyStoreLink({ fromMobileMenu = false } = {}) {
  const active = getActiveStore();
  if (!active) return;
  const publicUrl = `${PUBLIC_ORIGIN}/${active.slug}`;
  const copied = await copyTextToClipboard(publicUrl);

  if (fromMobileMenu) {
    closeMobileHeaderMenu();
  }

  if (copied) {
    const targets = [
      { btn: btnCopyStoreLink, idleText: 'Copiar link' },
      { btn: mobileBtnCopyLink, idleText: 'Copiar link de la tienda' },
    ];
    for (const item of targets) {
      if (!item.btn) continue;
      const labelEl = item.btn.querySelector('.copy-link-label');
      item.btn.classList.add('is-copied');
      if (labelEl) labelEl.textContent = '¡Link copiado!';
    }
    if (fromMobileMenu) {
      showToast('¡Link copiado!', 'success');
    }
    clearTimeout(copyLinkFeedbackTimer);
    copyLinkFeedbackTimer = setTimeout(() => {
      for (const item of targets) {
        if (!item.btn) continue;
        const labelEl = item.btn.querySelector('.copy-link-label');
        item.btn.classList.remove('is-copied');
        if (labelEl) labelEl.textContent = item.idleText;
      }
    }, 2000);
  } else {
    showToast(`Copia tu enlace: ${publicUrl}`, 'info');
  }
}

if (btnCopyStoreLink) {
  btnCopyStoreLink.addEventListener('click', () => handleCopyStoreLink({ fromMobileMenu: false }));
}
if (mobileBtnCopyLink) {
  mobileBtnCopyLink.addEventListener('click', () => handleCopyStoreLink({ fromMobileMenu: true }));
}

if (btnMobileMenu && mobileHeaderPopover) {
  btnMobileMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMobileHeaderMenu();
  });

  document.addEventListener('click', (e) => {
    if (
      !mobileHeaderPopover.classList.contains('hidden') &&
      !mobileHeaderPopover.contains(e.target) &&
      !btnMobileMenu.contains(e.target)
    ) {
      closeMobileHeaderMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileHeaderMenu();
  });
}

if (mobileBtnViewStore) {
  mobileBtnViewStore.addEventListener('click', () => closeMobileHeaderMenu());
}
if (mobileBtnSuperadmin) {
  mobileBtnSuperadmin.addEventListener('click', () => closeMobileHeaderMenu());
}
if (mobileBtnNewStore) {
  mobileBtnNewStore.addEventListener('click', () => {
    closeMobileHeaderMenu();
    showOnboardingView({ isAdditional: stores.length > 0 });
  });
}

if (btnBrandGotoCatalogTop) {
  btnBrandGotoCatalogTop.addEventListener('click', () => setActiveMainNav('catalog'));
}
if (btnBrandGotoCatalog) {
  btnBrandGotoCatalog.addEventListener('click', () => setActiveMainNav('catalog'));
}

function renderStoreSelector() {
  const isCompactMobile = mobileHeaderMql.matches;
  storeSelector.innerHTML = '';
  for (const store of stores) {
    const opt = document.createElement('option');
    opt.value = store.id;
    opt.textContent = isCompactMobile ? store.name : `${store.name} (/${store.slug})`;
    if (store.id === activeStoreId) opt.selected = true;
    storeSelector.appendChild(opt);
  }
  storeSwitcherWrap.classList.toggle('hidden', stores.length === 0);
}

mobileHeaderMql.addEventListener('change', () => {
  closeMobileHeaderMenu();
  renderStoreSelector();
});
compactSlugMql.addEventListener('change', updateOriginLabels);

function populateSettingsForm(store) {
  settingsError.classList.add('hidden');
  editNameInput.value = store.name || '';
  editSlugInput.value = store.slug || '';
  editWhatsappInput.value = store.whatsapp_number || '';
  editBannerInput.value = store.banner_text || '';
  if (editWebhookInput) editWebhookInput.value = store.webhook_url || '';
  if (webhookTestFeedback) {
    webhookTestFeedback.textContent = '';
    webhookTestFeedback.className = 'alert hidden';
  }
  editPayments =
    Array.isArray(store.payment_methods) && store.payment_methods.length > 0
      ? [...store.payment_methods]
      : [...DEFAULT_PAYMENTS];
  renderEditPayments();
}

function renderCreatePayments() {
  renderChips(createPaymentsChips, createPayments, (idx) => {
    createPayments.splice(idx, 1);
    renderCreatePayments();
  });
}

function renderEditPayments() {
  renderChips(editPaymentsChips, editPayments, (idx) => {
    editPayments.splice(idx, 1);
    renderEditPayments();
  });
}

function selectStore(storeId, { initialNav } = {}) {
  activeStoreId = storeId;
  const store = getActiveStore();
  if (!store) return;

  try {
    localStorage.setItem('tiendita_active_store', store.id);
  } catch {
    // Ignorar
  }

  renderStoreSelector();
  syncHeaderStoreLink();
  populateSettingsForm(store);
  brandStudio.loadStore(store);
  catalogManager.loadStore(store);
  ordersManager.loadStore(store);
  assistantManager.loadStore(store);
  graphicsStudio.loadStore(store);

  viewLoading.classList.add('hidden');
  viewOnboarding.classList.add('hidden');
  viewDashboard.classList.remove('hidden');
  bottomNav.classList.remove('hidden');

  if (initialNav) {
    setActiveMainNav(initialNav);
  } else {
    setActiveMainNav(activeMainNav);
  }
}

function showOnboardingView({ isAdditional = false } = {}) {
  clearAllCreateFieldErrors();
  formCreateStore.reset();
  createSlugTouched = false;
  createPayments = [...DEFAULT_PAYMENTS];
  renderCreatePayments();
  updateCreateUrlPreview();

  if (isAdditional) {
    onboardingTitle.textContent = 'Crear una nueva tienda';
    onboardingSubtitle.textContent =
      'Administra varias marcas desde una misma cuenta de Tiendita.';
    btnCancelNewStore.classList.remove('hidden');
  } else {
    onboardingTitle.textContent = 'Crea tu primera Tiendita';
    onboardingSubtitle.textContent =
      'Configura los datos básicos de tu negocio. Luego podrás personalizar tu logo, paleta y catálogo.';
    btnCancelNewStore.classList.add('hidden');
  }

  viewLoading.classList.add('hidden');
  viewDashboard.classList.add('hidden');
  bottomNav.classList.add('hidden');
  viewOnboarding.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// Sub-navegación interna dentro de Marca (Identidad Visual vs Datos de la tienda)
for (const tabBtn of adminTabButtons) {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.section;
    for (const btn of adminTabButtons) {
      const active = btn === tabBtn;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    sectionIdentity.classList.toggle('hidden', target !== 'identity');
    sectionSettings.classList.toggle('hidden', target !== 'settings');
  });
}

// Eventos del selector multi-tienda
storeSelector.addEventListener('change', (e) => {
  selectStore(e.target.value);
});

btnNewStore.addEventListener('click', () => {
  showOnboardingView({ isAdditional: true });
});

btnCancelNewStore.addEventListener('click', () => {
  if (stores.length > 0) {
    selectStore(activeStoreId || stores[0].id);
  }
});

// Auto-generación del slug mientras se escribe el nombre y limpieza de errores inline
createNameInput.addEventListener('input', () => {
  clearCreateFieldError(createNameInput, errCreateName);
  if (onboardingSubmitError) onboardingSubmitError.classList.add('hidden');
  if (!createSlugTouched) {
    createSlugInput.value = normalizeSlugClient(createNameInput.value);
    clearCreateFieldError(createSlugGroup || createSlugInput, errCreateSlug);
    updateCreateUrlPreview();
  }
});

createSlugInput.addEventListener('input', () => {
  createSlugTouched = true;
  clearCreateFieldError(createSlugGroup || createSlugInput, errCreateSlug);
  if (onboardingSubmitError) onboardingSubmitError.classList.add('hidden');
  updateCreateUrlPreview();
});

createSlugInput.addEventListener('blur', () => {
  createSlugInput.value = normalizeSlugClient(createSlugInput.value);
  updateCreateUrlPreview();
});

createWhatsappInput.addEventListener('input', () => {
  clearCreateFieldError(createWhatsappGroup || createWhatsappInput, errCreateWhatsapp);
  if (onboardingSubmitError) onboardingSubmitError.classList.add('hidden');
});

createPaymentInput.addEventListener('input', () => {
  clearCreateFieldError(createPaymentInput, errCreatePayments);
});

function addPaymentToList(inputEl, list, renderFn) {
  const val = inputEl.value.trim().slice(0, 50);
  if (!val) return;
  if (list.some((item) => item.toLowerCase() === val.toLowerCase())) {
    inputEl.value = '';
    return;
  }
  if (list.length >= 10) {
    showToast('Puedes agregar máximo 10 medios de pago.', 'error');
    return;
  }
  list.push(val);
  inputEl.value = '';
  renderFn();
}

createPaymentAddBtn.addEventListener('click', () => {
  addPaymentToList(createPaymentInput, createPayments, renderCreatePayments);
  if (createPayments.length > 0) clearCreateFieldError(createPaymentInput, errCreatePayments);
});
createPaymentInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addPaymentToList(createPaymentInput, createPayments, renderCreatePayments);
    if (createPayments.length > 0) clearCreateFieldError(createPaymentInput, errCreatePayments);
  }
});

editPaymentAddBtn.addEventListener('click', () =>
  addPaymentToList(editPaymentInput, editPayments, renderEditPayments)
);
editPaymentInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addPaymentToList(editPaymentInput, editPayments, renderEditPayments);
  }
});

// Crear tienda (POST /api/stores) con validación cliente visible antes de cambiar el botón
formCreateStore.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAllCreateFieldErrors();

  const name = createNameInput.value.trim();
  const slug = normalizeSlugClient(createSlugInput.value || name);
  const cleanWhatsapp = normalizeColombianWhatsappClient(createWhatsappInput.value);

  let firstInvalidFocus = null;

  if (name.length < 2 || name.length > 80) {
    setCreateFieldError(
      createNameInput,
      errCreateName,
      'Ingresa el nombre de tu tienda (mínimo 2 caracteres).'
    );
    firstInvalidFocus = firstInvalidFocus || createNameInput;
  }

  if (slug.length < 3 || slug.length > 48) {
    setCreateFieldError(
      createSlugGroup || createSlugInput,
      errCreateSlug,
      'Ingresa un enlace válido de al menos 3 caracteres (solo letras, números y guiones).'
    );
    firstInvalidFocus = firstInvalidFocus || createSlugInput;
  }

  if (!/^3\d{9}$/.test(cleanWhatsapp)) {
    setCreateFieldError(
      createWhatsappGroup || createWhatsappInput,
      errCreateWhatsapp,
      cleanWhatsapp.length === 0
        ? 'Ingresa tu número de WhatsApp para recibir pedidos.'
        : 'Ingresa un celular válido de Colombia (10 dígitos, ej. 3001234567).'
    );
    firstInvalidFocus = firstInvalidFocus || createWhatsappInput;
  }

  if (createPayments.length === 0) {
    setCreateFieldError(
      createPaymentInput,
      errCreatePayments,
      'Agrega al menos un medio de pago aceptado.'
    );
    firstInvalidFocus = firstInvalidFocus || createPaymentInput;
  }

  if (firstInvalidFocus) {
    firstInvalidFocus.scrollIntoView({ behavior: 'smooth', block: 'center' });
    firstInvalidFocus.focus({ preventScroll: true });
    return;
  }

  // Sincronizar valores limpios en los inputs antes de enviar
  createSlugInput.value = slug;
  createWhatsappInput.value = cleanWhatsapp;
  updateCreateUrlPreview();

  const payload = {
    name,
    slug,
    whatsapp_number: cleanWhatsapp,
    banner_text: createBannerInput.value.trim(),
    payment_methods: createPayments,
  };

  btnSubmitCreateStore.disabled = true;
  const prevHtml = btnSubmitCreateStore.innerHTML;
  btnSubmitCreateStore.textContent = 'Creando tienda...';

  try {
    const res = await fetch('/api/stores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    if (!res.ok) {
      let serverMsg = data.error || 'No se pudo crear la tienda.';
      if (res.status === 409 || /slug|ocupado/i.test(serverMsg)) {
        serverMsg = 'Ese enlace ya está en uso, prueba otro.';
      }
      if (onboardingSubmitError) {
        onboardingSubmitError.textContent = serverMsg;
        onboardingSubmitError.classList.remove('hidden');
        onboardingSubmitError.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        onboardingError.textContent = serverMsg;
        onboardingError.classList.remove('hidden');
      }
      if (/enlace|slug|ocupado|reservad|en uso/i.test(serverMsg)) {
        setCreateFieldError(createSlugGroup || createSlugInput, errCreateSlug, serverMsg);
      } else if (/whatsapp|celular|teléfono/i.test(serverMsg)) {
        setCreateFieldError(
          createWhatsappGroup || createWhatsappInput,
          errCreateWhatsapp,
          serverMsg
        );
      }
      return;
    }

    const isFirstStore = stores.length === 0;
    stores.push(data.store);
    selectStore(data.store.id, { initialNav: 'brand' });
    showSuccessFeedback(
      isFirstStore ? '¡Tu primera Tiendita está lista!' : '¡Nueva tienda creada!',
      'Ahora personaliza tu marca o empieza a cargar productos en Catálogo.',
      2600
    );
    showToast('¡Tienda creada! Personaliza tu marca o agrega productos en Catálogo.', 'success');
  } catch {
    const netMsg = 'Error de conexión al crear la tienda. Revisa tu internet e intenta de nuevo.';
    if (onboardingSubmitError) {
      onboardingSubmitError.textContent = netMsg;
      onboardingSubmitError.classList.remove('hidden');
    } else {
      onboardingError.textContent = netMsg;
      onboardingError.classList.remove('hidden');
    }
  } finally {
    btnSubmitCreateStore.disabled = false;
    btnSubmitCreateStore.innerHTML = prevHtml;
  }
});

// Guardar cambios de configuración (PUT /api/stores)
formEditStore.addEventListener('submit', async (e) => {
  e.preventDefault();
  settingsError.classList.add('hidden');

  const active = getActiveStore();
  if (!active) return;

  if (editPayments.length === 0) {
    settingsError.textContent = 'Debes mantener al menos un medio de pago.';
    settingsError.classList.remove('hidden');
    return;
  }

  btnSaveSettings.disabled = true;
  const prevLabel = btnSaveSettings.textContent;
  btnSaveSettings.textContent = 'Guardando...';

  try {
    const res = await fetch('/api/stores', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        id: active.id,
        name: editNameInput.value.trim(),
        slug: normalizeSlugClient(editSlugInput.value),
        whatsapp_number: editWhatsappInput.value.trim(),
        banner_text: editBannerInput.value.trim(),
        webhook_url: editWebhookInput ? editWebhookInput.value.trim() : '',
        payment_methods: editPayments,
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      settingsError.textContent = data.error || 'No se pudieron guardar los cambios.';
      settingsError.classList.remove('hidden');
      return;
    }

    stores = stores.map((s) => (s.id === data.store.id ? data.store : s));
    renderStoreSelector();
    syncHeaderStoreLink();
    populateSettingsForm(data.store);
    brandStudio.refreshStoreMeta(data.store);
    showToast('Configuración actualizada.', 'success');
  } catch {
    settingsError.textContent = 'Error de conexión al guardar cambios.';
    settingsError.classList.remove('hidden');
  } finally {
    btnSaveSettings.disabled = false;
    btnSaveSettings.textContent = prevLabel;
  }
});

// Probar conexión de Webhook Google Sheets ({ test: true } vía /api/orders/test-webhook)
if (btnTestWebhook) {
  const showWebhookStatus = (msg, type) => {
    if (!webhookTestFeedback) return;
    webhookTestFeedback.textContent = msg;
    webhookTestFeedback.className = `alert alert--${type}`;
  };

  btnTestWebhook.addEventListener('click', async () => {
    const active = getActiveStore();
    if (!active) return;
    const webhookUrl = editWebhookInput.value.trim();
    if (!webhookUrl.startsWith('https://script.google.com/macros/s/')) {
      const msg = 'La URL debe empezar por https://script.google.com/macros/s/';
      showWebhookStatus(msg, 'error');
      showToast(msg, 'error');
      editWebhookInput.focus();
      return;
    }

    btnTestWebhook.disabled = true;
    const orig = btnTestWebhook.textContent;
    btnTestWebhook.textContent = 'Probando...';
    showWebhookStatus('Probando conexión con Google Sheets...', 'info');
    try {
      const res = await fetch('/api/orders/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: active.id,
          webhook_url: webhookUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'No se pudo conectar con Google Sheets.';
        showWebhookStatus(errMsg, 'error');
        showToast(errMsg, 'error');
      } else {
        const okMsg = data.message || 'Conexión exitosa con Google Sheets.';
        showWebhookStatus(`✓ ${okMsg}`, 'success');
        showToast(okMsg, 'success');
      }
    } catch {
      const netMsg = 'Error de conexión al probar Google Sheets.';
      showWebhookStatus(netMsg, 'error');
      showToast(netMsg, 'error');
    } finally {
      btnTestWebhook.disabled = false;
      btnTestWebhook.textContent = orig;
    }
  });
}

// Modal de eliminación definitiva de tienda (exige escribir slug exacto)
let pendingDeleteStore = null;

function openDeleteStoreModal() {
  const active = getActiveStore();
  if (!active || !modalDeleteStore) return;
  pendingDeleteStore = active;
  deleteStoreError.classList.add('hidden');
  deleteStoreNameEl.textContent = active.name;
  deleteStoreSlugTarget.textContent = active.slug;
  deleteStoreSlugInput.value = '';
  btnConfirmDeleteStore.disabled = true;
  modalDeleteStore.classList.remove('hidden');
  deleteStoreSlugInput.focus();
}

function closeDeleteStoreModal() {
  if (!modalDeleteStore) return;
  modalDeleteStore.classList.add('hidden');
  pendingDeleteStore = null;
}

if (btnOpenDeleteStore) {
  btnOpenDeleteStore.addEventListener('click', openDeleteStoreModal);
}
if (btnCloseDeleteStore) {
  btnCloseDeleteStore.addEventListener('click', closeDeleteStoreModal);
}
if (btnCancelDeleteStore) {
  btnCancelDeleteStore.addEventListener('click', closeDeleteStoreModal);
}
if (modalDeleteStore) {
  modalDeleteStore.addEventListener('click', (e) => {
    if (e.target === modalDeleteStore) closeDeleteStoreModal();
  });
}
if (deleteStoreSlugInput) {
  deleteStoreSlugInput.addEventListener('input', () => {
    const matches =
      Boolean(pendingDeleteStore) &&
      deleteStoreSlugInput.value.trim() === pendingDeleteStore.slug;
    btnConfirmDeleteStore.disabled = !matches;
  });
}
if (formDeleteStore) {
  formDeleteStore.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingDeleteStore) return;
    if (deleteStoreSlugInput.value.trim() !== pendingDeleteStore.slug) return;

    deleteStoreError.classList.add('hidden');
    btnConfirmDeleteStore.disabled = true;
    const orig = btnConfirmDeleteStore.textContent;
    btnConfirmDeleteStore.textContent = 'Eliminando...';

    try {
      const storeToDelete = pendingDeleteStore;
      const res = await fetch(`/api/stores?id=${encodeURIComponent(storeToDelete.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        deleteStoreError.textContent = data.error || 'No se pudo eliminar la tienda.';
        deleteStoreError.classList.remove('hidden');
        btnConfirmDeleteStore.disabled = false;
        btnConfirmDeleteStore.textContent = orig;
        return;
      }

      closeDeleteStoreModal();
      try {
        localStorage.removeItem('tiendita_active_store');
      } catch {
        // Ignorar
      }

      // Recargar la lista fresca de tiendas del usuario
      const reloadRes = await fetch('/api/stores', { credentials: 'same-origin' });
      const reloadData = reloadRes.ok ? await reloadRes.json() : { stores: [] };
      stores = Array.isArray(reloadData.stores) ? reloadData.stores : [];
      activeStoreId = null;
      renderStoreSelector();
      syncHeaderStoreLink();

      if (stores.length > 0) {
        selectStore(stores[0].id);
      } else {
        showOnboardingView({ isAdditional: false });
      }

      showToast(`Tienda "${storeToDelete.name}" eliminada permanentemente.`, 'success');
    } catch {
      deleteStoreError.textContent = 'Error de conexión al eliminar la tienda.';
      deleteStoreError.classList.remove('hidden');
      btnConfirmDeleteStore.disabled = false;
    } finally {
      btnConfirmDeleteStore.textContent = orig;
    }
  });
}

function syncAccountPasswordUI() {
  if (!accountCurrentPwWrap || !btnSaveAccountPassword) return;
  accountCurrentPwWrap.classList.toggle('hidden', !currentUserHasPassword);
  if (accountCurrentPwInput) {
    accountCurrentPwInput.required = currentUserHasPassword;
  }
  btnSaveAccountPassword.textContent = currentUserHasPassword
    ? 'Cambiar contraseña'
    : 'Establecer contraseña';
  if (accountPasswordDesc) {
    accountPasswordDesc.textContent = currentUserHasPassword
      ? 'Tu cuenta ya tiene contraseña activa. Puedes cambiarla ingresando tu contraseña actual.'
      : 'Si entraste con Enlace Mágico, establece una contraseña para ingresar más rápido cuando quieras.';
  }
}

if (formAccountPassword) {
  formAccountPassword.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (accountPasswordFeedback) {
      accountPasswordFeedback.textContent = '';
      accountPasswordFeedback.className = 'alert hidden';
    }

    const currentPassword = accountCurrentPwInput?.value || '';
    const newPassword = accountNewPwInput?.value || '';
    const confirmPassword = accountConfirmPwInput?.value || '';

    if (currentUserHasPassword && !currentPassword) {
      accountPasswordFeedback.textContent = 'Ingresa tu contraseña actual.';
      accountPasswordFeedback.className = 'alert alert--error';
      accountCurrentPwInput?.focus();
      return;
    }

    if (newPassword.length < 8) {
      accountPasswordFeedback.textContent =
        'La nueva contraseña debe tener al menos 8 caracteres.';
      accountPasswordFeedback.className = 'alert alert--error';
      accountNewPwInput?.focus();
      return;
    }

    if (newPassword !== confirmPassword) {
      accountPasswordFeedback.textContent = 'Las contraseñas no coinciden.';
      accountPasswordFeedback.className = 'alert alert--error';
      accountConfirmPwInput?.focus();
      return;
    }

    btnSaveAccountPassword.disabled = true;
    const origLabel = btnSaveAccountPassword.textContent;
    btnSaveAccountPassword.textContent = 'Guardando...';

    try {
      const res = await fetch('/api/auth/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        accountPasswordFeedback.textContent =
          data.error || 'No se pudo guardar la contraseña.';
        accountPasswordFeedback.className = 'alert alert--error';
        return;
      }

      currentUserHasPassword = true;
      formAccountPassword.reset();
      syncAccountPasswordUI();
      accountPasswordFeedback.textContent =
        data.message || 'Contraseña guardada correctamente.';
      accountPasswordFeedback.className = 'alert alert--success';
      showToast('Contraseña guardada correctamente.', 'success');
    } catch {
      accountPasswordFeedback.textContent =
        'Error de conexión al guardar la contraseña.';
      accountPasswordFeedback.className = 'alert alert--error';
    } finally {
      btnSaveAccountPassword.disabled = false;
      if (btnSaveAccountPassword.textContent === 'Guardando...') {
        btnSaveAccountPassword.textContent = origLabel;
      }
    }
  });
}

// Cerrar sesión (escritorio y menú móvil)
async function handleLogout() {
  closeMobileHeaderMenu();
  btnLogout.disabled = true;
  if (mobileBtnLogout) mobileBtnLogout.disabled = true;
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } finally {
    window.location.replace('/login');
  }
}

btnLogout.addEventListener('click', handleLogout);
if (mobileBtnLogout) {
  mobileBtnLogout.addEventListener('click', handleLogout);
}

// Inicialización principal
async function bootstrap() {
  hydrateIcons(document);
  updateOriginLabels();
  renderCreatePayments();

  try {
    const savedNav = localStorage.getItem('tiendita_admin_nav');
    if (savedNav && navViews[savedNav]) {
      activeMainNav = savedNav;
    }
  } catch {
    // Mantener default 'catalog'
  }

  showGlobalLoader('Cargando tu espacio de trabajo...');
  try {
    const meRes = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!meRes.ok) {
      window.location.replace('/login');
      return;
    }

    const { user } = await meRes.json();
    userEmailBadge.textContent = user.email;
    if (mobileMenuEmail) {
      mobileMenuEmail.textContent = user.email;
      mobileMenuEmail.classList.remove('hidden');
    }
    currentUserHasPassword = Boolean(user.has_password);
    syncAccountPasswordUI();
    if (user.role === 'super_admin') {
      btnSuperadmin.classList.remove('hidden');
      if (mobileBtnSuperadmin) mobileBtnSuperadmin.classList.remove('hidden');
    }

    const storesRes = await fetch('/api/stores', { credentials: 'same-origin' });
    if (!storesRes.ok) {
      throw new Error('No se pudieron cargar tus tiendas.');
    }

    const storesData = await storesRes.json();
    stores = Array.isArray(storesData.stores) ? storesData.stores : [];

    if (stores.length === 0) {
      showOnboardingView({ isAdditional: false });
      return;
    }

    let savedId = null;
    try {
      savedId = localStorage.getItem('tiendita_active_store');
    } catch {
      savedId = null;
    }
    const initial = stores.find((s) => s.id === savedId) || stores[0];
    selectStore(initial.id);
  } catch (err) {
    viewLoading.innerHTML = '';
    const errBox = document.createElement('div');
    errBox.className = 'alert alert--error';
    errBox.textContent = err?.message || 'Error al iniciar el panel.';
    viewLoading.appendChild(errBox);
  } finally {
    hideGlobalLoader();
  }
}

bootstrap();
