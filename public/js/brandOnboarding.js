import {
  getContrastTextColor,
  loadImageFile,
  processLogoSource,
} from './imageProcessor.js';
import { hideGlobalLoader, showGlobalLoader } from './lottiePlayer.js';

export const ARCHETYPES = {
  artesanal: {
    id: 'artesanal',
    label: 'Orgánico / Artesanal',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap',
  },
  minimal: {
    id: 'minimal',
    label: 'Moderno / Minimal',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Space+Grotesk:wght@600;700&display=swap',
  },
  vibrante: {
    id: 'vibrante',
    label: 'Vibrante / Urbano',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=DM+Sans:wght@500;700;800&family=Syne:wght@700;800&display=swap',
  },
  pastel: {
    id: 'pastel',
    label: 'Repostería / Pastel',
    fontsUrl:
      'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Quicksand:wght@500;600;700&display=swap',
  },
};

const loadedFonts = new Set();

function ensureArchetypeFonts(archetypeId) {
  const config = ARCHETYPES[archetypeId] || ARCHETYPES.artesanal;
  if (loadedFonts.has(config.id)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = config.fontsUrl;
  document.head.appendChild(link);
  loadedFonts.add(config.id);
}

/**
 * Inicializa el módulo de Identidad Visual (Logo BFS + Paleta 3 colores + 4 Arquetipos + Vista Previa en Vivo).
 */
export function createBrandStudio({ onStoreUpdated, onAiQuotaUpdated, showToast }) {
  // Controles de logo
  const dropzone = document.getElementById('logo-dropzone');
  const fileInput = document.getElementById('logo-file-input');
  const logoFileNameEl = document.getElementById('logo-file-name');
  const logoWorkspace = document.getElementById('logo-workspace');
  const logoProcessedImg = document.getElementById('logo-processed-img');
  const logoSizeBadge = document.getElementById('logo-size-badge');
  const btnRemoveLogo = document.getElementById('btn-remove-logo');
  const bgRemovalControls = document.getElementById('bg-removal-controls');
  const toggleRemoveBg = document.getElementById('toggle-remove-bg');
  const toleranceRange = document.getElementById('bg-tolerance');
  const toleranceValueEl = document.getElementById('bg-tolerance-value');
  const btnReextractColors = document.getElementById('btn-reextract-colors');

  // Controles de paleta
  const colorInputs = {
    primary: document.getElementById('color-primary'),
    secondary: document.getElementById('color-secondary'),
    accent: document.getElementById('color-accent'),
  };
  const hexLabels = {
    primary: document.getElementById('hex-primary'),
    secondary: document.getElementById('hex-secondary'),
    accent: document.getElementById('hex-accent'),
  };

  // Selector de arquetipos
  const archetypeButtons = Array.from(
    document.querySelectorAll('#archetype-selector [data-archetype]')
  );

  // Vista previa en vivo
  const previewShell = document.getElementById('live-preview-shell');
  const previewArchetypeTag = document.getElementById('preview-archetype-tag');
  const previewBanner = document.getElementById('preview-banner');
  const previewLogoImg = document.getElementById('preview-logo-img');
  const previewMonogram = document.getElementById('preview-monogram');
  const previewStoreName = document.getElementById('preview-store-name');
  const previewPayments = document.getElementById('preview-payments');

  // Botón guardar identidad
  const btnSaveIdentity = document.getElementById('btn-save-identity');

  // Asistente de Identidad con Gemini IA (Fase 6)
  const aiBrandQuotaEl = document.getElementById('ai-brand-quota');
  const aiBrandErrorEl = document.getElementById('ai-brand-error');
  const aiBusinessTypeInput = document.getElementById('ai-business-type');
  const aiPersonalityInput = document.getElementById('ai-brand-personality');
  const btnAiBrandRun = document.getElementById('btn-ai-brand-run');
  const aiBrandResultEl = document.getElementById('ai-brand-result');
  const aiBrandSwatchesEl = document.getElementById('ai-brand-swatches');
  const aiBrandRationaleEl = document.getElementById('ai-brand-rationale');
  const aiBrandBannerTextEl = document.getElementById('ai-brand-banner-text');
  const aiApplyBannerToggle = document.getElementById('ai-apply-banner-toggle');
  const btnAiBrandApply = document.getElementById('btn-ai-brand-apply');

  let currentStore = null;
  let loadedSource = null; // Imagen original cargada en memoria para re-procesar tolerancia en vivo
  let pendingLogoBlob = null; // WebP listo para subir a Vercel Blob
  let pendingLogoDataUrl = null;
  let lastExtractedColors = null;
  let logoRemovedByUser = false;
  let reprocessTimer = null;
  let pendingAiSuggestion = null;
  let pendingBannerText = null;

  const state = {
    archetype: 'artesanal',
    colors: {
      primary: '#2D5A3D',
      secondary: '#F4EFE6',
      accent: '#D97742',
    },
    logoUrl: null,
  };

  function applyPaletteInputs() {
    for (const key of ['primary', 'secondary', 'accent']) {
      const hex = state.colors[key].toUpperCase();
      colorInputs[key].value = hex;
      hexLabels[key].textContent = hex;
    }
  }

  function applyArchetypeButtons() {
    for (const btn of archetypeButtons) {
      const isSelected = btn.dataset.archetype === state.archetype;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-checked', String(isSelected));
    }
  }

  function renderLivePreview() {
    if (!currentStore) return;
    ensureArchetypeFonts(state.archetype);

    const archetypeInfo = ARCHETYPES[state.archetype] || ARCHETYPES.artesanal;
    previewShell.setAttribute('data-archetype', archetypeInfo.id);
    previewArchetypeTag.textContent = archetypeInfo.label;

    previewShell.style.setProperty('--brand-primary', state.colors.primary);
    previewShell.style.setProperty('--brand-secondary', state.colors.secondary);
    previewShell.style.setProperty('--brand-accent', state.colors.accent);
    previewShell.style.setProperty(
      '--brand-on-primary',
      getContrastTextColor(state.colors.primary)
    );
    previewShell.style.setProperty(
      '--brand-on-secondary',
      getContrastTextColor(state.colors.secondary)
    );
    previewShell.style.setProperty(
      '--brand-on-accent',
      getContrastTextColor(state.colors.accent)
    );

    const bannerText =
      (pendingBannerText !== null ? pendingBannerText : currentStore.banner_text || '').trim() ||
      'Pedidos rápidos por WhatsApp · Atención personalizada';
    previewBanner.textContent = bannerText;

    previewStoreName.textContent = currentStore.name || 'Mi Tiendita';
    previewMonogram.textContent = (currentStore.name || 'T').trim().charAt(0).toUpperCase();

    const activeLogoSrc = pendingLogoDataUrl || (!logoRemovedByUser ? state.logoUrl : null);
    if (activeLogoSrc) {
      previewLogoImg.src = activeLogoSrc;
      previewLogoImg.classList.remove('hidden');
      previewMonogram.classList.add('hidden');
    } else {
      previewLogoImg.removeAttribute('src');
      previewLogoImg.classList.add('hidden');
      previewMonogram.classList.remove('hidden');
    }

    previewPayments.innerHTML = '';
    const methods = Array.isArray(currentStore.payment_methods)
      ? currentStore.payment_methods
      : [];
    const pills = [`+57 ${currentStore.whatsapp_number || '3000000000'}`, ...methods.slice(0, 3)];
    for (const text of pills) {
      const span = document.createElement('span');
      span.className = 'preview-pill';
      span.textContent = text;
      previewPayments.appendChild(span);
    }
  }

  async function runLogoProcessing({ applyExtractedColors = false } = {}) {
    if (!loadedSource) return;

    const removeBg = toggleRemoveBg.checked;
    const tolerance = Number(toleranceRange.value);
    toleranceValueEl.textContent = String(tolerance);

    try {
      const result = await processLogoSource(loadedSource, {
        removeBg,
        tolerance,
        maxBytes: 150 * 1024,
      });

      pendingLogoBlob = result.blob;
      pendingLogoDataUrl = result.dataUrl;
      lastExtractedColors = result.colors;
      logoRemovedByUser = false;

      logoProcessedImg.src = result.dataUrl;
      logoSizeBadge.textContent = 'Logo listo';
      logoWorkspace.classList.remove('hidden');
      bgRemovalControls.classList.remove('hidden');
      btnReextractColors.classList.remove('hidden');

      if (applyExtractedColors && result.colors) {
        state.colors = { ...result.colors };
        applyPaletteInputs();
      }

      renderLivePreview();
    } catch (err) {
      showToast(err.message || 'No se pudo procesar el logo.', 'error');
    }
  }

  async function handleFileSelected(file) {
    if (!file) return;
    if (logoFileNameEl) {
      logoFileNameEl.textContent = `Cargando: ${file.name}`;
      logoFileNameEl.classList.add('is-loaded');
    }
    try {
      loadedSource = await loadImageFile(file);
      await runLogoProcessing({ applyExtractedColors: true });
      if (logoFileNameEl) {
        logoFileNameEl.textContent = `✓ ${file.name}`;
        logoFileNameEl.title = file.name;
        logoFileNameEl.classList.add('is-loaded');
      }
      showToast('Logo limpio y paleta extraída automáticamente.', 'success');
    } catch (err) {
      if (logoFileNameEl) {
        logoFileNameEl.textContent = 'Foto de tu logo · Se optimiza al instante';
        logoFileNameEl.classList.remove('is-loaded');
      }
      showToast(err.message || 'Error al cargar el archivo.', 'error');
    } finally {
      fileInput.value = '';
    }
  }

  // Eventos de carga de logo (click y drag & drop)
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelected(file);
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelected(file);
  });

  toggleRemoveBg.addEventListener('change', () => {
    toleranceRange.disabled = !toggleRemoveBg.checked;
    runLogoProcessing({ applyExtractedColors: false });
  });

  toleranceRange.addEventListener('input', () => {
    toleranceValueEl.textContent = toleranceRange.value;
    clearTimeout(reprocessTimer);
    reprocessTimer = setTimeout(() => {
      runLogoProcessing({ applyExtractedColors: false });
    }, 65);
  });

  btnReextractColors.addEventListener('click', () => {
    if (!lastExtractedColors) return;
    state.colors = { ...lastExtractedColors };
    applyPaletteInputs();
    renderLivePreview();
    showToast('Paleta re-extraída desde tu logo.', 'success');
  });

  btnRemoveLogo.addEventListener('click', () => {
    loadedSource = null;
    pendingLogoBlob = null;
    pendingLogoDataUrl = null;
    lastExtractedColors = null;
    logoRemovedByUser = true;
    logoWorkspace.classList.add('hidden');
    btnReextractColors.classList.add('hidden');
    if (logoFileNameEl) {
      logoFileNameEl.textContent = 'PNG, JPG o WebP · Se procesa al instante en tu dispositivo';
      logoFileNameEl.removeAttribute('title');
      logoFileNameEl.classList.remove('is-loaded');
    }
    renderLivePreview();
  });

  // Eventos de color pickers
  for (const key of ['primary', 'secondary', 'accent']) {
    colorInputs[key].addEventListener('input', (e) => {
      const hex = String(e.target.value || '#000000').toUpperCase();
      state.colors[key] = hex;
      hexLabels[key].textContent = hex;
      renderLivePreview();
    });
  }

  // Eventos de arquetipos
  for (const btn of archetypeButtons) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.archetype;
      if (!ARCHETYPES[next]) return;
      state.archetype = next;
      applyArchetypeButtons();
      renderLivePreview();
    });
  }

  // Guardar identidad (sube WebP a Vercel Blob si hay nuevo logo y persiste brand_theme en Neon)
  btnSaveIdentity.addEventListener('click', async () => {
    if (!currentStore) return;

    btnSaveIdentity.disabled = true;
    const originalText = btnSaveIdentity.textContent;
    btnSaveIdentity.textContent = 'Guardando identidad...';

    try {
      let finalLogoUrl = logoRemovedByUser ? null : state.logoUrl;

      if (pendingLogoDataUrl) {
        btnSaveIdentity.textContent = 'Guardando logo...';
        const previousLogoUrl = currentStore.brand_theme?.logo_url || currentStore.logo_url || '';

        const uploadRes = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            store_id: currentStore.id,
            dataUrl: pendingLogoDataUrl,
            folder: 'logos',
            filename: `${currentStore.slug || 'logo'}-logo.webp`,
            oldUrl: previousLogoUrl || null,
          }),
        });
        const uploadData = await uploadRes.json();

        if (!uploadRes.ok) {
          throw new Error(uploadData.error || 'No se pudo guardar el logo.');
        }

        finalLogoUrl = uploadData.url;
      }

      btnSaveIdentity.textContent = 'Guardando en tu tienda...';
      const brandTheme = {
        archetype: state.archetype,
        primary: state.colors.primary,
        secondary: state.colors.secondary,
        accent: state.colors.accent,
        logo_url: finalLogoUrl || '',
      };

      const updatePayload = {
        id: currentStore.id,
        brand_theme: brandTheme,
      };
      if (pendingBannerText !== null) {
        updatePayload.banner_text = pendingBannerText;
      }

      const res = await fetch('/api/stores', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(updatePayload),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar la identidad visual.');
      }

      pendingLogoBlob = null;
      pendingLogoDataUrl = null;
      pendingBannerText = null;
      logoRemovedByUser = false;
      state.logoUrl = data.store.brand_theme?.logo_url || null;

      onStoreUpdated(data.store);
      showToast('Identidad visual guardada correctamente.', 'success');
    } catch (err) {
      showToast(err.message || 'Error al guardar identidad.', 'error');
    } finally {
      btnSaveIdentity.disabled = false;
      btnSaveIdentity.textContent = originalText;
    }
  });

  // Asistente de Identidad con Gemini IA
  function setQuotaDisplay(quota) {
    if (!aiBrandQuotaEl || !quota) return;
    aiBrandQuotaEl.textContent = `${quota.remaining} / ${quota.limit} hoy`;
  }

  async function fetchAiQuota(storeId) {
    try {
      const res = await fetch(`/api/ai/brand-assistant?storeId=${encodeURIComponent(storeId)}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.quota) {
        setQuotaDisplay(data.quota);
        if (typeof onAiQuotaUpdated === 'function') onAiQuotaUpdated(data.quota);
      }
    } catch {
      // Silencioso
    }
  }

  if (btnAiBrandRun) {
    btnAiBrandRun.addEventListener('click', async () => {
      if (!currentStore) return;
      aiBrandErrorEl.classList.add('hidden');
      const businessType = aiBusinessTypeInput.value.trim();
      const brandPersonality = aiPersonalityInput.value.trim();

      if (businessType.length < 3) {
        aiBrandErrorEl.textContent = 'Escribe brevemente qué vendes (mínimo 3 caracteres).';
        aiBrandErrorEl.classList.remove('hidden');
        aiBusinessTypeInput.focus();
        return;
      }

      btnAiBrandRun.disabled = true;
      const orig = btnAiBrandRun.textContent;
      btnAiBrandRun.textContent = 'Consultando a la IA...';
      showGlobalLoader('Optimizando tu marca con IA...');

      try {
        const res = await fetch('/api/ai/brand-assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            storeId: currentStore.id,
            businessType,
            brandPersonality,
            colors: state.colors,
          }),
        });
        const data = await res.json();

        if (data.quota) {
          setQuotaDisplay(data.quota);
          if (typeof onAiQuotaUpdated === 'function') onAiQuotaUpdated(data.quota);
        }

        if (!res.ok) {
          aiBrandErrorEl.textContent = data.error || 'No se pudo generar la propuesta de IA.';
          aiBrandErrorEl.classList.remove('hidden');
          return;
        }

        pendingAiSuggestion = data;
        aiBrandSwatchesEl.innerHTML = '';
        const swatches = [
          { label: 'Primario', hex: data.primary },
          { label: 'Secundario', hex: data.secondary },
          { label: 'Acento', hex: data.accent },
        ];
        for (const s of swatches) {
          const item = document.createElement('span');
          item.className = 'ai-swatch';
          const dot = document.createElement('span');
          dot.className = 'ai-swatch__dot';
          if (/^#[0-9A-Fa-f]{6}$/.test(String(s.hex || ''))) {
            dot.style.background = s.hex;
          }
          const txt = document.createElement('span');
          txt.textContent = `${s.label} ${s.hex}`;
          item.append(dot, txt);
          aiBrandSwatchesEl.appendChild(item);
        }
        const archTag = document.createElement('span');
        archTag.className = 'ai-swatch';
        archTag.textContent = `Estilo: ${ARCHETYPES[data.archetype]?.label || data.archetype}`;
        aiBrandSwatchesEl.appendChild(archTag);

        aiBrandRationaleEl.textContent = data.rationale || '';
        aiBrandBannerTextEl.textContent = data.banner_suggestion || '—';
        aiBrandResultEl.classList.remove('hidden');
      } catch {
        aiBrandErrorEl.textContent = 'Error de conexión con el asistente de IA.';
        aiBrandErrorEl.classList.remove('hidden');
      } finally {
        hideGlobalLoader();
        btnAiBrandRun.disabled = false;
        btnAiBrandRun.textContent = orig;
      }
    });
  }

  if (btnAiBrandApply) {
    btnAiBrandApply.addEventListener('click', () => {
      if (!pendingAiSuggestion) return;
      state.colors = {
        primary: pendingAiSuggestion.primary,
        secondary: pendingAiSuggestion.secondary,
        accent: pendingAiSuggestion.accent,
      };
      if (ARCHETYPES[pendingAiSuggestion.archetype]) {
        state.archetype = pendingAiSuggestion.archetype;
      }
      if (aiApplyBannerToggle?.checked && pendingAiSuggestion.banner_suggestion) {
        pendingBannerText = pendingAiSuggestion.banner_suggestion;
      }

      applyPaletteInputs();
      applyArchetypeButtons();
      renderLivePreview();
      showToast('Sugerencia aplicada en vista previa. Toca "Guardar identidad" para confirmar.', 'success');
    });
  }

  // Cargar datos de una tienda en el estudio
  function loadStore(store) {
    currentStore = store;
    loadedSource = null;
    pendingLogoBlob = null;
    pendingLogoDataUrl = null;
    lastExtractedColors = null;
    pendingAiSuggestion = null;
    pendingBannerText = null;
    logoRemovedByUser = false;
    if (aiBrandResultEl) aiBrandResultEl.classList.add('hidden');
    if (aiBrandErrorEl) aiBrandErrorEl.classList.add('hidden');
    fetchAiQuota(store.id);

    const theme = store.brand_theme || {};
    const colors = theme.colors || {};

    state.archetype = ARCHETYPES[theme.archetype] ? theme.archetype : 'artesanal';
    state.colors = {
      primary: (theme.primary || colors.primary || '#4A2C5A').toUpperCase(),
      secondary: (theme.secondary || colors.secondary || '#F8F3EC').toUpperCase(),
      accent: (theme.accent || colors.accent || '#D96B43').toUpperCase(),
    };
    state.logoUrl = theme.logo_url || theme.logoUrl || store.logo_url || null;

    toggleRemoveBg.checked = true;
    toleranceRange.disabled = false;
    toleranceRange.value = '32';
    toleranceValueEl.textContent = '32';
    btnReextractColors.classList.add('hidden');

    if (state.logoUrl) {
      logoProcessedImg.src = state.logoUrl;
      logoSizeBadge.textContent = 'Logo guardado';
      logoWorkspace.classList.remove('hidden');
      bgRemovalControls.classList.add('hidden');
      if (logoFileNameEl) {
        logoFileNameEl.textContent = '✓ Logo guardado en tu tienda';
        logoFileNameEl.removeAttribute('title');
        logoFileNameEl.classList.add('is-loaded');
      }
    } else {
      logoWorkspace.classList.add('hidden');
      if (logoFileNameEl) {
        logoFileNameEl.textContent = 'Foto de tu logo · Se optimiza al instante';
        logoFileNameEl.removeAttribute('title');
        logoFileNameEl.classList.remove('is-loaded');
      }
    }

    applyPaletteInputs();
    applyArchetypeButtons();
    renderLivePreview();
  }

  return {
    loadStore,
    setQuotaDisplay,
    refreshStoreMeta(store) {
      currentStore = store;
      renderLivePreview();
    },
  };
}
