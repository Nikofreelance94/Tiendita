import { formatCOP } from './adminCatalog.js';
import {
  hideGlobalLoader,
  showGlobalLoader,
  showSuccessFeedback,
} from './lottiePlayer.js';

function formatBogotaYMD(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function computePresetRange(preset) {
  const now = new Date();
  const today = formatBogotaYMD(now);

  if (preset === 'today') {
    return { from: today, to: today };
  }
  if (preset === 'month') {
    return { from: `${today.slice(0, 8)}01`, to: today };
  }
  // '7d' por defecto
  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  return { from: formatBogotaYMD(weekAgo), to: today };
}

function formatBogotaDateTime(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      day: '2-digit',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Controlador de la pestaña Pedidos (Bandeja + Confirmación Atómica + KPIs por rango de fechas).
 */
export function createOrdersManager({ showToast, onInventoryChanged, onGoToCatalog }) {
  const rangeCaptionEl = document.getElementById('orders-range-caption');
  const btnRefresh = document.getElementById('btn-refresh-orders');
  const rangePresetBtns = Array.from(document.querySelectorAll('.date-presets [data-range]'));
  const customRangeForm = document.getElementById('orders-custom-range');
  const dateFromInput = document.getElementById('orders-date-from');
  const dateToInput = document.getElementById('orders-date-to');

  // KPIs
  const kpiTotalConfirmed = document.getElementById('kpi-total-confirmed');
  const kpiConfirmedSub = document.getElementById('kpi-confirmed-sub');
  const kpiCountsMain = document.getElementById('kpi-counts-main');
  const kpiCountsSub = document.getElementById('kpi-counts-sub');
  const kpiSellThrough = document.getElementById('kpi-sell-through');
  const kpiSellThroughFill = document.getElementById('kpi-sell-through-fill');
  const kpiSellThroughSub = document.getElementById('kpi-sell-through-sub');
  const kpiPaymentsWrap = document.getElementById('kpi-payments-wrap');
  const packingTotalUnits = document.getElementById('packing-total-units');
  const packingSummaryList = document.getElementById('packing-summary-list');

  // Filtros y lista de pedidos
  const statusFilterBtns = Array.from(
    document.querySelectorAll('#orders-status-filters [data-status]')
  );
  const ordersListEl = document.getElementById('orders-list');
  const navPendingBadge = document.getElementById('nav-pending-badge');
  const tabCountOrders = document.getElementById('tab-count-orders');
  const btnExportCsvDetail = document.getElementById('btn-export-csv-detail');
  const btnExportCsvSummary = document.getElementById('btn-export-csv-summary');

  function csvCell(val) {
    let s = String(val ?? '');
    // Protección contra CSV Formula Injection (Excel / Google Sheets)
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function downloadCsvUtf8(filename, rowsMatrix) {
    const csvBody = rowsMatrix.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function expandOrderToSkuRows(order) {
    const fecha = formatBogotaYMD(new Date(order.confirmed_at || order.created_at));
    const statusLabel =
      order.status === 'confirmed'
        ? 'Confirmado'
        : order.status === 'cancelled'
          ? 'Cancelado'
          : 'Pendiente';
    const out = [];

    for (const item of order.items || []) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Math.max(0, Number(item.unit_price_cop) || 0);

      if (
        item.item_type === 'combo' &&
        Array.isArray(item.selected_components) &&
        item.selected_components.length > 0
      ) {
        const comps = item.selected_components.filter((c) => Number(c?.quantity) > 0);
        const isDynamic = comps.some((c) => c.pricing_mode === 'dynamic');
        const totalLineCop = unitPrice * qty;

        if (isDynamic) {
          const weights = comps.map((c) => Math.max(0, Number(c.price_cop) || 0) * Number(c.quantity));
          const totalWeight = weights.reduce((a, b) => a + b, 0);
          const pickTotal = comps.reduce((acc, c) => acc + Number(c.quantity), 0);

          const shares = comps.map((c, idx) =>
            totalWeight > 0
              ? Math.floor((totalLineCop * weights[idx]) / totalWeight)
              : Math.floor((totalLineCop * Number(c.quantity)) / Math.max(1, pickTotal))
          );
          let remainder = totalLineCop - shares.reduce((a, b) => a + b, 0);
          for (let i = 0; i < shares.length && remainder > 0; i += 1) {
            shares[i] += 1;
            remainder -= 1;
          }

          comps.forEach((comp, idx) => {
            out.push([
              fecha,
              order.order_code,
              order.customer_name,
              comp.name || 'Producto',
              `Combo: ${item.item_name_snapshot}`,
              Number(comp.quantity) * qty,
              shares[idx],
              order.payment_method,
              statusLabel,
            ]);
          });
        } else {
          const pickTotal = comps.reduce((acc, c) => acc + Number(c.quantity), 0);
          const surchargePerCombo = comps.reduce(
            (acc, c) => acc + Math.max(0, Number(c.surcharge_cop) || 0) * Number(c.quantity),
            0
          );
          const baseTotalAll = Math.max(0, (unitPrice - surchargePerCombo) * qty);

          const shares = comps.map((c) =>
            Math.floor((baseTotalAll * Number(c.quantity)) / Math.max(1, pickTotal))
          );
          let remainder = baseTotalAll - shares.reduce((a, b) => a + b, 0);
          for (let i = 0; i < shares.length && remainder > 0; i += 1) {
            shares[i] += 1;
            remainder -= 1;
          }

          comps.forEach((comp, idx) => {
            const compUnits = Number(comp.quantity) * qty;
            const exactSurcharge = Math.max(0, Number(comp.surcharge_cop) || 0) * compUnits;
            out.push([
              fecha,
              order.order_code,
              order.customer_name,
              comp.name || 'Producto',
              `Combo: ${item.item_name_snapshot}`,
              compUnits,
              shares[idx] + exactSurcharge,
              order.payment_method,
              statusLabel,
            ]);
          });
        }
      } else {
        out.push([
          fecha,
          order.order_code,
          order.customer_name,
          item.item_name_snapshot,
          'Suelto',
          qty,
          unitPrice * qty,
          order.payment_method,
          statusLabel,
        ]);
      }
    }

    return out;
  }

  let currentStore = null;
  let activePreset = '7d';
  let activeRange = computePresetRange('7d');
  let activeStatus = 'all';
  let latestOrders = [];
  let latestKpis = null;

  function updatePresetButtons() {
    for (const btn of rangePresetBtns) {
      btn.classList.toggle('is-active', btn.dataset.range === activePreset);
    }
    customRangeForm.classList.toggle('hidden', activePreset !== 'custom');
    dateFromInput.value = activeRange.from;
    dateToInput.value = activeRange.to;
  }

  function updateStatusFilterLabels(counts = { pending: 0, confirmed: 0, cancelled: 0 }) {
    const total = counts.pending + counts.confirmed + counts.cancelled;
    const labels = {
      all: `Todos (${total})`,
      pending: `Pendientes (${counts.pending})`,
      confirmed: `Confirmados (${counts.confirmed})`,
      cancelled: `Cancelados (${counts.cancelled})`,
    };
    for (const btn of statusFilterBtns) {
      const st = btn.dataset.status;
      btn.textContent = labels[st] || st;
      btn.classList.toggle('is-active', st === activeStatus);
    }

    if (navPendingBadge) {
      navPendingBadge.textContent = String(counts.pending);
      navPendingBadge.classList.toggle('hidden', counts.pending <= 0);
    }
    if (tabCountOrders) {
      tabCountOrders.textContent = String(total);
    }
  }

  function renderKpis(kpis, range) {
    latestKpis = kpis;
    rangeCaptionEl.textContent =
      range.from === range.to
        ? `Periodo: ${range.from}`
        : `Periodo: ${range.from} al ${range.to}`;

    const counts = kpis.counts || { pending: 0, confirmed: 0, cancelled: 0 };
    updateStatusFilterLabels(counts);

    kpiTotalConfirmed.textContent = formatCOP(kpis.total_confirmed_cop || 0);
    kpiConfirmedSub.textContent = `${counts.confirmed} ${counts.confirmed === 1 ? 'pedido confirmado' : 'pedidos confirmados'}`;

    kpiCountsMain.textContent = `${counts.pending} / ${counts.confirmed}`;
    kpiCountsSub.textContent = `${counts.pending} pendientes · ${counts.cancelled} cancelados`;

    const pct = Number(kpis.sell_through_pct) || 0;
    kpiSellThrough.textContent = `${pct}%`;
    kpiSellThroughFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    kpiSellThroughSub.textContent = `${kpis.units_sold_range || 0} vendidas · ${kpis.current_stock_total || 0} en stock actual`;

    // Desglose por medio de pago
    kpiPaymentsWrap.innerHTML = '';
    const byPayment = Array.isArray(kpis.by_payment_method) ? kpis.by_payment_method : [];
    if (byPayment.length === 0) {
      kpiPaymentsWrap.innerHTML =
        '<span class="field__hint">Sin ventas confirmadas en este rango para desglosar por medio de pago.</span>';
    } else {
      for (const row of byPayment) {
        const pill = document.createElement('div');
        pill.className = 'payment-stat';
        const labelSpan = document.createElement('span');
        labelSpan.textContent = `${row.payment_method} (${row.orders_count})`;
        const totalStrong = document.createElement('strong');
        totalStrong.textContent = formatCOP(row.total_cop);
        pill.append(labelSpan, totalStrong);
        kpiPaymentsWrap.appendChild(pill);
      }
    }

    // Lista de empaque por producto
    const packing = Array.isArray(kpis.packing_summary) ? kpis.packing_summary : [];
    const totalUnits = packing.reduce((acc, p) => acc + (p.total_qty || 0), 0);
    packingTotalUnits.textContent = String(totalUnits);
    packingSummaryList.innerHTML = '';

    if (packing.length === 0) {
      packingSummaryList.innerHTML =
        '<div class="field__hint">Todavía no hay pedidos confirmados en este rango para armar la lista de empaque.</div>';
    } else {
      for (const sku of packing) {
        const row = document.createElement('div');
        row.className = 'packing-row';

        const left = document.createElement('div');
        const nameStrong = document.createElement('strong');
        nameStrong.textContent = `${sku.name}: ${sku.total_qty} ${sku.total_qty === 1 ? 'unidad' : 'unidades'}`;
        left.appendChild(nameStrong);

        const right = document.createElement('span');
        right.className = 'field__hint';
        right.textContent = `(${sku.loose_qty} sueltas + ${sku.combo_qty} en combos)`;

        row.append(left, right);
        packingSummaryList.appendChild(row);
      }
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderOrders(orders) {
    latestOrders = orders;
    ordersListEl.innerHTML = '';

    if (!orders || orders.length === 0) {
      ordersListEl.innerHTML =
        '<div class="empty-state">No hay pedidos que coincidan con este filtro y rango de fechas.</div>';
      return;
    }

    for (const order of orders) {
      const isPending = order.status === 'pending';
      const hasConflict = isPending && Boolean(order.has_stock_conflict);

      const card = document.createElement('article');
      card.className = `order-card${hasConflict ? ' order-card--conflict' : ''}`;

      // Encabezado
      const head = document.createElement('div');
      head.className = 'order-card__head';

      const headLeft = document.createElement('div');
      headLeft.style.display = 'flex';
      headLeft.style.alignItems = 'center';
      headLeft.style.gap = '8px';
      headLeft.style.flexWrap = 'wrap';

      const codeEl = document.createElement('span');
      codeEl.className = 'order-code';
      codeEl.textContent = order.order_code;

      const statusBadge = document.createElement('span');
      statusBadge.className = `order-status order-status--${order.status}`;
      statusBadge.textContent =
        order.status === 'pending'
          ? 'Pendiente'
          : order.status === 'confirmed'
            ? 'Confirmado'
            : 'Cancelado';

      headLeft.append(codeEl, statusBadge);

      if (hasConflict) {
        const conflictBadge = document.createElement('span');
        conflictBadge.className = 'order-status order-status--conflict';
        conflictBadge.textContent = '⚠ Stock insuficiente';
        headLeft.appendChild(conflictBadge);
      }

      const dateEl = document.createElement('span');
      dateEl.className = 'field__hint';
      dateEl.textContent = formatBogotaDateTime(order.created_at);

      head.append(headLeft, dateEl);

      // Meta cliente + medio de pago + total
      const meta = document.createElement('div');
      meta.className = 'order-meta';

      const metaLeft = document.createElement('div');
      const custStrong = document.createElement('strong');
      custStrong.textContent = order.customer_name || '';
      const pmTag = document.createElement('span');
      pmTag.className = 'mini-tag';
      pmTag.textContent = order.payment_method || '';
      metaLeft.append(custStrong, document.createTextNode(' · '), pmTag);

      const totalEl = document.createElement('span');
      totalEl.className = 'order-total';
      totalEl.textContent = formatCOP(order.total_cop);

      meta.append(metaLeft, totalEl);

      // Detalle de ítems y productos de combos
      const itemsBox = document.createElement('div');
      itemsBox.className = 'order-items-box';

      for (const item of order.items || []) {
        const lineWrap = document.createElement('div');
        const mainLine = document.createElement('div');
        mainLine.className = 'order-item-line__main';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = `${item.quantity}× ${item.item_name_snapshot}`;

        const subtotalSpan = document.createElement('span');
        subtotalSpan.textContent = formatCOP((item.unit_price_cop || 0) * (item.quantity || 1));

        mainLine.append(nameSpan, subtotalSpan);
        lineWrap.appendChild(mainLine);

        if (item.item_type === 'combo' && Array.isArray(item.selected_components) && item.selected_components.length > 0) {
          const ul = document.createElement('ul');
          ul.className = 'order-item-components';
          for (const comp of item.selected_components) {
            const li = document.createElement('li');
            let extra = '';
            if (comp.pricing_mode === 'dynamic') {
              extra = ` (${formatCOP(comp.price_cop)} c/u)`;
            } else if (comp.surcharge_cop > 0) {
              extra = ` (+${formatCOP(comp.surcharge_cop)} c/u)`;
            }
            li.textContent = `${comp.quantity}× ${comp.name}${extra}`;
            ul.appendChild(li);
          }
          lineWrap.appendChild(ul);
        }

        itemsBox.appendChild(lineWrap);
      }

      card.append(head, meta, itemsBox);

      // Detalle de conflicto de stock si aplica
      if (hasConflict && Array.isArray(order.missing_items) && order.missing_items.length > 0) {
        const conflictBox = document.createElement('div');
        conflictBox.className = 'order-conflict-box';
        const heading = document.createElement('strong');
        heading.textContent = 'Faltante de inventario para confirmar:';
        conflictBox.appendChild(heading);

        for (const miss of order.missing_items) {
          const line = document.createElement('span');
          line.textContent = `• ${miss.name}: requiere ${miss.required}, disponible ${miss.available} (faltan ${miss.shortage})`;
          conflictBox.appendChild(line);
        }
        card.appendChild(conflictBox);
      }

      // Acciones solo en pedidos pendientes
      if (isPending) {
        const actions = document.createElement('div');
        actions.className = 'order-card__actions';

        const btnConfirm = document.createElement('button');
        btnConfirm.type = 'button';
        btnConfirm.className = 'btn btn--primary btn--sm';
        btnConfirm.textContent = 'Confirmar y descontar stock';
        btnConfirm.disabled = hasConflict;
        btnConfirm.addEventListener('click', () => handleConfirmOrder(order, btnConfirm));

        actions.appendChild(btnConfirm);

        if (hasConflict && typeof onGoToCatalog === 'function') {
          const btnAdjust = document.createElement('button');
          btnAdjust.type = 'button';
          btnAdjust.className = 'btn btn--secondary btn--sm';
          btnAdjust.textContent = 'Ajustar stock en Catálogo';
          btnAdjust.addEventListener('click', () => onGoToCatalog());
          actions.appendChild(btnAdjust);
        }

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'btn btn--danger-outline btn--sm';
        btnCancel.textContent = 'Cancelar';
        btnCancel.addEventListener('click', () => handleCancelOrder(order, btnCancel));

        actions.appendChild(btnCancel);
        card.appendChild(actions);
      } else if (order.status === 'confirmed' && order.confirmed_at) {
        const confNote = document.createElement('span');
        confNote.className = 'field__hint';
        confNote.textContent = `Confirmado el ${formatBogotaDateTime(order.confirmed_at)} · Inventario descontado`;
        card.appendChild(confNote);
      }

      ordersListEl.appendChild(card);
    }
  }

  async function handleConfirmOrder(order, btn) {
    const ok = window.confirm(
      `¿Confirmar ${order.order_code} de ${order.customer_name} por ${formatCOP(order.total_cop)} y descontar el inventario ahora?`
    );
    if (!ok) return;

    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = 'Confirmando...';

    try {
      const res = await fetch('/api/orders/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: currentStore.id,
          order_id: order.id,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'No se pudo confirmar el pedido.', 'error');
        await reloadOrders();
        return;
      }

      showSuccessFeedback(
        `Pedido ${order.order_code} confirmado`,
        'El inventario se descontó automáticamente.',
        2400
      );
      showToast(`Pedido ${order.order_code} confirmado e inventario descontado.`, 'success');
      await reloadOrders();
      if (typeof onInventoryChanged === 'function') {
        await onInventoryChanged();
      }
    } catch {
      showToast('Error de conexión al confirmar el pedido.', 'error');
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  async function handleCancelOrder(order, btn) {
    const ok = window.confirm(
      `¿Cancelar el pedido ${order.order_code} de ${order.customer_name}? No afectará el inventario.`
    );
    if (!ok) return;

    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = 'Cancelando...';

    try {
      const res = await fetch('/api/orders/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          store_id: currentStore.id,
          order_id: order.id,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'No se pudo cancelar el pedido.', 'error');
        btn.disabled = false;
        btn.textContent = prevText;
        return;
      }

      showToast(`Pedido ${order.order_code} cancelado.`, 'success');
      await reloadOrders();
    } catch {
      showToast('Error de conexión al cancelar el pedido.', 'error');
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  async function reloadOrders() {
    if (!currentStore) return;

    const params = new URLSearchParams({
      storeId: currentStore.id,
      from: activeRange.from,
      to: activeRange.to,
    });
    if (activeStatus !== 'all') {
      params.set('status', activeStatus);
    }

    ordersListEl.innerHTML = '<div class="empty-state">Cargando pedidos...</div>';
    showGlobalLoader('Cargando pedidos...');

    try {
      const res = await fetch(`/api/orders?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudieron cargar los pedidos.');
      }

      renderKpis(data.kpis, data.range);
      renderOrders(data.orders || []);
    } catch (err) {
      ordersListEl.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'alert alert--error';
      errBox.textContent = err?.message || 'No se pudieron cargar los pedidos.';
      ordersListEl.appendChild(errBox);
    } finally {
      hideGlobalLoader();
    }
  }

  // Eventos de rango de fechas
  for (const btn of rangePresetBtns) {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.range;
      activePreset = preset;
      if (preset !== 'custom') {
        activeRange = computePresetRange(preset);
        updatePresetButtons();
        reloadOrders();
      } else {
        updatePresetButtons();
      }
    });
  }

  customRangeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const from = dateFromInput.value;
    const to = dateToInput.value;
    if (!from || !to) return;
    if (from > to) {
      showToast('La fecha inicial no puede ser mayor que la fecha final.', 'error');
      return;
    }
    activeRange = { from, to };
    reloadOrders();
  });

  // Eventos de filtro de estado
  for (const btn of statusFilterBtns) {
    btn.addEventListener('click', () => {
      activeStatus = btn.dataset.status || 'all';
      if (latestKpis?.counts) updateStatusFilterLabels(latestKpis.counts);
      reloadOrders();
    });
  }

  btnRefresh.addEventListener('click', () => reloadOrders());

  // Exportación CSV 1 — Detalle por SKU (UTF-8 con BOM para Excel/Sheets)
  if (btnExportCsvDetail) {
    btnExportCsvDetail.addEventListener('click', () => {
      if (!currentStore || !latestOrders.length) {
        showToast('No hay pedidos en este rango para exportar.', 'error');
        return;
      }
      const header = [
        'Fecha',
        'Codigo_Pedido',
        'Cliente',
        'Producto',
        'Origen',
        'Unidades',
        'Ingreso_Atribuido_COP',
        'Medio_Pago',
        'Estado',
      ];
      const rows = [header];
      for (const order of latestOrders) {
        rows.push(...expandOrderToSkuRows(order));
      }
      downloadCsvUtf8(
        `${currentStore.slug}-detalle-sku-${activeRange.from}_a_${activeRange.to}.csv`,
        rows
      );
      showToast('Detalle por producto descargado (CSV).', 'success');
    });
  }

  // Exportación CSV 2 — Resumen del periodo (por producto + por medio de pago)
  if (btnExportCsvSummary) {
    btnExportCsvSummary.addEventListener('click', () => {
      if (!currentStore || !latestKpis) {
        showToast('No hay datos del periodo para exportar.', 'error');
        return;
      }
      const packing = latestKpis.packing_summary || [];
      const payments = latestKpis.by_payment_method || [];
      if (packing.length === 0 && payments.length === 0) {
        showToast('No hay pedidos confirmados en este rango para el resumen.', 'error');
        return;
      }

      const rows = [
        [
          'Producto',
          'Unidades_Sueltas',
          'Unidades_En_Combos',
          'Total_Unidades',
          'Ingreso_Real_COP',
        ],
      ];
      let sumLoose = 0;
      let sumCombo = 0;
      let sumTotal = 0;
      let sumRev = 0;

      for (const sku of packing) {
        sumLoose += sku.loose_qty || 0;
        sumCombo += sku.combo_qty || 0;
        sumTotal += sku.total_qty || 0;
        sumRev += sku.revenue_cop || 0;
        rows.push([
          sku.name,
          sku.loose_qty || 0,
          sku.combo_qty || 0,
          sku.total_qty || 0,
          sku.revenue_cop || 0,
        ]);
      }
      rows.push(['TOTAL PRODUCTOS', sumLoose, sumCombo, sumTotal, sumRev]);
      rows.push([]);
      rows.push(['Medio_Pago', 'Pedidos_Confirmados', 'Total_COP']);
      for (const pm of payments) {
        rows.push([pm.payment_method, pm.orders_count, pm.total_cop]);
      }
      rows.push([
        'TOTAL CONFIRMADO',
        latestKpis.counts?.confirmed || 0,
        latestKpis.total_confirmed_cop || 0,
      ]);

      downloadCsvUtf8(
        `${currentStore.slug}-resumen-${activeRange.from}_a_${activeRange.to}.csv`,
        rows
      );
      showToast('Resumen del periodo descargado (CSV).', 'success');
    });
  }

  updatePresetButtons();

  return {
    async loadStore(store) {
      currentStore = store;
      activePreset = '7d';
      activeRange = computePresetRange('7d');
      activeStatus = 'all';
      updatePresetButtons();
      await reloadOrders();
    },
    reload: reloadOrders,
  };
}
