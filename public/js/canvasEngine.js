/**
 * Tiendita — Motor Gráfico HTML5 Canvas 2D (1080 × 1920 px)
 * 100% cliente, cero librerías externas.
 * - 3 plantillas dinámicas (Productos, ¡Últimas unidades!, Destacado / Promo)
 * - Zonas seguras de WhatsApp Status e Instagram Stories (top >= 180px, bottom >= 220px)
 * - Modo Fondo Propio (Canva) con tarjeta glass/sólida, opacidad y posición vertical
 * - Firma obligatoria en todas las piezas: "Creado con Tiendita · Desarrollado por Nikofreelance"
 */

import { getContrastTextColor, hexToRgb } from './imageProcessor.js';

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;

const SAFE_TOP = 190;
const SAFE_BOTTOM = 1690; // Deja 230px libres abajo (>= 220px)
const MANDATORY_SIGNATURE = 'Creado con Tiendita · Desarrollado por Nikofreelance';
const PUBLIC_SHORT_DOMAIN = 'tiendita.nikofreelance.app';

const ARCHETYPE_STYLES = {
  artesanal: {
    displayFont: 'Fraunces',
    bodyFont: 'Plus Jakarta Sans',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap',
    cardRadius: 34,
    itemRadius: 24,
    pillRadius: 999,
    hardShadow: false,
    borderWidth: 2,
  },
  minimal: {
    displayFont: 'Space Grotesk',
    bodyFont: 'Inter',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap',
    cardRadius: 14,
    itemRadius: 10,
    pillRadius: 10,
    hardShadow: false,
    borderWidth: 2,
  },
  vibrante: {
    displayFont: 'Syne',
    bodyFont: 'DM Sans',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=DM+Sans:wght@500;700;800&family=Syne:wght@700;800&display=swap',
    cardRadius: 26,
    itemRadius: 18,
    pillRadius: 18,
    hardShadow: true,
    borderWidth: 4,
  },
  pastel: {
    displayFont: 'Playfair Display',
    bodyFont: 'Quicksand',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Quicksand:wght@600;700&display=swap',
    cardRadius: 46,
    itemRadius: 30,
    pillRadius: 999,
    hardShadow: false,
    borderWidth: 2,
  },
};

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(amount) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(amount) || 0)))}`;
}

function hexToRgba(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

const loadedFontLinks = new Set();
const imageCache = new Map();

async function ensureFontsReady(archetypeId) {
  const style = ARCHETYPE_STYLES[archetypeId] || ARCHETYPE_STYLES.artesanal;

  if (!loadedFontLinks.has(archetypeId)) {
    const existing = document.querySelector(`link[href="${style.fontsUrl}"]`);
    if (!existing) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = style.fontsUrl;
      document.head.appendChild(link);
    }
    loadedFontLinks.add(archetypeId);
  }

  try {
    await Promise.all([
      document.fonts.load(`700 48px "${style.displayFont}"`),
      document.fonts.load(`700 32px "${style.bodyFont}"`),
      document.fonts.load(`500 28px "${style.bodyFont}"`),
    ]);
    await document.fonts.ready;
  } catch {
    // Continuar con fuentes disponibles si Google Fonts está lento
  }

  return style;
}

/**
 * Carga imágenes remotas sin contaminar el canvas (evita tainted canvas por caché sin CORS).
 */
async function loadImageSafe(url) {
  if (!url) return null;
  if (imageCache.has(url)) {
    return imageCache.get(url);
  }

  const promise = (async () => {
    try {
      let srcToLoad = url;
      let tempObjectUrl = null;

      if (/^https?:\/\//i.test(url)) {
        const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
        if (!res.ok) return null;
        const blob = await res.blob();
        tempObjectUrl = URL.createObjectURL(blob);
        srcToLoad = tempObjectUrl;
      }

      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = srcToLoad;
      });

      if (tempObjectUrl) {
        URL.revokeObjectURL(tempObjectUrl);
      }
      return img;
    } catch {
      imageCache.delete(url);
      return null;
    }
  })();

  imageCache.set(url, promise);
  return promise;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRoundedRect(ctx, x, y, w, h, r, fillStyle, shadow = null) {
  ctx.save();
  if (shadow) {
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = shadow.offsetX || 0;
    ctx.shadowOffsetY = shadow.offsetY || 0;
  }
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

function strokeRoundedRect(ctx, x, y, w, h, r, strokeStyle, lineWidth = 2) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawImageCover(ctx, img, x, y, w, h, radius = 0) {
  if (!img) return;
  ctx.save();
  if (radius > 0) {
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  const imgRatio = (img.naturalWidth || img.width || 1) / (img.naturalHeight || img.height || 1);
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  let drawX = x;
  let drawY = y;

  if (imgRatio > boxRatio) {
    drawH = h;
    drawW = h * imgRatio;
    drawX = x - (drawW - w) / 2;
  } else {
    drawW = w;
    drawH = w / imgRatio;
    drawY = y - (drawH - h) / 2;
  }

  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function drawImageContain(ctx, img, x, y, w, h) {
  if (!img) return;
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        // Agregar el resto truncado con elipsis en la última línea
        const rest = words.slice(i).join(' ');
        let clipped = rest;
        while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1).trimEnd();
        }
        lines.push(ctx.measureText(rest).width > maxWidth ? `${clipped}…` : rest);
        return lines;
      }
    }
  }
  lines.push(current);

  // Asegurar que ninguna línea individual desborde
  return lines.slice(0, maxLines).map((line) => {
    if (ctx.measureText(line).width <= maxWidth) return line;
    let c = line;
    while (c.length > 1 && ctx.measureText(`${c}…`).width > maxWidth) {
      c = c.slice(0, -1).trimEnd();
    }
    return `${c}…`;
  });
}

function drawCardWithArchetype(ctx, x, y, w, h, radius, bg, archStyle, borderColor) {
  if (archStyle.hardShadow) {
    fillRoundedRect(ctx, x + 10, y + 10, w, h, radius, '#18181B');
    fillRoundedRect(ctx, x, y, w, h, radius, bg);
    strokeRoundedRect(ctx, x, y, w, h, radius, '#18181B', archStyle.borderWidth);
  } else {
    fillRoundedRect(ctx, x, y, w, h, radius, bg, {
      color: 'rgba(28, 25, 23, 0.11)',
      blur: 32,
      offsetX: 0,
      offsetY: 14,
    });
    if (borderColor) {
      strokeRoundedRect(ctx, x, y, w, h, radius, borderColor, archStyle.borderWidth);
    }
  }
}

function drawNativeBackground(ctx, theme, archStyle, template) {
  const { primary, secondary, accent } = theme;
  const isUrgency = template === 'urgency';

  // Fondo base degradado suave
  const grad = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  if (isUrgency) {
    grad.addColorStop(0, primary);
    grad.addColorStop(1, '#18141A');
  } else {
    grad.addColorStop(0, secondary);
    grad.addColorStop(1, '#FFFFFF');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.save();
  if (isUrgency) {
    // Rayos diagonales sutiles y halo de acento para urgencia
    ctx.fillStyle = hexToRgba(accent, 0.22);
    ctx.beginPath();
    ctx.arc(CANVAS_WIDTH * 0.88, 260, 340, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hexToRgba(accent, 0.16);
    ctx.beginPath();
    ctx.arc(120, 1650, 320, 0, Math.PI * 2);
    ctx.fill();
  } else if (theme.archetype === 'minimal') {
    // Cuadrícula editorial ultra sutil
    ctx.strokeStyle = hexToRgba(primary, 0.06);
    ctx.lineWidth = 2;
    for (let x = 90; x < CANVAS_WIDTH; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_HEIGHT);
      ctx.stroke();
    }
    ctx.fillStyle = hexToRgba(primary, 0.08);
    ctx.fillRect(0, 0, CANVAS_WIDTH, 16);
    ctx.fillRect(0, CANVAS_HEIGHT - 16, CANVAS_WIDTH, 16);
  } else if (theme.archetype === 'vibrante') {
    // Bandas gráficas urbanas
    ctx.fillStyle = hexToRgba(accent, 0.14);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(CANVAS_WIDTH, 0);
    ctx.lineTo(CANVAS_WIDTH, 420);
    ctx.lineTo(0, 220);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = hexToRgba(primary, 0.1);
    ctx.beginPath();
    ctx.moveTo(0, 1580);
    ctx.lineTo(CANVAS_WIDTH, 1440);
    ctx.lineTo(CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.lineTo(0, CANVAS_HEIGHT);
    ctx.closePath();
    ctx.fill();
  } else {
    // Orgánico / Artesanal y Pastel: halos suaves en esquinas
    ctx.fillStyle = hexToRgba(primary, 0.1);
    ctx.beginPath();
    ctx.arc(960, 190, 360, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hexToRgba(accent, 0.11);
    ctx.beginPath();
    ctx.arc(110, 1680, 380, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHeaderBrand(ctx, { x, y, w, storeName, logoImg, title, subtitle, theme, archStyle, darkBg }) {
  const textColor = darkBg ? '#FFFFFF' : '#1C1917';
  const subColor = darkBg ? 'rgba(255,255,255,0.82)' : '#57534E';

  const logoSize = 112;
  const logoX = x + (w - logoSize) / 2;

  // Contenedor del logo
  fillRoundedRect(ctx, logoX, y, logoSize, logoSize, archStyle.itemRadius, 'rgba(255,255,255,0.95)', {
    color: 'rgba(28, 25, 23, 0.14)',
    blur: 20,
    offsetY: 8,
  });
  strokeRoundedRect(
    ctx,
    logoX,
    y,
    logoSize,
    logoSize,
    archStyle.itemRadius,
    hexToRgba(theme.primary, 0.2),
    2
  );

  if (logoImg) {
    drawImageContain(ctx, logoImg, logoX + 12, y + 12, logoSize - 24, logoSize - 24);
  } else {
    ctx.save();
    ctx.font = `700 54px "${archStyle.displayFont}", serif`;
    ctx.fillStyle = theme.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((storeName || 'T').trim().charAt(0).toUpperCase(), logoX + logoSize / 2, y + logoSize / 2 + 2);
    ctx.restore();
  }

  let cursorY = y + logoSize + 36;

  // Subtítulo / nombre de tienda
  if (subtitle) {
    ctx.save();
    ctx.font = `700 26px "${archStyle.bodyFont}", sans-serif`;
    ctx.fillStyle = subColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(subtitle.toUpperCase(), x + w / 2, cursorY);
    ctx.restore();
    cursorY += 42;
  }

  // Título principal editable
  ctx.save();
  ctx.font = `700 62px "${archStyle.displayFont}", serif`;
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const titleLines = wrapTextLines(ctx, title || 'Productos', w - 40, 2);
  for (const line of titleLines) {
    ctx.fillText(line, x + w / 2, cursorY);
    cursorY += 72;
  }
  ctx.restore();

  return cursorY + 10;
}

function drawCtaPill(ctx, { x, y, w, label, slug, theme, archStyle }) {
  const h = 92;
  const bg = theme.accent;
  const fg = getContrastTextColor(bg);
  const shortUrl = `${PUBLIC_SHORT_DOMAIN}/${slug || 'tu-tienda'}`;

  drawCardWithArchetype(ctx, x, y, w, h, archStyle.pillRadius, bg, archStyle, null);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.font = `800 30px "${archStyle.bodyFont}", sans-serif`;
  ctx.fillText(`${label} · ${shortUrl}`, x + w / 2, y + h / 2 + 1, w - 56);
  ctx.restore();

  return y + h;
}

function drawMandatoryFooter(ctx, archStyle, { hasCanvaBg, darkBg }) {
  const y = 1756;
  ctx.save();
  ctx.font = `600 24px "${archStyle.bodyFont}", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (hasCanvaBg) {
    const textW = ctx.measureText(MANDATORY_SIGNATURE).width;
    const pillW = textW + 46;
    const pillH = 48;
    fillRoundedRect(
      ctx,
      (CANVAS_WIDTH - pillW) / 2,
      y - pillH / 2,
      pillW,
      pillH,
      999,
      'rgba(20, 18, 17, 0.62)'
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  } else {
    ctx.fillStyle = darkBg ? 'rgba(255, 255, 255, 0.72)' : 'rgba(68, 64, 60, 0.74)';
  }

  ctx.fillText(MANDATORY_SIGNATURE, CANVAS_WIDTH / 2, y);
  ctx.restore();
}

function drawItemPhotoThumb(ctx, img, x, y, size, radius, theme, fallbackEmoji) {
  fillRoundedRect(ctx, x, y, size, size, radius, theme.secondary);
  if (img) {
    drawImageCover(ctx, img, x, y, size, size, radius);
  } else {
    ctx.save();
    ctx.font = `${Math.round(size * 0.44)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackEmoji, x + size / 2, y + size / 2 + 4);
    ctx.restore();
  }
  strokeRoundedRect(ctx, x, y, size, size, radius, hexToRgba(theme.primary, 0.16), 2);
}

// ========================================================
// PLANTILLA 1: PRODUCTOS
// ========================================================
async function renderMenuTemplate(ctx, { box, store, theme, archStyle, title, menuItems, canvaActive }) {
  const padX = 48;
  const contentX = box.x + padX;
  const contentW = box.w - padX * 2;
  const logoImg = await loadImageSafe(theme.logoUrl);

  let y = drawHeaderBrand(ctx, {
    x: contentX,
    y: box.y + 42,
    w: contentW,
    storeName: store.name,
    logoImg,
    title: title || 'Productos',
    subtitle: store.name,
    theme,
    archStyle,
    darkBg: false,
  });

  const ctaH = 92;
  const ctaY = box.y + box.h - ctaH - 42;
  const availH = Math.max(220, ctaY - y - 24);

  if (menuItems.length === 0) {
    fillRoundedRect(ctx, contentX, y + 40, contentW, 220, archStyle.itemRadius, hexToRgba(theme.secondary, 0.9));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#57534E';
    ctx.font = `700 32px "${archStyle.bodyFont}", sans-serif`;
    ctx.fillText('No hay productos con stock > 0 en este momento', contentX + contentW / 2, y + 150);
    ctx.restore();
  } else {
    const visibleItems = menuItems.slice(0, 8);
    const loadedPhotos = await Promise.all(visibleItems.map((it) => loadImageSafe(it.imageUrl)));
    const useTwoCols = visibleItems.length >= 6;

    if (!useTwoCols) {
      // Lista limpia de 1 columna (hasta 5 ítems con fotos grandes y gran legibilidad)
      const gap = 22;
      const rowH = Math.min(164, Math.floor((availH - gap * (visibleItems.length - 1)) / visibleItems.length));
      const totalListH = rowH * visibleItems.length + gap * (visibleItems.length - 1);
      let rowY = y + Math.max(0, Math.floor((availH - totalListH) / 2));

      for (let i = 0; i < visibleItems.length; i += 1) {
        const item = visibleItems[i];
        const photo = loadedPhotos[i];
        const rowBg = canvaActive ? 'rgba(255,255,255,0.92)' : '#FFFFFF';

        drawCardWithArchetype(
          ctx,
          contentX,
          rowY,
          contentW,
          rowH,
          archStyle.itemRadius,
          rowBg,
          archStyle,
          hexToRgba(theme.primary, 0.14)
        );

        const photoSize = rowH - 28;
        drawItemPhotoThumb(
          ctx,
          photo,
          contentX + 16,
          rowY + 14,
          photoSize,
          theme.archetype === 'pastel' ? photoSize / 2 : Math.min(20, archStyle.itemRadius),
          theme,
          item.kind === 'combo' ? '🎁' : '🛍️'
        );

        const textX = contentX + photoSize + 36;
        const rightColW = 210;
        const nameW = contentW - photoSize - rightColW - 56;

        // Nombre del producto/combo
        ctx.save();
        ctx.fillStyle = '#1C1917';
        ctx.font = `700 31px "${archStyle.bodyFont}", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const lines = wrapTextLines(ctx, item.name, nameW, 2);
        const nameStartY = lines.length === 1 ? rowY + rowH / 2 - 36 : rowY + rowH / 2 - 50;
        lines.forEach((line, idx) => {
          ctx.fillText(line, textX, nameStartY + idx * 38);
        });

        // Subtítulo (stock disponible)
        const pillText =
          item.kind === 'combo'
            ? `${item.stock} ${item.stock === 1 ? 'combo disp.' : 'combos disp.'}`
            : `${item.stock} ${item.stock === 1 ? 'unidad' : 'unidades'}`;
        const pillY = nameStartY + lines.length * 38 + 8;
        ctx.font = `700 22px "${archStyle.bodyFont}", sans-serif`;
        const pillW = ctx.measureText(pillText).width + 28;
        fillRoundedRect(ctx, textX, pillY, pillW, 36, 999, hexToRgba(theme.primary, 0.12));
        ctx.fillStyle = theme.primary;
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, textX + 14, pillY + 18);

        // Precio COP a la derecha
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = theme.primary;
        ctx.font = `800 36px "${archStyle.bodyFont}", sans-serif`;
        const priceLabel = item.kind === 'combo' ? `Desde ${formatCOP(item.price)}` : formatCOP(item.price);
        ctx.fillText(priceLabel, contentX + contentW - 24, rowY + rowH / 2);
        ctx.restore();

        rowY += rowH + gap;
      }
    } else {
      // Grilla de 2 columnas (6 a 8 ítems)
      const cols = 2;
      const rows = Math.ceil(visibleItems.length / cols);
      const gap = 20;
      const cellW = Math.floor((contentW - gap) / cols);
      const cellH = Math.min(220, Math.floor((availH - gap * (rows - 1)) / rows));
      const totalGridH = cellH * rows + gap * (rows - 1);
      const startY = y + Math.max(0, Math.floor((availH - totalGridH) / 2));

      for (let i = 0; i < visibleItems.length; i += 1) {
        const item = visibleItems[i];
        const photo = loadedPhotos[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = contentX + col * (cellW + gap);
        const cy = startY + row * (cellH + gap);

        drawCardWithArchetype(
          ctx,
          cx,
          cy,
          cellW,
          cellH,
          archStyle.itemRadius,
          canvaActive ? 'rgba(255,255,255,0.92)' : '#FFFFFF',
          archStyle,
          hexToRgba(theme.primary, 0.14)
        );

        const photoSize = Math.min(118, cellH - 36);
        drawItemPhotoThumb(
          ctx,
          photo,
          cx + 16,
          cy + Math.floor((cellH - photoSize) / 2),
          photoSize,
          theme.archetype === 'pastel' ? photoSize / 2 : 18,
          theme,
          item.kind === 'combo' ? '🎁' : '🛍️'
        );

        const tx = cx + photoSize + 30;
        const tw = cellW - photoSize - 44;

        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#1C1917';
        ctx.font = `700 25px "${archStyle.bodyFont}", sans-serif`;
        const lines = wrapTextLines(ctx, item.name, tw, 2);
        lines.forEach((line, idx) => {
          ctx.fillText(line, tx, cy + 24 + idx * 30);
        });

        ctx.fillStyle = theme.primary;
        ctx.font = `800 30px "${archStyle.bodyFont}", sans-serif`;
        ctx.fillText(formatCOP(item.price), tx, cy + cellH - 86);

        const stockTxt = `${item.stock} disp.`;
        ctx.font = `700 20px "${archStyle.bodyFont}", sans-serif`;
        const pw = ctx.measureText(stockTxt).width + 22;
        fillRoundedRect(ctx, tx, cy + cellH - 46, pw, 30, 999, hexToRgba(theme.primary, 0.12));
        ctx.fillStyle = theme.primary;
        ctx.textBaseline = 'middle';
        ctx.fillText(stockTxt, tx + 11, cy + cellH - 31);
        ctx.restore();
      }
    }

    if (menuItems.length > 8) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#57534E';
      ctx.font = `700 24px "${archStyle.bodyFont}", sans-serif`;
      ctx.fillText(`+ ${menuItems.length - 8} opciones más en el catálogo`, contentX + contentW / 2, ctaY - 18);
      ctx.restore();
    }
  }

  drawCtaPill(ctx, {
    x: contentX,
    y: ctaY,
    w: contentW,
    label: 'Pide aquí',
    slug: store.slug,
    theme,
    archStyle,
  });
}

// ========================================================
// PLANTILLA 2: ¡ÚLTIMAS UNIDADES!
// ========================================================
async function renderUrgencyTemplate(
  ctx,
  { box, store, theme, archStyle, title, lowStockProducts, threshold, canvaActive }
) {
  const padX = 48;
  const contentX = box.x + padX;
  const contentW = box.w - padX * 2;
  const darkSurface = !canvaActive;
  const logoImg = await loadImageSafe(theme.logoUrl);

  // Badge superior de urgencia
  const badgeText = `⚡ ¡QUEDAN ${threshold} O MENOS!`;
  ctx.save();
  ctx.font = `800 26px "${archStyle.bodyFont}", sans-serif`;
  const badgeW = ctx.measureText(badgeText).width + 52;
  const badgeX = contentX + (contentW - badgeW) / 2;
  const badgeY = box.y + 34;
  fillRoundedRect(ctx, badgeX, badgeY, badgeW, 56, 999, theme.accent);
  ctx.fillStyle = getContrastTextColor(theme.accent);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + 29);
  ctx.restore();

  let y = drawHeaderBrand(ctx, {
    x: contentX,
    y: badgeY + 76,
    w: contentW,
    storeName: store.name,
    logoImg,
    title: title || '¡Últimas unidades!',
    subtitle: store.name,
    theme,
    archStyle,
    darkBg: darkSurface,
  });

  const ctaH = 92;
  const ctaY = box.y + box.h - ctaH - 42;
  const availH = Math.max(220, ctaY - y - 24);

  const visible = lowStockProducts.slice(0, 5);
  if (visible.length === 0) {
    fillRoundedRect(
      ctx,
      contentX,
      y + 60,
      contentW,
      240,
      archStyle.itemRadius,
      darkSurface ? 'rgba(255,255,255,0.12)' : hexToRgba(theme.secondary, 0.9)
    );
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = darkSurface ? '#FFFFFF' : '#44403C';
    ctx.font = `700 32px "${archStyle.bodyFont}", sans-serif`;
    ctx.fillText(`Sin productos con stock entre 1 y ${threshold}.`, contentX + contentW / 2, y + 160);
    ctx.font = `500 25px "${archStyle.bodyFont}", sans-serif`;
    ctx.fillText('Sube el umbral de unidades para incluir más productos.', contentX + contentW / 2, y + 210);
    ctx.restore();
  } else {
    const photos = await Promise.all(visible.map((p) => loadImageSafe(p.image_url)));
    const gap = 22;
    const rowH = Math.min(168, Math.floor((availH - gap * (visible.length - 1)) / visible.length));
    const totalH = rowH * visible.length + gap * (visible.length - 1);
    let rowY = y + Math.max(0, Math.floor((availH - totalH) / 2));

    for (let i = 0; i < visible.length; i += 1) {
      const prod = visible[i];
      const photo = photos[i];

      drawCardWithArchetype(
        ctx,
        contentX,
        rowY,
        contentW,
        rowH,
        archStyle.itemRadius,
        'rgba(255, 255, 255, 0.96)',
        archStyle,
        hexToRgba(theme.accent, 0.45)
      );

      const photoSize = rowH - 28;
      drawItemPhotoThumb(
        ctx,
        photo,
        contentX + 16,
        rowY + 14,
        photoSize,
        Math.min(20, archStyle.itemRadius),
        theme,
        '🔥'
      );

      // Contador gigante a la derecha
      const counterW = 152;
      const counterH = rowH - 28;
      const counterX = contentX + contentW - counterW - 16;
      const counterY = rowY + 14;
      fillRoundedRect(ctx, counterX, counterY, counterW, counterH, Math.min(22, archStyle.itemRadius), theme.accent);

      const counterFg = getContrastTextColor(theme.accent);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = counterFg;
      ctx.font = `800 64px "${archStyle.displayFont}", sans-serif`;
      ctx.fillText(String(prod.stock_qty), counterX + counterW / 2, counterY + counterH * 0.42);
      ctx.font = `800 20px "${archStyle.bodyFont}", sans-serif`;
      ctx.fillText(
        prod.stock_qty === 1 ? 'ÚLTIMA' : 'QUEDAN',
        counterX + counterW / 2,
        counterY + counterH * 0.78
      );
      ctx.restore();

      // Nombre y precio al centro
      const tx = contentX + photoSize + 36;
      const tw = counterX - tx - 20;
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#1C1917';
      ctx.font = `800 32px "${archStyle.bodyFont}", sans-serif`;
      const lines = wrapTextLines(ctx, prod.name, tw, 2);
      const startTextY = lines.length === 1 ? rowY + rowH / 2 - 36 : rowY + rowH / 2 - 50;
      lines.forEach((line, idx) => {
        ctx.fillText(line, tx, startTextY + idx * 38);
      });

      ctx.fillStyle = theme.primary;
      ctx.font = `800 30px "${archStyle.bodyFont}", sans-serif`;
      ctx.fillText(formatCOP(prod.price_cop), tx, startTextY + lines.length * 38 + 8);
      ctx.restore();

      rowY += rowH + gap;
    }
  }

  drawCtaPill(ctx, {
    x: contentX,
    y: ctaY,
    w: contentW,
    label: 'Reserva antes que se agoten',
    slug: store.slug,
    theme,
    archStyle,
  });
}

// ========================================================
// PLANTILLA 3: DESTACADO / PROMO
// ========================================================
async function renderFeaturedTemplate(ctx, { box, store, theme, archStyle, title, featuredItem }) {
  const padX = 52;
  const contentX = box.x + padX;
  const contentW = box.w - padX * 2;
  const logoImg = await loadImageSafe(theme.logoUrl);

  let y = drawHeaderBrand(ctx, {
    x: contentX,
    y: box.y + 38,
    w: contentW,
    storeName: store.name,
    logoImg,
    title: title || 'Destacado',
    subtitle: store.name,
    theme,
    archStyle,
    darkBg: false,
  });

  const ctaH = 92;
  const ctaY = box.y + box.h - ctaH - 42;

  if (!featuredItem) {
    fillRoundedRect(ctx, contentX, y + 60, contentW, 240, archStyle.itemRadius, hexToRgba(theme.secondary, 0.9));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#57534E';
    ctx.font = `700 32px "${archStyle.bodyFont}", sans-serif`;
    ctx.fillText('Crea al menos un producto o combo para destacarlo aquí.', contentX + contentW / 2, y + 180);
    ctx.restore();
  } else {
    const heroPhoto = await loadImageSafe(featuredItem.imageUrl);
    const photoSize = 480;
    const photoX = contentX + (contentW - photoSize) / 2;
    const photoY = y + 12;

    // Marco protagonista con sombra suave
    drawCardWithArchetype(
      ctx,
      photoX - 14,
      photoY - 14,
      photoSize + 28,
      photoSize + 28,
      archStyle.cardRadius,
      '#FFFFFF',
      archStyle,
      hexToRgba(theme.primary, 0.2)
    );
    drawItemPhotoThumb(
      ctx,
      heroPhoto,
      photoX,
      photoY,
      photoSize,
      Math.max(16, archStyle.cardRadius - 10),
      theme,
      featuredItem.kind === 'combo' ? '🎁' : '✨'
    );

    // Pill flotante de precio protagonista en esquina inferior de la foto
    const priceLabel =
      featuredItem.kind === 'combo'
        ? `Desde ${formatCOP(featuredItem.price)}`
        : formatCOP(featuredItem.price);
    ctx.save();
    ctx.font = `800 44px "${archStyle.bodyFont}", sans-serif`;
    const pricePillW = Math.max(250, ctx.measureText(priceLabel).width + 72);
    const pricePillH = 88;
    const pricePillX = contentX + (contentW - pricePillW) / 2;
    const pricePillY = photoY + photoSize - 32;

    drawCardWithArchetype(
      ctx,
      pricePillX,
      pricePillY,
      pricePillW,
      pricePillH,
      archStyle.pillRadius,
      theme.primary,
      archStyle,
      null
    );
    ctx.fillStyle = getContrastTextColor(theme.primary);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(priceLabel, pricePillX + pricePillW / 2, pricePillY + pricePillH / 2 + 2);
    ctx.restore();

    let infoY = pricePillY + pricePillH + 34;

    // Nombre del producto/combo destacado
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#1C1917';
    ctx.font = `700 48px "${archStyle.displayFont}", serif`;
    const nameLines = wrapTextLines(ctx, featuredItem.name, contentW - 20, 2);
    for (const line of nameLines) {
      ctx.fillText(line, contentX + contentW / 2, infoY);
      infoY += 58;
    }

    // Si es combo, mostrar cantidad a elegir y fixed_items_text ("Incluye...")
    if (featuredItem.kind === 'combo') {
      const pickBadge = `Combo armable · Elige ${featuredItem.pickCount} ${featuredItem.pickCount === 1 ? 'producto' : 'productos'}`;
      ctx.font = `700 26px "${archStyle.bodyFont}", sans-serif`;
      const pbW = ctx.measureText(pickBadge).width + 44;
      fillRoundedRect(
        ctx,
        contentX + (contentW - pbW) / 2,
        infoY + 4,
        pbW,
        48,
        999,
        hexToRgba(theme.primary, 0.13)
      );
      ctx.fillStyle = theme.primary;
      ctx.textBaseline = 'middle';
      ctx.fillText(pickBadge, contentX + contentW / 2, infoY + 28);
      infoY += 68;

      if (featuredItem.fixedItemsText) {
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#44403C';
        ctx.font = `600 28px "${archStyle.bodyFont}", sans-serif`;
        const incLines = wrapTextLines(
          ctx,
          featuredItem.fixedItemsText.toLowerCase().startsWith('incluye')
            ? featuredItem.fixedItemsText
            : `Incluye: ${featuredItem.fixedItemsText}`,
          contentW - 40,
          2
        );
        for (const l of incLines) {
          if (infoY < ctaY - 46) {
            ctx.fillText(l, contentX + contentW / 2, infoY);
            infoY += 38;
          }
        }
      }
    } else {
      const stockText =
        featuredItem.stock > 0
          ? `${featuredItem.stock} ${featuredItem.stock === 1 ? 'unidad disponible' : 'unidades disponibles'}`
          : 'Pregunta por la próxima tanda';
      ctx.fillStyle = '#57534E';
      ctx.font = `700 28px "${archStyle.bodyFont}", sans-serif`;
      ctx.fillText(stockText, contentX + contentW / 2, infoY + 12);
    }
    ctx.restore();
  }

  drawCtaPill(ctx, {
    x: contentX,
    y: ctaY,
    w: contentW,
    label: 'Pídelo aquí',
    slug: store.slug,
    theme,
    archStyle,
  });
}

// ========================================================
// API PÚBLICA DEL MOTOR GRÁFICO
// ========================================================
export async function renderStoryCanvas(canvas, options) {
  const {
    store,
    products = [],
    combos = [],
    template = 'menu', // 'menu' | 'urgency' | 'featured'
    title = '',
    urgencyThreshold = 5,
    featuredKey = '',
    canva = {
      enabled: false,
      imageUrl: '',
      cardStyle: 'glass', // 'glass' | 'solid'
      cardOpacity: 0.84,
      offsetY: 0, // -220..+220
    },
  } = options;

  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const rawTheme = store?.brand_theme || {};
  const archetype = ARCHETYPE_STYLES[rawTheme.archetype] ? rawTheme.archetype : 'artesanal';
  const archStyle = await ensureFontsReady(archetype);

  const theme = {
    archetype,
    primary: rawTheme.primary || rawTheme.colors?.primary || '#4A2C5A',
    secondary: rawTheme.secondary || rawTheme.colors?.secondary || '#F8F3EC',
    accent: rawTheme.accent || rawTheme.colors?.accent || '#D96B43',
    logoUrl: rawTheme.logo_url || rawTheme.logoUrl || store?.logo_url || '',
  };

  // Preparar ítems disponibles
  const productsById = new Map(products.map((p) => [p.id, p]));
  const calcComboStock = (combo) => {
    const pick = Math.max(1, Number(combo.pick_count) || 1);
    const units = (combo.eligible_products || []).reduce((acc, el) => {
      const p = productsById.get(el.product_id);
      if (p && !p.is_active) return acc;
      return acc + Math.max(0, Number(p ? p.stock_qty : el.stock_qty) || 0);
    }, 0);
    const byFlavors = Math.floor(units / pick);
    if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
      return Math.max(0, Math.min(Number(combo.package_stock_limit), byFlavors));
    }
    return Math.max(0, byFlavors);
  };

  const calcComboMinPrice = (combo) => {
    if (combo.pricing_mode !== 'dynamic') {
      return Math.max(0, Number(combo.base_price_cop) || 0);
    }
    const pick = Math.max(1, Number(combo.pick_count) || 1);
    const prices = [];
    for (const el of combo.eligible_products || []) {
      const p = productsById.get(el.product_id);
      const unitPrice = Math.max(0, Number(p ? p.price_cop : el.price_cop) || 0);
      const units = Math.max(0, Number(p ? p.stock_qty : el.stock_qty) || 0);
      for (let k = 0; k < Math.min(units, pick); k += 1) prices.push(unitPrice);
    }
    prices.sort((a, b) => a - b);
    const cheapest =
      prices.length >= pick
        ? prices.slice(0, pick).reduce((a, b) => a + b, 0)
        : (combo.eligible_products || [])
            .map((el) => Math.max(0, Number(productsById.get(el.product_id)?.price_cop ?? el.price_cop) || 0))
            .sort((a, b) => a - b)
            .slice(0, 1)
            .reduce((a, b) => a + b * pick, 0);
    const grossMin = (Number(combo.base_price_cop) || 0) + cheapest;
    const pct = Math.min(100, Math.max(0, Math.round(Number(combo.discount_pct) || 0)));
    return Math.max(0, grossMin - Math.round(grossMin * (pct / 100)));
  };

  const availableCombos = combos
    .filter((c) => c.is_active)
    .map((c) => ({
      kind: 'combo',
      key: `combo:${c.id}`,
      id: c.id,
      name: c.name,
      price: calcComboMinPrice(c),
      stock: calcComboStock(c),
      imageUrl: c.image_url || '',
      pickCount: c.pick_count,
      fixedItemsText: c.fixed_items_text || '',
    }));

  const availableProducts = products
    .filter((p) => p.is_active)
    .map((p) => ({
      kind: 'product',
      key: `product:${p.id}`,
      id: p.id,
      name: p.name,
      price: p.price_cop,
      stock: Number(p.stock_qty) || 0,
      imageUrl: p.image_url || '',
    }));

  const menuItems = [
    ...availableCombos.filter((c) => c.stock > 0),
    ...availableProducts.filter((p) => p.stock > 0),
  ];

  const threshold = Math.max(1, Math.round(Number(urgencyThreshold) || 5));
  const lowStockProducts = products
    .filter((p) => p.is_active && p.stock_qty > 0 && p.stock_qty <= threshold)
    .sort((a, b) => a.stock_qty - b.stock_qty);

  const allFeatureables = [...availableCombos, ...availableProducts];
  const featuredItem =
    allFeatureables.find((it) => it.key === featuredKey) || allFeatureables[0] || null;

  // Fondo (Canva propio en cover o fondo nativo de marca)
  const canvaImg = canva?.enabled && canva?.imageUrl ? await loadImageSafe(canva.imageUrl) : null;
  const canvaActive = Boolean(canvaImg);

  if (canvaActive) {
    drawImageCover(ctx, canvaImg, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT, 0);
  } else {
    drawNativeBackground(ctx, theme, archStyle, template);
  }

  // Caja de contenido dentro de las zonas seguras (top >= 180px, bottom >= 220px)
  const safeHeight = SAFE_BOTTOM - SAFE_TOP; // 1500 px
  const boxW = 948;
  const boxX = (CANVAS_WIDTH - boxW) / 2;

  let boxH = safeHeight;
  let boxY = SAFE_TOP;

  if (canvaActive) {
    // En modo Canva la tarjeta es ligeramente más compacta y desplazable verticalmente
    boxH = 1280;
    const baseY = SAFE_TOP + Math.floor((safeHeight - boxH) / 2);
    const offset = Math.max(-220, Math.min(220, Number(canva.offsetY) || 0));
    boxY = Math.max(SAFE_TOP, Math.min(SAFE_BOTTOM - boxH, baseY + offset));

    const opacity = Math.max(0.2, Math.min(1, Number(canva.cardOpacity) || 0.85));
    const cardFill =
      canva.cardStyle === 'solid'
        ? hexToRgba(theme.secondary, opacity)
        : `rgba(255, 255, 255, ${opacity})`;

    drawCardWithArchetype(
      ctx,
      boxX,
      boxY,
      boxW,
      boxH,
      archStyle.cardRadius,
      cardFill,
      archStyle,
      canva.cardStyle === 'glass'
        ? 'rgba(255, 255, 255, 0.72)'
        : hexToRgba(theme.primary, 0.25)
    );
  }

  const box = { x: boxX, y: boxY, w: boxW, h: boxH };

  if (template === 'urgency') {
    await renderUrgencyTemplate(ctx, {
      box,
      store,
      theme,
      archStyle,
      title,
      lowStockProducts,
      threshold,
      canvaActive,
    });
  } else if (template === 'featured') {
    await renderFeaturedTemplate(ctx, {
      box,
      store,
      theme,
      archStyle,
      title,
      featuredItem,
    });
  } else {
    await renderMenuTemplate(ctx, {
      box,
      store,
      theme,
      archStyle,
      title,
      menuItems,
      canvaActive,
    });
  }

  // Firma obligatoria fija en el pie seguro de TODAS las piezas
  drawMandatoryFooter(ctx, archStyle, {
    hasCanvaBg: canvaActive,
    darkBg: !canvaActive && template === 'urgency',
  });
}

/**
 * Exporta el canvas 1080×1920 a un Blob PNG listo para descargar o compartir con navigator.share.
 */
export function exportCanvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('No se pudo generar el archivo PNG.'));
      else resolve(blob);
    }, 'image/png');
  });
}
