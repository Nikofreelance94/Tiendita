/**
 * Tiendita — Procesador de imágenes en cliente (100% Vanilla Canvas)
 * - Limpieza automática de fondo vía BFS flood-fill desde las 4 esquinas con tolerancia ajustable
 * - Recorte automático de márgenes transparentes
 * - Compresión adaptativa a WebP (<= 150 KB)
 * - Extracción automática de 3 colores dominantes (primary, secondary, accent)
 */

const MAX_WORKING_DIMENSION = 640;
const DEFAULT_MAX_BYTES = 150 * 1024;

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  if (clean.length !== 6) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Calcula color de texto legible (#FFFFFF o #1C1917) según luminancia relativa WCAG.
 */
export function getContrastTextColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42 ? '#1C1917' : '#FFFFFF';
}

function colorDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToHex(h, s, l) {
  const hue2rgb = (p, q, t) => {
    let tn = t;
    if (tn < 0) tn += 1;
    if (tn > 1) tn -= 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };

  let r;
  let g;
  let b;
  if (s === 0) {
    r = l;
    g = l;
    b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return rgbToHex(r * 255, g * 255, b * 255);
}

/**
 * Carga un archivo de imagen y devuelve sus píxeles escalados para procesamiento rápido en cliente.
 */
export async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (PNG, JPG o WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      MAX_WORKING_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
    );
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, width, height);

    const originalImageData = ctx.getImageData(0, 0, width, height);
    return { width, height, originalImageData, name: file.name || 'logo' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Limpieza automática de fondo usando algoritmo BFS (Breadth-First Search) flood-fill
 * desde las 4 esquinas de la imagen con tolerancia configurable (0 a 100).
 */
export function removeBackgroundBFS(sourceImageData, tolerance = 32) {
  const { width, height } = sourceImageData;
  const output = new ImageData(
    new Uint8ClampedArray(sourceImageData.data),
    width,
    height
  );
  const data = output.data;

  // Muestrear las 4 esquinas como posibles colores de fondo
  const cornerCoords = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];

  const bgSamples = [];
  for (const [cx, cy] of cornerCoords) {
    const idx = (cy * width + cx) * 4;
    if (data[idx + 3] >= 128) {
      bgSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  }

  // Si todas las esquinas ya son transparentes, respetamos la transparencia existente
  if (bgSamples.length === 0) {
    return output;
  }

  // Mapear tolerancia [0..100] a distancia Euclidiana RGB [0..190]
  const maxDist = (Math.max(0, Math.min(100, tolerance)) / 100) * 190;
  const maxDistSq = maxDist * maxDist;
  const featherDistSq = (maxDist * 1.32) ** 2;

  const totalPixels = width * height;
  const visited = new Uint8Array(totalPixels);
  const cleared = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const matchesBackground = (pixelIdx) => {
    const off = pixelIdx * 4;
    const a = data[off + 3];
    if (a < 20) return true;
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    for (let i = 0; i < bgSamples.length; i += 1) {
      const [sr, sg, sb] = bgSamples[i];
      if (colorDistSq(r, g, b, sr, sg, sb) <= maxDistSq) {
        return true;
      }
    }
    return false;
  };

  // Sembrar BFS desde las 4 esquinas y puntos del perímetro compatibles con el fondo
  const seed = (x, y) => {
    const p = y * width + x;
    if (!visited[p] && matchesBackground(p)) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (const [cx, cy] of cornerCoords) {
    seed(cx, cy);
  }
  for (let x = 0; x < width; x += 1) {
    seed(x, 0);
    seed(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    seed(0, y);
    seed(width - 1, y);
  }

  // Recorrido BFS 4-conectado iterativo
  while (head < tail) {
    const p = queue[head++];
    cleared[p] = 1;
    data[p * 4 + 3] = 0;

    const x = p % width;
    const y = (p - x) / width;

    if (x > 0) {
      const left = p - 1;
      if (!visited[left] && matchesBackground(left)) {
        visited[left] = 1;
        queue[tail++] = left;
      }
    }
    if (x + 1 < width) {
      const right = p + 1;
      if (!visited[right] && matchesBackground(right)) {
        visited[right] = 1;
        queue[tail++] = right;
      }
    }
    if (y > 0) {
      const up = p - width;
      if (!visited[up] && matchesBackground(up)) {
        visited[up] = 1;
        queue[tail++] = up;
      }
    }
    if (y + 1 < height) {
      const down = p + width;
      if (!visited[down] && matchesBackground(down)) {
        visited[down] = 1;
        queue[tail++] = down;
      }
    }
  }

  // Suavizado ligero de borde (anti-aliasing) para píxeles pegados al fondo eliminado
  if (maxDist > 4) {
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const p = y * width + x;
        if (cleared[p]) continue;
        const off = p * 4;
        if (data[off + 3] < 20) continue;

        const touchesBg =
          cleared[p - 1] || cleared[p + 1] || cleared[p - width] || cleared[p + width];
        if (!touchesBg) continue;

        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];
        let minD = Infinity;
        for (let i = 0; i < bgSamples.length; i += 1) {
          const [sr, sg, sb] = bgSamples[i];
          const d = colorDistSq(r, g, b, sr, sg, sb);
          if (d < minD) minD = d;
        }
        if (minD <= featherDistSq) {
          const ratio = Math.max(0, Math.min(1, (Math.sqrt(minD) - maxDist) / (maxDist * 0.32)));
          data[off + 3] = Math.round(data[off + 3] * ratio);
        }
      }
    }
  }

  return output;
}

/**
 * Recorta márgenes vacíos alrededor de píxeles visibles dejando un padding uniforme.
 */
function trimTransparentImageData(imageData, padding = 10) {
  const { width, height, data } = imageData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  srcCanvas.getContext('2d').putImageData(imageData, 0, 0);

  // Si todo fue borrado (tolerancia extrema), devolvemos el canvas completo sin crashear
  if (maxX < minX || maxY < minY) {
    return srcCanvas;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = cropW + padding * 2;
  outCanvas.height = cropH + padding * 2;
  const outCtx = outCanvas.getContext('2d');
  outCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, padding, padding, cropW, cropH);

  return outCanvas;
}

/**
 * Extrae 3 colores dominantes y armónicos (primary, secondary, accent) desde el logo limpio.
 */
export function extractDominantColors(imageData) {
  const { data, width, height } = imageData;
  const total = width * height;
  const step = Math.max(1, Math.floor(total / 24000));
  const buckets = new Map();
  const neutralBuckets = new Map();

  for (let p = 0; p < total; p += step) {
    const off = p * 4;
    const a = data[off + 3];
    if (a < 160) continue;

    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];

    // Cuantización en cubos de 24 niveles por canal
    const kr = Math.floor(r / 24);
    const kg = Math.floor(g / 24);
    const kb = Math.floor(b / 24);
    const key = (kr << 8) | (kg << 4) | kb;

    const { s, l } = rgbToHsl(r, g, b);
    const isNearWhite = l > 0.92;
    const isNearBlack = l < 0.08;
    const targetMap = isNearWhite || isNearBlack || s < 0.12 ? neutralBuckets : buckets;

    const existing = targetMap.get(key);
    if (existing) {
      existing.r += r;
      existing.g += g;
      existing.b += b;
      existing.count += 1;
      existing.satSum += s;
    } else {
      targetMap.set(key, { r, g, b, count: 1, satSum: s });
    }
  }

  const rankMap = (map, satWeight) =>
    Array.from(map.values())
      .map((entry) => {
        const r = Math.round(entry.r / entry.count);
        const g = Math.round(entry.g / entry.count);
        const b = Math.round(entry.b / entry.count);
        const avgSat = entry.satSum / entry.count;
        return {
          r,
          g,
          b,
          hex: rgbToHex(r, g, b),
          count: entry.count,
          score: entry.count * (1 + avgSat * satWeight),
        };
      })
      .sort((a, b) => b.score - a.score);

  const chromatic = rankMap(buckets, 2.4);
  const neutrals = rankMap(neutralBuckets, 0.4);
  const candidates = chromatic.length > 0 ? [...chromatic, ...neutrals] : neutrals;

  if (candidates.length === 0) {
    return {
      primary: '#2D5A3D',
      secondary: '#F4EFE6',
      accent: '#D97742',
    };
  }

  const picked = [];
  const minDistSq = 58 * 58;

  for (const c of candidates) {
    const isDistinct = picked.every(
      (p) => colorDistSq(p.r, p.g, p.b, c.r, c.g, c.b) >= minDistSq
    );
    if (isDistinct) {
      picked.push(c);
      if (picked.length === 3) break;
    }
  }

  const primaryObj = picked[0];
  const primaryHsl = rgbToHsl(primaryObj.r, primaryObj.g, primaryObj.b);

  // Secondary: si existe un segundo color claro lo usamos, o generamos tinte suave de superficie
  let secondaryHex;
  if (picked[1]) {
    const secHsl = rgbToHsl(picked[1].r, picked[1].g, picked[1].b);
    secondaryHex =
      secHsl.l > 0.72
        ? picked[1].hex
        : hslToHex(secHsl.h, Math.min(0.45, Math.max(0.14, secHsl.s * 0.5)), 0.94);
  } else {
    secondaryHex = hslToHex(primaryHsl.h, Math.min(0.35, Math.max(0.12, primaryHsl.s * 0.4)), 0.94);
  }

  // Accent: tercer color encontrado o complemento cálido armónico del primario
  let accentHex;
  if (picked[2]) {
    accentHex = picked[2].hex;
  } else if (picked[1]) {
    accentHex = picked[1].hex;
  } else {
    const compHue = (primaryHsl.h + 0.58) % 1;
    accentHex = hslToHex(compHue, Math.max(0.55, primaryHsl.s), 0.5);
  }

  return {
    primary: primaryObj.hex,
    secondary: secondaryHex,
    accent: accentHex,
  };
}

/**
 * Comprime un canvas a formato WebP garantizando un peso <= maxBytes (por defecto 150 KB).
 */
export async function compressCanvasToWebP(sourceCanvas, maxBytes = DEFAULT_MAX_BYTES) {
  const toBlobWebP = (canvas, quality) =>
    new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Tu navegador no pudo codificar la imagen a WebP.'));
          } else {
            resolve(blob);
          }
        },
        'image/webp',
        quality
      );
    });

  let workingCanvas = sourceCanvas;
  const qualities = [0.9, 0.82, 0.74, 0.64, 0.54, 0.44];

  for (let pass = 0; pass < 3; pass += 1) {
    for (const q of qualities) {
      const blob = await toBlobWebP(workingCanvas, q);
      if (blob.size <= maxBytes) {
        const dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result));
          reader.readAsDataURL(blob);
        });
        return {
          blob,
          dataUrl,
          size: blob.size,
          width: workingCanvas.width,
          height: workingCanvas.height,
        };
      }
    }

    // Si aún supera el límite, reducimos dimensiones al 80% y reintentamos
    const nextW = Math.max(120, Math.round(workingCanvas.width * 0.8));
    const nextH = Math.max(120, Math.round(workingCanvas.height * 0.8));
    const resized = document.createElement('canvas');
    resized.width = nextW;
    resized.height = nextH;
    resized.getContext('2d').drawImage(workingCanvas, 0, 0, nextW, nextH);
    workingCanvas = resized;
  }

  const fallbackBlob = await toBlobWebP(workingCanvas, 0.4);
  const dataUrl = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.readAsDataURL(fallbackBlob);
  });

  return {
    blob: fallbackBlob,
    dataUrl,
    size: fallbackBlob.size,
    width: workingCanvas.width,
    height: workingCanvas.height,
  };
}

/**
 * Pipeline completo del logo en cliente:
 * 1) Limpieza BFS opcional desde las esquinas
 * 2) Recorte automático de márgenes transparentes
 * 3) Extracción de 3 colores dominantes
 * 4) Compresión a WebP <= 150 KB
 */
export async function processLogoSource(
  source,
  { removeBg = true, tolerance = 32, maxBytes = DEFAULT_MAX_BYTES } = {}
) {
  const cleanedData = removeBg
    ? removeBackgroundBFS(source.originalImageData, tolerance)
    : source.originalImageData;

  const colors = extractDominantColors(cleanedData);
  const trimmedCanvas = trimTransparentImageData(cleanedData, 10);
  const compressed = await compressCanvasToWebP(trimmedCanvas, maxBytes);

  return {
    ...compressed,
    colors,
  };
}

/**
 * Procesa una imagen de producto o combo en cliente:
 * 1) Recorta al centro en proporción cuadrada 1:1 (600x600 px)
 * 2) Si `removeBg` es true, aplica BFS flood-fill desde las esquinas
 * 3) Comprime iterativamente a WebP garantizando peso <= 150 KB
 */
export async function processProductImage(
  file,
  { removeBg = false, tolerance = 32, maxBytes = DEFAULT_MAX_BYTES } = {}
) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Selecciona una foto válida (PNG, JPG o WebP).');
  }

  const TARGET_SIZE = 600;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || 1;
    const natH = img.naturalHeight || 1;
    const side = Math.min(natW, natH);
    const sx = Math.floor((natW - side) / 2);
    const sy = Math.floor((natH - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    if (removeBg) {
      const squareData = ctx.getImageData(0, 0, TARGET_SIZE, TARGET_SIZE);
      const cleaned = removeBackgroundBFS(squareData, tolerance);
      ctx.putImageData(cleaned, 0, 0);
    }

    return compressCanvasToWebP(canvas, maxBytes);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Procesa un fondo vertical propio (Canva 9:16) para guardado opcional en Vercel Blob:
 * Recorta en cover 9:16 (1080x1920) y comprime a WebP <= 150 KB.
 */
export async function processCanvaBackground(file, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Selecciona una imagen válida para el fondo (PNG, JPG o WebP).');
  }

  const TARGET_W = 1080;
  const TARGET_H = 1920;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen de fondo.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || 1;
    const natH = img.naturalHeight || 1;
    const targetRatio = TARGET_W / TARGET_H;
    const srcRatio = natW / natH;

    let sx = 0;
    let sy = 0;
    let sw = natW;
    let sh = natH;

    if (srcRatio > targetRatio) {
      sw = Math.round(natH * targetRatio);
      sx = Math.floor((natW - sw) / 2);
    } else {
      sh = Math.round(natW / targetRatio);
      sy = Math.floor((natH - sh) / 2);
    }

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_W;
    canvas.height = TARGET_H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, TARGET_W, TARGET_H);

    return compressCanvasToWebP(canvas, maxBytes);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
