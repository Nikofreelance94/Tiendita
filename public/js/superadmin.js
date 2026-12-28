// Tiendita — Panel Super-Admin (Métricas globales, planes y moderación de tiendas)

const loadingEl = document.getElementById('sa-loading');
const deniedEl = document.getElementById('sa-denied');
const deniedMsgEl = document.getElementById('sa-denied-msg');
const dashboardEl = document.getElementById('sa-dashboard');
const adminEmailEl = document.getElementById('sa-admin-email');
const btnLogout = document.getElementById('sa-logout');
const btnRefresh = document.getElementById('sa-refresh');
const searchInput = document.getElementById('sa-search');
const tbody = document.getElementById('sa-stores-tbody');
const toastEl = document.getElementById('sa-toast');

// Tabs de Super-Admin (Tiendas vs Asistente y llaves IA)
const saTabBtns = Array.from(document.querySelectorAll('#sa-tabs [data-sa-tab]'));
const saSectionStores = document.getElementById('sa-section-stores');
const saSectionBotAi = document.getElementById('sa-section-bot-ai');
const saBotSearchInput = document.getElementById('sa-bot-search');
const saBotTbody = document.getElementById('sa-bot-tbody');

// Modal de gestión de IA y llaves por tienda
const saModalBotAi = document.getElementById('sa-modal-bot-ai');
const saBtnCloseBot = document.getElementById('sa-btn-close-bot');
const saBtnCancelBot = document.getElementById('sa-btn-cancel-bot');
const saBotStoreLabel = document.getElementById('sa-bot-modal-store-label');
const saBotError = document.getElementById('sa-bot-error');
const saBotTestFeedback = document.getElementById('sa-bot-test-feedback');
const saFormBotAi = document.getElementById('sa-form-bot-ai');
const saBotModeSelect = document.getElementById('sa-bot-mode');
const saBotProviderSelect = document.getElementById('sa-bot-provider');
const saBotModelInput = document.getElementById('sa-bot-model');
const saBotTrialLimitInput = document.getElementById('sa-bot-trial-limit');
const saBotTrialUsedInput = document.getElementById('sa-bot-trial-used');
const saBtnResetTrial = document.getElementById('sa-btn-reset-trial');
const saBotApiKeyInput = document.getElementById('sa-bot-apikey');
const saBtnToggleKey = document.getElementById('sa-btn-toggle-key');
const saBotKeyHint = document.getElementById('sa-bot-key-hint');
const saBtnTestKey = document.getElementById('sa-btn-test-key');
const saBtnRevokeKey = document.getElementById('sa-btn-revoke-key');
const saBtnSaveBot = document.getElementById('sa-btn-save-bot');

let allBotStores = [];
let editingBotStore = null;

const mTotalStores = document.getElementById('m-total-stores');
const mActiveStores = document.getElementById('m-active-stores');
const mConfirmedOrders = document.getElementById('m-confirmed-orders');
const mConfirmedGmv = document.getElementById('m-confirmed-gmv');
const mAiToday = document.getElementById('m-ai-today');

// Modal de eliminación definitiva por slug
const saModalDelete = document.getElementById('sa-modal-delete');
const saBtnCloseDelete = document.getElementById('sa-btn-close-delete');
const saBtnCancelDelete = document.getElementById('sa-btn-cancel-delete');
const saDeleteError = document.getElementById('sa-delete-error');
const saDeleteName = document.getElementById('sa-delete-name');
const saDeleteSlugTarget = document.getElementById('sa-delete-slug-target');
const saDeleteSlugInput = document.getElementById('sa-delete-slug-input');
const saFormDelete = document.getElementById('sa-form-delete');
const saBtnConfirmDelete = document.getElementById('sa-btn-confirm-delete');

let pendingDeleteStore = null;

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(n) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(n) || 0)))}`;
}

let allStores = [];
let toastTimer = null;

function showToast(msg, type = 'success') {
  toastEl.textContent = msg;
  toastEl.className = `toast toast--${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

function renderTable() {
  const q = searchInput.value.trim().toLowerCase();
  const filtered = q
    ? allStores.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q) ||
          (s.owner_email || '').toLowerCase().includes(q)
      )
    : allStores;

  tbody.innerHTML = '';

  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" style="text-align:center; padding: 24px; color: var(--ink-subtle);">No se encontraron tiendas.</td></tr>';
    return;
  }

  for (const store of filtered) {
    const tr = document.createElement('tr');

    // Nombre + slug link
    const tdStore = document.createElement('td');
    const nameStrong = document.createElement('strong');
    nameStrong.textContent = store.name;
    const br = document.createElement('br');
    const slugLink = document.createElement('a');
    slugLink.href = `/${store.slug}`;
    slugLink.target = '_blank';
    slugLink.rel = 'noopener';
    slugLink.style.fontSize = '0.78rem';
    slugLink.style.color = 'var(--primary)';
    slugLink.textContent = `/${store.slug} ↗`;
    tdStore.append(nameStrong, br, slugLink);

    // Correo del dueño
    const tdOwner = document.createElement('td');
    tdOwner.textContent = store.owner_email || '—';

    // Selector de plan (free / pro)
    const tdPlan = document.createElement('td');
    const planSelect = document.createElement('select');
    planSelect.className = 'sa-plan-select';
    planSelect.setAttribute('aria-label', `Plan de ${store.name}`);
    for (const optVal of ['free', 'pro']) {
      const opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = optVal === 'pro' ? 'Pro (200 prod · 50 IA)' : 'Free (30 prod · 10 IA)';
      if (store.plan === optVal) opt.selected = true;
      planSelect.appendChild(opt);
    }
    planSelect.addEventListener('change', () => updateStore(store, { plan: planSelect.value }));
    tdPlan.appendChild(planSelect);

    // Productos
    const tdProds = document.createElement('td');
    tdProds.textContent = `${store.products_count} / ${store.max_products}`;

    // Pedidos confirmados
    const tdOrders = document.createElement('td');
    const ordersStrong = document.createElement('strong');
    ordersStrong.textContent = String(store.confirmed_orders_count ?? 0);
    const ordersBr = document.createElement('br');
    const gmvSpan = document.createElement('span');
    gmvSpan.className = 'field__hint';
    gmvSpan.textContent = formatCOP(store.confirmed_gmv_cop);
    tdOrders.append(ordersStrong, ordersBr, gmvSpan);

    // Estado
    const tdStatus = document.createElement('td');
    const statusPill = document.createElement('span');
    statusPill.className = `order-status ${store.is_active ? 'order-status--confirmed' : 'order-status--conflict'}`;
    statusPill.textContent = store.is_active ? 'Activa' : 'Suspendida';
    tdStatus.appendChild(statusPill);

    // Acciones: Suspender/Reactivar + Eliminar (doble confirmación por slug)
    const tdAction = document.createElement('td');
    const actionWrap = document.createElement('div');
    actionWrap.style.display = 'flex';
    actionWrap.style.gap = '6px';
    actionWrap.style.flexWrap = 'wrap';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = store.is_active
      ? 'btn btn--danger-outline btn--sm'
      : 'btn btn--primary btn--sm';
    toggleBtn.textContent = store.is_active ? 'Suspender' : 'Reactivar';
    toggleBtn.addEventListener('click', () => {
      const verb = store.is_active ? 'suspender' : 'reactivar';
      if (!window.confirm(`¿Seguro que deseas ${verb} la tienda "${store.name}" (/${store.slug})?`)) {
        return;
      }
      updateStore(store, { is_active: !store.is_active });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn--danger btn--sm';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => openDeleteModal(store));

    actionWrap.append(toggleBtn, delBtn);
    tdAction.appendChild(actionWrap);

    tr.append(tdStore, tdOwner, tdPlan, tdProds, tdOrders, tdStatus, tdAction);
    tbody.appendChild(tr);
  }
}

async function updateStore(store, changes) {
  try {
    const res = await fetch('/api/superadmin', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ store_id: store.id, ...changes }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'No se pudo actualizar la tienda.', 'error');
      await loadSuperAdminData();
      return;
    }

    showToast(`Tienda "${store.name}" actualizada.`, 'success');
    await loadSuperAdminData();
  } catch {
    showToast('Error de conexión al actualizar la tienda.', 'error');
  }
}

async function loadSuperAdminData() {
  try {
    const res = await fetch('/api/superadmin', { credentials: 'same-origin' });
    if (res.status === 401) {
      window.location.replace('/login');
      return;
    }
    const data = await res.json();
    if (res.status === 403) {
      loadingEl.classList.add('hidden');
      dashboardEl.classList.add('hidden');
      deniedMsgEl.textContent = data.error || 'Tu cuenta no tiene permisos de Super-Admin.';
      deniedEl.classList.remove('hidden');
      return;
    }
    if (!res.ok) {
      throw new Error(data.error || 'No se pudieron cargar las métricas.');
    }

    adminEmailEl.textContent = data.admin?.email || '';
    mTotalStores.textContent = String(data.metrics.total_stores);
    mActiveStores.textContent = String(data.metrics.active_stores);
    mConfirmedOrders.textContent = String(data.metrics.total_confirmed_orders);
    mConfirmedGmv.textContent = `${formatCOP(data.metrics.total_confirmed_gmv_cop)} COP GMV`;
    mAiToday.textContent = String(data.metrics.ai_calls_today);

    allStores = data.stores || [];
    renderTable();
    await loadBotConfigs();

    loadingEl.classList.add('hidden');
    deniedEl.classList.add('hidden');
    dashboardEl.classList.remove('hidden');
  } catch (err) {
    loadingEl.innerHTML = '';
    const errBox = document.createElement('div');
    errBox.className = 'alert alert--error';
    errBox.textContent = err?.message || 'Error al cargar Super-Admin.';
    loadingEl.appendChild(errBox);
  }
}

function openDeleteModal(store) {
  pendingDeleteStore = store;
  saDeleteError.classList.add('hidden');
  saDeleteName.textContent = store.name;
  saDeleteSlugTarget.textContent = store.slug;
  saDeleteSlugInput.value = '';
  saBtnConfirmDelete.disabled = true;
  saModalDelete.classList.remove('hidden');
  saDeleteSlugInput.focus();
}

function closeDeleteModal() {
  saModalDelete.classList.add('hidden');
  pendingDeleteStore = null;
}

saBtnCloseDelete.addEventListener('click', closeDeleteModal);
saBtnCancelDelete.addEventListener('click', closeDeleteModal);
saModalDelete.addEventListener('click', (e) => {
  if (e.target === saModalDelete) closeDeleteModal();
});

saDeleteSlugInput.addEventListener('input', () => {
  const matches =
    Boolean(pendingDeleteStore) &&
    saDeleteSlugInput.value.trim() === pendingDeleteStore.slug;
  saBtnConfirmDelete.disabled = !matches;
});

saFormDelete.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pendingDeleteStore) return;
  if (saDeleteSlugInput.value.trim() !== pendingDeleteStore.slug) return;

  saDeleteError.classList.add('hidden');
  saBtnConfirmDelete.disabled = true;
  const orig = saBtnConfirmDelete.textContent;
  saBtnConfirmDelete.textContent = 'Eliminando...';

  try {
    const target = pendingDeleteStore;
    const res = await fetch(`/api/superadmin?store_id=${encodeURIComponent(target.id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    const data = await res.json();
    if (!res.ok) {
      saDeleteError.textContent = data.error || 'No se pudo eliminar la tienda.';
      saDeleteError.classList.remove('hidden');
      saBtnConfirmDelete.disabled = false;
      saBtnConfirmDelete.textContent = orig;
      return;
    }

    closeDeleteModal();
    showToast(`Tienda "${target.name}" eliminada (${data.deleted_blobs || 0} archivos limpios en Blob).`, 'success');
    await loadSuperAdminData();
  } catch {
    saDeleteError.textContent = 'Error de conexión al eliminar la tienda.';
    saDeleteError.classList.remove('hidden');
    saBtnConfirmDelete.disabled = false;
  } finally {
    saBtnConfirmDelete.textContent = orig;
  }
});

// ========================================================
// SECCIÓN SUPER-ADMIN: ASISTENTE Y LLAVES IA CIFRADAS
// ========================================================
function setActiveSaTab(tabKey) {
  for (const btn of saTabBtns) {
    const active = btn.dataset.saTab === tabKey;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  if (saSectionStores) saSectionStores.classList.toggle('hidden', tabKey !== 'stores');
  if (saSectionBotAi) saSectionBotAi.classList.toggle('hidden', tabKey !== 'bot-ai');
}

for (const btn of saTabBtns) {
  btn.addEventListener('click', () => setActiveSaTab(btn.dataset.saTab));
}

function renderBotConfigTable() {
  if (!saBotTbody) return;
  const q = (saBotSearchInput?.value || '').trim().toLowerCase();
  const filtered = q
    ? allBotStores.filter(
        (s) =>
          (s.name || '').toLowerCase().includes(q) ||
          (s.slug || '').toLowerCase().includes(q) ||
          (s.owner_email || '').toLowerCase().includes(q)
      )
    : allBotStores;

  saBotTbody.innerHTML = '';

  if (filtered.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.style.textAlign = 'center';
    td.style.padding = '24px';
    td.style.color = 'var(--ink-subtle)';
    td.textContent = 'No se encontraron tiendas.';
    tr.appendChild(td);
    saBotTbody.appendChild(tr);
    return;
  }

  for (const item of filtered) {
    const tr = document.createElement('tr');

    // Tienda + slug
    const tdStore = document.createElement('td');
    const strong = document.createElement('strong');
    strong.textContent = item.name || '';
    const br = document.createElement('br');
    const slugLink = document.createElement('a');
    slugLink.href = `/${item.slug}`;
    slugLink.target = '_blank';
    slugLink.rel = 'noopener noreferrer';
    slugLink.style.fontSize = '0.78rem';
    slugLink.style.color = 'var(--primary)';
    slugLink.textContent = `/${item.slug} ↗`;
    tdStore.append(strong, br, slugLink);

    // Dueño
    const tdOwner = document.createElement('td');
    tdOwner.textContent = item.owner_email || '—';

    // Estado del asistente
    const tdEnabled = document.createElement('td');
    const enPill = document.createElement('span');
    enPill.className = `order-status ${item.enabled ? 'order-status--confirmed' : 'order-status--cancelled'}`;
    enPill.textContent = item.enabled ? 'Activo' : 'Pausado';
    tdEnabled.appendChild(enPill);

    // Modo IA + modelo
    const tdMode = document.createElement('td');
    const modeStrong = document.createElement('strong');
    modeStrong.textContent = item.ai_mode || 'trial_10';
    const modeBr = document.createElement('br');
    const modelHint = document.createElement('span');
    modelHint.className = 'field__hint';
    modelHint.textContent = `${item.ai_provider || 'gemini'} · ${item.ai_model || 'gemini-2.5-flash'}`;
    tdMode.append(modeStrong, modeBr, modelHint);

    // Consumo
    const tdUsage = document.createElement('td');
    tdUsage.textContent = `${item.trial_used ?? 0} / ${item.trial_limit ?? 10}`;

    // Estado de llave + últimos 4 caracteres
    const tdKey = document.createElement('td');
    const keyStatusPill = document.createElement('span');
    const ks = item.key_status || 'none';
    keyStatusPill.className = `order-status ${
      ks === 'active'
        ? 'order-status--confirmed'
        : ks === 'invalid' || ks === 'quota_exceeded'
          ? 'order-status--conflict'
          : 'order-status--cancelled'
    }`;
    keyStatusPill.textContent = ks;
    tdKey.appendChild(keyStatusPill);

    if (item.key_last4) {
      const kBr = document.createElement('br');
      const kCode = document.createElement('span');
      kCode.className = 'sa-key-code';
      kCode.textContent = `••••${item.key_last4}`;
      tdKey.append(kBr, kCode);
    }

    // Acción: Gestionar IA
    const tdAction = document.createElement('td');
    const btnManage = document.createElement('button');
    btnManage.type = 'button';
    btnManage.className = 'btn btn--secondary btn--sm';
    btnManage.textContent = 'Gestionar IA';
    btnManage.addEventListener('click', () => openBotAiModal(item));
    tdAction.appendChild(btnManage);

    tr.append(tdStore, tdOwner, tdEnabled, tdMode, tdUsage, tdKey, tdAction);
    saBotTbody.appendChild(tr);
  }
}

async function loadBotConfigs() {
  if (!saBotTbody) return;
  try {
    const res = await fetch('/api/superadmin/bot-config', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    allBotStores = Array.isArray(data.stores) ? data.stores : [];
    renderBotConfigTable();
  } catch {
    // Silencioso
  }
}

function openBotAiModal(storeCfg) {
  if (!saModalBotAi) return;
  editingBotStore = storeCfg;
  saBotError.textContent = '';
  saBotError.classList.add('hidden');
  saBotTestFeedback.textContent = '';
  saBotTestFeedback.className = 'alert hidden';

  saBotStoreLabel.textContent = `${storeCfg.name} (/${storeCfg.slug}) · ${storeCfg.owner_email}`;
  saBotModeSelect.value = storeCfg.ai_mode || 'trial_10';
  saBotProviderSelect.value = storeCfg.ai_provider || 'gemini';
  saBotModelInput.value = storeCfg.ai_model || 'gemini-2.5-flash';
  saBotTrialLimitInput.value = String(storeCfg.trial_limit ?? 10);
  saBotTrialUsedInput.value = String(storeCfg.trial_used ?? 0);
  saBotApiKeyInput.value = '';
  saBotApiKeyInput.type = 'password';
  saBtnToggleKey.textContent = 'Ver';

  if (storeCfg.key_last4) {
    saBotKeyHint.textContent = `Llave guardada actualmente: ••••${storeCfg.key_last4} (estado: ${storeCfg.key_status}). Déjalo vacío para conservarla.`;
  } else {
    saBotKeyHint.textContent =
      'No hay llave personal guardada. Pega una llave para cifrarla con AES-256-GCM.';
  }

  saBtnRevokeKey.classList.toggle('hidden', !storeCfg.key_last4);
  saModalBotAi.classList.remove('hidden');
}

function closeBotAiModal() {
  if (!saModalBotAi) return;
  saModalBotAi.classList.add('hidden');
  editingBotStore = null;
}

if (saBtnCloseBot) saBtnCloseBot.addEventListener('click', closeBotAiModal);
if (saBtnCancelBot) saBtnCancelBot.addEventListener('click', closeBotAiModal);
if (saModalBotAi) {
  saModalBotAi.addEventListener('click', (e) => {
    if (e.target === saModalBotAi) closeBotAiModal();
  });
}

if (saBotModeSelect) {
  saBotModeSelect.addEventListener('change', () => {
    const mode = saBotModeSelect.value;
    if (mode === 'byok_openai') {
      saBotProviderSelect.value = 'openai';
      if (!saBotModelInput.value.trim() || saBotModelInput.value.includes('gemini')) {
        saBotModelInput.value = 'gpt-4o-mini';
      }
    } else if (mode === 'byok_gemini' || mode === 'trial_10' || mode === 'managed_plan') {
      saBotProviderSelect.value = 'gemini';
      if (!saBotModelInput.value.trim() || saBotModelInput.value.includes('gpt')) {
        saBotModelInput.value = 'gemini-2.5-flash';
      }
    }
  });
}

if (saBotProviderSelect) {
  saBotProviderSelect.addEventListener('change', () => {
    if (saBotProviderSelect.value === 'openai' && saBotModelInput.value.includes('gemini')) {
      saBotModelInput.value = 'gpt-4o-mini';
    } else if (saBotProviderSelect.value === 'gemini' && saBotModelInput.value.includes('gpt')) {
      saBotModelInput.value = 'gemini-2.5-flash';
    }
  });
}

if (saBtnResetTrial) {
  saBtnResetTrial.addEventListener('click', () => {
    if (saBotTrialUsedInput) saBotTrialUsedInput.value = '0';
  });
}

if (saBtnToggleKey) {
  saBtnToggleKey.addEventListener('click', () => {
    const isHidden = saBotApiKeyInput.type === 'password';
    saBotApiKeyInput.type = isHidden ? 'text' : 'password';
    saBtnToggleKey.textContent = isHidden ? 'Ocultar' : 'Ver';
  });
}

if (saBtnTestKey) {
  saBtnTestKey.addEventListener('click', async () => {
    const apiKey = saBotApiKeyInput.value.trim();
    if (!apiKey) {
      saBotTestFeedback.textContent = 'Pega una llave API en el campo para probarla antes de guardar.';
      saBotTestFeedback.className = 'alert alert--error';
      return;
    }

    saBtnTestKey.disabled = true;
    const orig = saBtnTestKey.textContent;
    saBtnTestKey.textContent = 'Probando llave...';
    saBotTestFeedback.textContent = 'Conectando con el proveedor...';
    saBotTestFeedback.className = 'alert alert--info';

    try {
      const res = await fetch('/api/superadmin/bot-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'test_key',
          provider: saBotProviderSelect.value,
          model: saBotModelInput.value.trim(),
          apiKey,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        saBotTestFeedback.textContent = `✓ ${data.message || 'Llave válida y activa.'}`;
        saBotTestFeedback.className = 'alert alert--success';
      } else {
        saBotTestFeedback.textContent = data.message || data.error || 'La llave falló la prueba.';
        saBotTestFeedback.className = 'alert alert--error';
      }
    } catch {
      saBotTestFeedback.textContent = 'Error de conexión al probar la llave.';
      saBotTestFeedback.className = 'alert alert--error';
    } finally {
      saBtnTestKey.disabled = false;
      saBtnTestKey.textContent = orig;
    }
  });
}

if (saBtnRevokeKey) {
  saBtnRevokeKey.addEventListener('click', async () => {
    if (!editingBotStore) return;
    const ok = window.confirm(
      `¿Revocar la llave personal de "${editingBotStore.name}" y volverla a modo prueba (trial_10)?`
    );
    if (!ok) return;

    saBtnRevokeKey.disabled = true;
    try {
      const res = await fetch('/api/superadmin/bot-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          storeId: editingBotStore.store_id,
          revoke_key: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        saBotError.textContent = data.error || 'No se pudo revocar la llave.';
        saBotError.classList.remove('hidden');
        return;
      }

      closeBotAiModal();
      showToast('Llave revocada y tienda devuelta a prueba.', 'success');
      await loadBotConfigs();
    } catch {
      saBotError.textContent = 'Error de conexión al revocar la llave.';
      saBotError.classList.remove('hidden');
    } finally {
      saBtnRevokeKey.disabled = false;
    }
  });
}

if (saFormBotAi) {
  saFormBotAi.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editingBotStore) return;

    saBotError.textContent = '';
    saBotError.classList.add('hidden');
    saBtnSaveBot.disabled = true;
    const orig = saBtnSaveBot.textContent;
    saBtnSaveBot.textContent = 'Guardando...';

    try {
      const payload = {
        storeId: editingBotStore.store_id,
        ai_mode: saBotModeSelect.value,
        ai_provider: saBotProviderSelect.value,
        ai_model: saBotModelInput.value.trim(),
        trial_limit: Number(saBotTrialLimitInput.value),
        trial_used: Number(saBotTrialUsedInput.value),
      };
      const typedKey = saBotApiKeyInput.value.trim();
      if (typedKey) {
        payload.apiKey = typedKey;
      }

      const res = await fetch('/api/superadmin/bot-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        saBotError.textContent = data.error || 'No se pudo guardar la configuración.';
        saBotError.classList.remove('hidden');
        return;
      }

      closeBotAiModal();
      showToast('Configuración de IA guardada y cifrada.', 'success');
      await loadBotConfigs();
    } catch {
      saBotError.textContent = 'Error de conexión al guardar la configuración.';
      saBotError.classList.remove('hidden');
    } finally {
      saBtnSaveBot.disabled = false;
      saBtnSaveBot.textContent = orig;
    }
  });
}

if (saBotSearchInput) {
  saBotSearchInput.addEventListener('input', renderBotConfigTable);
}

searchInput.addEventListener('input', renderTable);
btnRefresh.addEventListener('click', loadSuperAdminData);
btnLogout.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.location.replace('/login');
});

loadSuperAdminData();
