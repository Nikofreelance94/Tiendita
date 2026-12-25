import { exportCanvasToPngBlob, renderStoryCanvas } from './canvasEngine.js';
import { processCanvaBackground } from './imageProcessor.js';
import { hideGlobalLoader, showGlobalLoader } from './lottiePlayer.js';

const DEFAULT_TITLES = {
  menu: 'Productos',
  urgency: '¡Últimas unidades!',
  featured: 'Destacado',
};

const COPY_CHANNELS_META = [
  { key: 'whatsapp_estado', label: 'Estado de WhatsApp', icon: '💬' },
  { key: 'instagram_story', label: 'Historia de Instagram', icon: '📸' },
  { key: 'difusion_whatsapp', label: 'Difusión de WhatsApp', icon: '📣' },
];

/**
 * Controlador de la pestaña Gráficos (Motor Canvas 1080×1920 + Modo Fondo Propio Canva).
 */
export function createGraphicsStudio({ showToast, onStoreUpdated, onAiQuotaUpdated }) {
  const canvas = document.getElementById('story-canvas');
  const templateBtns = Array.from(
    document.querySelectorAll('#graphics-template-selector [data-template]')
  );
  const titleInput = document.getElementById('gfx-title');
  const urgencyWrap = document.getElementById('gfx-urgency-wrap');
  const urgencyRange = document.getElementById('gfx-urgency-threshold');
  const urgencyVal = document.getElementById('gfx-urgency-threshold-val');
  const featuredWrap = document.getElementById('gfx-featured-wrap');
  const featuredSelect = document.getElementById('gfx-featured-select');

  // Modo Canva
  const canvaToggle = document.getElementById('gfx-canva-toggle');
  const canvaControls = document.getElementById('gfx-canva-controls');
  const canvaFileInput = document.getElementById('gfx-canva-file');
  const canvaStatusBadge = document.getElementById('gfx-canva-status');
  const btnSaveCanva = document.getElementById('btn-gfx-save-canva');
  const btnClearCanva = document.getElementById('btn-gfx-clear-canva');
  const cardStyleBtns = Array.from(document.querySelectorAll('#gfx-card-style [data-style]'));
  const opacityRange = document.getElementById('gfx-card-opacity');
  const opacityVal = document.getElementById('gfx-card-opacity-val');
  const offsetRange = document.getElementById('gfx-card-offset');
  const offsetVal = document.getElementById('gfx-card-offset-val');

  // Guías y exportación
  const showGuidesCheckbox = document.getElementById('gfx-show-guides');
  const safeGuideTop = document.getElementById('safe-guide-top');
  const safeGuideBottom = document.getElementById('safe-guide-bottom');
  const btnDownload = document.getElementById('btn-gfx-download');
  const btnShare = document.getElementById('btn-gfx-share');

  // Copywriter con Gemini IA (Fase 6)
  const aiCopyQuotaEl = document.getElementById('ai-copy-quota');
  const aiCopyErrorEl = document.getElementById('ai-copy-error');
  const aiCopyGoalSelect = document.getElementById('ai-copy-goal');
  const btnAiCopyRun = document.getElementById('btn-ai-copy-run');
  const aiCopiesListEl = document.getElementById('ai-copies-list');

  let currentStore = null;
  let products = [];
  let combos = [];
  let activeTemplate = 'menu';
  let titleEditedManually = false;

  // Estado Modo Canva
  let localCanvaFile = null; // File en memoria (no subido todavía)
  let localCanvaObjectUrl = ''; // URL.createObjectURL(file)
  let cardStyle = 'glass';
  let renderDebounce = null;
  let renderSeq = 0;

  function revokeLocalObjectUrl() {
    if (localCanvaObjectUrl) {
      URL.revokeObjectURL(localCanvaObjectUrl);
      localCanvaObjectUrl = '';
    }
  }

  function getActiveCanvaUrl() {
    if (localCanvaObjectUrl) return localCanvaObjectUrl;
    return currentStore?.canva_bg_url || '';
  }

  function updateCanvaStatusUI() {
    const savedUrl = currentStore?.canva_bg_url || '';
    const hasLocal = Boolean(localCanvaObjectUrl);

    if (hasLocal) {
      canvaStatusBadge.textContent = 'En memoria · 0 KB en nube';
      btnSaveCanva.classList.remove('hidden');
      btnClearCanva.classList.remove('hidden');
    } else if (savedUrl) {
      canvaStatusBadge.textContent = 'Fondo guardado de la tienda';
      btnSaveCanva.classList.add('hidden');
      btnClearCanva.classList.remove('hidden');
    } else {
      canvaStatusBadge.textContent = 'Sin fondo cargado';
      btnSaveCanva.classList.add('hidden');
      btnClearCanva.classList.add('hidden');
    }
  }

  function populateFeaturedOptions() {
    const prevValue = featuredSelect.value;
    featuredSelect.innerHTML = '';

    const activeCombos = combos.filter((c) => c.is_active);
    const activeProds = products.filter((p) => p.is_active);

    if (activeCombos.length === 0 && activeProds.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Sin productos ni combos activos';
      featuredSelect.appendChild(opt);
      return;
    }

    if (activeCombos.length > 0) {
      const grp = document.createElement('optgroup');
      grp.label = 'Combos armables';
      for (const c of activeCombos) {
        const opt = document.createElement('option');
        opt.value = `combo:${c.id}`;
        opt.textContent = `🎁 ${c.name}`;
        grp.appendChild(opt);
      }
      featuredSelect.appendChild(grp);
    }

    if (activeProds.length > 0) {
      const grp = document.createElement('optgroup');
      grp.label = 'Productos individuales';
      for (const p of activeProds) {
        const opt = document.createElement('option');
        opt.value = `product:${p.id}`;
        opt.textContent = `${p.name} (${p.stock_qty} uds)`;
        grp.appendChild(opt);
      }
      featuredSelect.appendChild(grp);
    }

    if (prevValue && Array.from(featuredSelect.options).some((o) => o.value === prevValue)) {
      featuredSelect.value = prevValue;
    }
  }

  function updateTemplateControlsVisibility() {
    for (const btn of templateBtns) {
      const selected = btn.dataset.template === activeTemplate;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    }

    urgencyWrap.classList.toggle('hidden', activeTemplate !== 'urgency');
    featuredWrap.classList.toggle('hidden', activeTemplate !== 'featured');

    if (!titleEditedManually) {
      titleInput.value = DEFAULT_TITLES[activeTemplate] || 'Productos';
    }
  }

  async function renderNow({ showLoader = false, loaderText = 'Renderizando pieza 1080×1920...' } = {}) {
    if (!currentStore || !canvas) return;
    const seq = ++renderSeq;

    if (showLoader) showGlobalLoader(loaderText);
    try {
      await renderStoryCanvas(canvas, {
        store: currentStore,
        products,
        combos,
        template: activeTemplate,
        title: titleInput.value.trim() || DEFAULT_TITLES[activeTemplate],
        urgencyThreshold: Number(urgencyRange.value) || 5,
        featuredKey: featuredSelect.value || '',
        canva: {
          enabled: canvaToggle.checked,
          imageUrl: getActiveCanvaUrl(),
          cardStyle,
          cardOpacity: (Number(opacityRange.value) || 84) / 100,
          offsetY: Number(offsetRange.value) || 0,
        },
      });
    } catch (err) {
      if (seq === renderSeq) {
        console.error('[adminGraphics] Render error:', err);
      }
    } finally {
      if (showLoader) hideGlobalLoader();
    }
  }

  function scheduleRender(delay = 40) {
    clearTimeout(renderDebounce);
    renderDebounce = setTimeout(() => {
      renderNow();
    }, delay);
  }

  // Eventos de plantillas y controles
  for (const btn of templateBtns) {
    btn.addEventListener('click', () => {
      activeTemplate = btn.dataset.template || 'menu';
      updateTemplateControlsVisibility();
      scheduleRender(10);
    });
  }

  titleInput.addEventListener('input', () => {
    titleEditedManually = titleInput.value.trim() !== DEFAULT_TITLES[activeTemplate];
    scheduleRender(60);
  });

  urgencyRange.addEventListener('input', () => {
    const val = Number(urgencyRange.value) || 5;
    urgencyVal.textContent = `${val} ${val === 1 ? 'unidad' : 'unidades'}`;
    scheduleRender(40);
  });

  featuredSelect.addEventListener('change', () => scheduleRender(10));

  // Eventos Modo Canva
  canvaToggle.addEventListener('change', () => {
    canvaControls.classList.toggle('hidden', !canvaToggle.checked);
    scheduleRender(10);
  });

  canvaFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Selecciona una imagen PNG, JPG o WebP.', 'error');
      return;
    }

    revokeLocalObjectUrl();
    localCanvaFile = file;
    localCanvaObjectUrl = URL.createObjectURL(file);
    canvaFileInput.value = '';

    if (!canvaToggle.checked) {
      canvaToggle.checked = true;
      canvaControls.classList.remove('hidden');
    }

    updateCanvaStatusUI();
    scheduleRender(10);
    showToast('Fondo cargado en memoria (sin gastar espacio en nube).', 'success');
  });

  btnSaveCanva.addEventListener('click', async () => {
    if (!currentStore || !localCanvaFile) return;

    btnSaveCanva.disabled = true;
    const prevText = btnSaveCanva.textContent;
    btnSaveCanva.textContent = 'Comprimiendo WebP...';

    try {
      const compressed = await processCanvaBackground(localCanvaFile);
      btnSaveCanva.textContent = 'Subiendo fondo...';

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          dataUrl: compressed.dataUrl,
          folder: 'banners',
          filename: `${currentStore.slug || 'tienda'}-canva-bg.webp`,
          oldUrl: currentStore.canva_bg_url || null,
        }),
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok) {
        throw new Error(uploadData.error || 'No se pudo subir el fondo.');
      }

      const saveRes = await fetch('/api/stores', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          id: currentStore.id,
          canva_bg_url: uploadData.url,
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) {
        throw new Error(saveData.error || 'No se pudo guardar el fondo en la tienda.');
      }

      currentStore = saveData.store;
      localCanvaFile = null;
      revokeLocalObjectUrl();
      if (typeof onStoreUpdated === 'function') {
        onStoreUpdated(saveData.store);
      }

      updateCanvaStatusUI();
      await renderNow();
      showToast(
        `Fondo activo guardado (${Math.max(1, Math.round(compressed.size / 1024))} KB WebP).`,
        'success'
      );
    } catch (err) {
      showToast(err.message || 'Error al guardar el fondo.', 'error');
    } finally {
      btnSaveCanva.disabled = false;
      btnSaveCanva.textContent = prevText;
    }
  });

  btnClearCanva.addEventListener('click', async () => {
    // Si solo había un fondo en memoria, lo limpiamos localmente sin tocar servidor
    if (localCanvaObjectUrl) {
      localCanvaFile = null;
      revokeLocalObjectUrl();
      updateCanvaStatusUI();
      scheduleRender(10);
      showToast('Fondo temporal quitado de memoria.', 'success');
      return;
    }

    // Si había un fondo guardado en la tienda, lo borramos de Neon y Vercel Blob
    if (currentStore?.canva_bg_url) {
      const ok = window.confirm('¿Eliminar el fondo guardado de esta tienda?');
      if (!ok) return;
      btnClearCanva.disabled = true;
      try {
        const res = await fetch('/api/stores', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            id: currentStore.id,
            canva_bg_url: '',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo eliminar el fondo.');

        currentStore = data.store;
        if (typeof onStoreUpdated === 'function') onStoreUpdated(data.store);
        updateCanvaStatusUI();
        scheduleRender(10);
        showToast('Fondo guardado eliminado.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btnClearCanva.disabled = false;
      }
    }
  });

  for (const btn of cardStyleBtns) {
    btn.addEventListener('click', () => {
      cardStyle = btn.dataset.style === 'solid' ? 'solid' : 'glass';
      for (const b of cardStyleBtns) {
        b.classList.toggle('is-active', b === btn);
      }
      scheduleRender(10);
    });
  }

  opacityRange.addEventListener('input', () => {
    opacityVal.textContent = `${opacityRange.value}%`;
    scheduleRender(35);
  });

  offsetRange.addEventListener('input', () => {
    const val = Number(offsetRange.value) || 0;
    offsetVal.textContent = val === 0 ? 'Centrado' : `${val > 0 ? '+' : ''}${val} px`;
    scheduleRender(35);
  });

  showGuidesCheckbox.addEventListener('change', () => {
    const show = showGuidesCheckbox.checked;
    safeGuideTop.classList.toggle('hidden', !show);
    safeGuideBottom.classList.toggle('hidden', !show);
  });

  // Descargar PNG 1080×1920
  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function getOutputFilename() {
    const slug = currentStore?.slug || 'tiendita';
    return `${slug}-${activeTemplate}-1080x1920.png`;
  }

  btnDownload.addEventListener('click', async () => {
    if (!currentStore) return;
    btnDownload.disabled = true;
    showGlobalLoader('Generando pieza PNG 1080×1920...');
    try {
      await renderNow();
      const blob = await exportCanvasToPngBlob(canvas);
      triggerBlobDownload(blob, getOutputFilename());
      showToast('Imagen PNG (1080×1920) descargada.', 'success');
    } catch (err) {
      showToast(err.message || 'No se pudo exportar la imagen.', 'error');
    } finally {
      hideGlobalLoader();
      btnDownload.disabled = false;
    }
  });

  // Compartir directo vía Web Share API con fallback automático a descarga en escritorio
  btnShare.addEventListener('click', async () => {
    if (!currentStore) return;
    btnShare.disabled = true;
    showGlobalLoader('Preparando pieza 1080×1920 para compartir...');
    try {
      await renderNow();
      const blob = await exportCanvasToPngBlob(canvas);
      const filename = getOutputFilename();
      const pngFile = new File([blob], filename, { type: 'image/png' });

      const shareData = {
        files: [pngFile],
        title: `${currentStore.name} — ${titleInput.value.trim() || DEFAULT_TITLES[activeTemplate]}`,
        text: `Pide directo en https://tiendita.nikofreelance.app/${currentStore.slug}`,
      };

      hideGlobalLoader();
      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pngFile] })
      ) {
        await navigator.share(shareData);
        showToast('¡Listo para compartir!', 'success');
      } else {
        triggerBlobDownload(blob, filename);
        showToast('Tu navegador no soporta compartir archivos directo; descargamos el PNG.', 'success');
      }
    } catch (err) {
      hideGlobalLoader();
      if (err?.name !== 'AbortError') {
        showToast(err.message || 'No se pudo compartir la imagen.', 'error');
      }
    } finally {
      btnShare.disabled = false;
    }
  });

  // Copywriter Dinámico con Gemini IA
  function setQuotaDisplay(quota) {
    if (!aiCopyQuotaEl || !quota) return;
    aiCopyQuotaEl.textContent = `${quota.remaining} / ${quota.limit} hoy`;
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  if (btnAiCopyRun) {
    btnAiCopyRun.addEventListener('click', async () => {
      if (!currentStore) return;
      aiCopyErrorEl.classList.add('hidden');
      btnAiCopyRun.disabled = true;
      const orig = btnAiCopyRun.textContent;
      btnAiCopyRun.textContent = 'Redactando con tu inventario real...';
      showGlobalLoader('Generando textos con Gemini IA...');

      try {
        const res = await fetch('/api/ai/copywriter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            storeId: currentStore.id,
            goal: aiCopyGoalSelect.value,
          }),
        });
        const data = await res.json();

        if (data.quota) {
          setQuotaDisplay(data.quota);
          if (typeof onAiQuotaUpdated === 'function') onAiQuotaUpdated(data.quota);
        }

        if (!res.ok) {
          aiCopyErrorEl.textContent = data.error || 'No se pudieron generar los textos.';
          aiCopyErrorEl.classList.remove('hidden');
          return;
        }

        aiCopiesListEl.innerHTML = '';
        const channelsData = data.channels || {};
        COPY_CHANNELS_META.forEach((ch) => {
          const copyText = String(channelsData[ch.key] || '').trim();
          if (!copyText) return;

          const card = document.createElement('div');
          card.className = 'ai-copy-card';

          const head = document.createElement('div');
          head.className = 'ai-copy-card__head';
          const label = document.createElement('strong');
          label.style.fontSize = '0.84rem';
          label.textContent = `${ch.icon} ${ch.label}`;

          const btnCopy = document.createElement('button');
          btnCopy.type = 'button';
          btnCopy.className = 'btn btn--secondary btn--sm';
          btnCopy.textContent = '📋 Copiar texto';
          btnCopy.addEventListener('click', async () => {
            try {
              await copyTextToClipboard(copyText);
              showToast(`Texto de ${ch.label} copiado al portapapeles.`, 'success');
            } catch {
              showToast('No se pudo copiar el texto automáticamente.', 'error');
            }
          });

          head.append(label, btnCopy);

          const p = document.createElement('p');
          p.className = 'ai-copy-card__text';
          p.textContent = copyText;

          card.append(head, p);
          aiCopiesListEl.appendChild(card);
        });

        aiCopiesListEl.classList.remove('hidden');
      } catch {
        aiCopyErrorEl.textContent = 'Error de conexión al generar textos con IA.';
        aiCopyErrorEl.classList.remove('hidden');
      } finally {
        hideGlobalLoader();
        btnAiCopyRun.disabled = false;
        btnAiCopyRun.textContent = orig;
      }
    });
  }

  // Cargar datos frescos de la tienda y renderizar
  async function refreshData(store) {
    if (store) currentStore = store;
    if (!currentStore) return;

    const qs = `store_id=${encodeURIComponent(currentStore.id)}`;
    try {
      const [prodRes, comboRes] = await Promise.all([
        fetch(`/api/catalog/products?${qs}`, { credentials: 'same-origin' }),
        fetch(`/api/catalog/combos?${qs}`, { credentials: 'same-origin' }),
      ]);
      const [prodData, comboData] = await Promise.all([prodRes.json(), comboRes.json()]);
      if (prodRes.ok) products = prodData.products || [];
      if (comboRes.ok) combos = comboData.combos || [];
    } catch {
      // Mantener los últimos datos cargados si falla la red
    }

    populateFeaturedOptions();
    updateCanvaStatusUI();
    await renderNow({ showLoader: true, loaderText: 'Renderizando pieza 1080×1920...' });
  }

  return {
    async loadStore(store) {
      revokeLocalObjectUrl();
      localCanvaFile = null;
      currentStore = store;
      titleEditedManually = false;
      activeTemplate = 'menu';
      updateTemplateControlsVisibility();

      // Si la tienda ya tiene un fondo guardado, activar el panel Canva para que lo vea listo
      const hasSavedBg = Boolean(store?.canva_bg_url);
      canvaToggle.checked = hasSavedBg;
      canvaControls.classList.toggle('hidden', !hasSavedBg);
      if (aiCopiesListEl) {
        aiCopiesListEl.innerHTML = '';
        aiCopiesListEl.classList.add('hidden');
      }
      if (aiCopyErrorEl) aiCopyErrorEl.classList.add('hidden');

      await refreshData(store);
    },
    setQuotaDisplay,
    async refresh(store) {
      await refreshData(store);
    },
  };
}
