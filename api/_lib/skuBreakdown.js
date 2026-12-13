/**
 * Utilidad compartida en backend para desglosar los ítems de un pedido en filas por SKU
 * atribuyendo proporcionalmente el ingreso de cada combo + el recargo exacto al sabor correspondiente.
 */

function formatBogotaDate(isoOrDate) {
  const date = isoOrDate ? new Date(isoOrDate) : new Date();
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

export function buildSkuBreakdownRows({ order, items }) {
  const fecha = formatBogotaDate(order.confirmed_at || order.created_at);
  const rows = [];

  for (const item of items || []) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = Math.max(0, Number(item.unit_price_cop) || 0);

    if (item.item_type === 'combo' && Array.isArray(item.selected_components) && item.selected_components.length > 0) {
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
          rows.push({
            Fecha: fecha,
            Codigo_Pedido: order.order_code,
            Cliente: order.customer_name,
            Sabor_Producto: comp.name || 'Sabor',
            Origen: `Combo: ${item.item_name_snapshot}`,
            Unidades: Number(comp.quantity) * qty,
            Ingreso_Atribuido_COP: shares[idx],
            Medio_Pago: order.payment_method,
          });
        });
      } else {
        const pickTotal = comps.reduce((acc, c) => acc + Number(c.quantity), 0);
        const surchargePerCombo = comps.reduce(
          (acc, c) => acc + Math.max(0, Number(c.surcharge_cop) || 0) * Number(c.quantity),
          0
        );
        const baseTotalAllCombos = Math.max(0, (unitPrice - surchargePerCombo) * qty);

        // Reparto entero exacto sin pérdida por redondeo
        const shares = comps.map((c) =>
          Math.floor((baseTotalAllCombos * Number(c.quantity)) / Math.max(1, pickTotal))
        );
        let remainder = baseTotalAllCombos - shares.reduce((a, b) => a + b, 0);
        for (let i = 0; i < shares.length && remainder > 0; i += 1) {
          shares[i] += 1;
          remainder -= 1;
        }

        comps.forEach((comp, idx) => {
          const compUnits = Number(comp.quantity) * qty;
          const exactSurcharge = Math.max(0, Number(comp.surcharge_cop) || 0) * compUnits;
          const attributedCop = shares[idx] + exactSurcharge;

          rows.push({
            Fecha: fecha,
            Codigo_Pedido: order.order_code,
            Cliente: order.customer_name,
            Sabor_Producto: comp.name || 'Sabor',
            Origen: `Combo: ${item.item_name_snapshot}`,
            Unidades: compUnits,
            Ingreso_Atribuido_COP: attributedCop,
            Medio_Pago: order.payment_method,
          });
        });
      }
    } else {
      rows.push({
        Fecha: fecha,
        Codigo_Pedido: order.order_code,
        Cliente: order.customer_name,
        Sabor_Producto: item.item_name_snapshot,
        Origen: 'Suelto',
        Unidades: qty,
        Ingreso_Atribuido_COP: unitPrice * qty,
        Medio_Pago: order.payment_method,
      });
    }
  }

  return rows;
}
