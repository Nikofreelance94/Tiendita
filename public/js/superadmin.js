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

searchInput.addEventListener('input', renderTable);
btnRefresh.addEventListener('click', loadSuperAdminData);
btnLogout.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.location.replace('/login');
});

loadSuperAdminData();
