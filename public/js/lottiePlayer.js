// Tiendita — Reproductor reutilizable de lottie-web (lottie_light.min.js)
// Respeta prefers-reduced-motion, ofrece respaldo SVG inmediato y destruye instancias previas.

const LOTTIE_PATHS = {
  intro: '/assets/lottie/tiendita-logo-intro.json',
  loader: '/assets/lottie/tiendita-loader.json',
  success: '/assets/lottie/tiendita-success.json',
};

const containerAnimations = new WeakMap();
let lottieReadyPromise = null;

// Estado del overlay global de carga
let loaderOverlayEl = null;
let loaderAnimContainerEl = null;
let loaderTextEl = null;
let loaderAnimInstance = null;
let loaderDepth = 0;

// Estado del modal de confirmación de éxito
let successBackdropEl = null;
let successAnimContainerEl = null;
let successTitleEl = null;
let successSubtitleEl = null;
let successAnimInstance = null;
let successCloseTimer = null;

function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function waitForLottie(timeoutMs = 2500) {
  if (window.lottie && typeof window.lottie.loadAnimation === 'function') {
    return Promise.resolve(window.lottie);
  }
  if (lottieReadyPromise) return lottieReadyPromise;

  lottieReadyPromise = new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      if (window.lottie && typeof window.lottie.loadAnimation === 'function') {
        resolve(window.lottie);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(check, 50);
    };

    const scriptEl = document.querySelector('script[src*="lottie"]');
    if (scriptEl) {
      scriptEl.addEventListener(
        'load',
        () => resolve(window.lottie && typeof window.lottie.loadAnimation === 'function' ? window.lottie : null),
        { once: true }
      );
      scriptEl.addEventListener('error', () => resolve(null), { once: true });
    }
    check();
  }).then((lib) => {
    if (!lib) lottieReadyPromise = null;
    return lib;
  });

  return lottieReadyPromise;
}

function destroyAnimationOn(container) {
  if (!container) return;
  const prev = containerAnimations.get(container);
  if (prev) {
    try {
      prev.destroy();
    } catch {
      // Ignorar si ya estaba destruida
    }
    containerAnimations.delete(container);
  }
}

function renderFallbackImage(container, src, alt, sizePx = null) {
  if (!container) return;
  container.innerHTML = '';
  if (!src) return;
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt || 'Tiendita';
  if (sizePx) {
    img.width = sizePx;
    img.height = sizePx;
    img.style.width = `${sizePx}px`;
    img.style.height = `${sizePx}px`;
  }
  img.style.objectFit = 'contain';
  container.appendChild(img);
}

function renderSuccessFallbackSvg(container, sizePx = 110) {
  if (!container) return;
  container.innerHTML = `
    <svg width="${sizePx}" height="${sizePx}" viewBox="0 0 110 110" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="55" cy="55" r="46" fill="rgba(20, 58, 47, 0.12)" stroke="#143A2F" stroke-width="5"/>
      <path d="M35 56.5L48.5 70L75 42" stroke="#143A2F" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;
}

/**
 * Monta una animación Lottie arbitraria dentro de un contenedor con fallback SVG seguro.
 */
export async function mountInlineLottie(
  container,
  { path, loop = false, autoplay = true, size = null, fallbackImgSrc = '', fallbackAlt = 'Tiendita' } = {}
) {
  if (!container) return null;
  destroyAnimationOn(container);

  if (prefersReducedMotion()) {
    if (fallbackImgSrc) {
      renderFallbackImage(container, fallbackImgSrc, fallbackAlt, size);
    } else if (path === LOTTIE_PATHS.success) {
      renderSuccessFallbackSvg(container, size || 110);
    }
    return null;
  }

  const lottieLib = await waitForLottie();
  if (!lottieLib) {
    if (fallbackImgSrc) {
      renderFallbackImage(container, fallbackImgSrc, fallbackAlt, size);
    } else if (path === LOTTIE_PATHS.success) {
      renderSuccessFallbackSvg(container, size || 110);
    }
    return null;
  }

  destroyAnimationOn(container);
  container.innerHTML = '';

  try {
    const anim = lottieLib.loadAnimation({
      container,
      renderer: 'svg',
      loop,
      autoplay,
      path,
      rendererSettings: {
        preserveAspectRatio: 'xMidYMid meet',
      },
    });

    anim.addEventListener('data_failed', () => {
      destroyAnimationOn(container);
      if (fallbackImgSrc) {
        renderFallbackImage(container, fallbackImgSrc, fallbackAlt, size);
      } else if (path === LOTTIE_PATHS.success) {
        renderSuccessFallbackSvg(container, size || 110);
      }
    });

    containerAnimations.set(container, anim);
    return anim;
  } catch {
    if (fallbackImgSrc) {
      renderFallbackImage(container, fallbackImgSrc, fallbackAlt, size);
    } else if (path === LOTTIE_PATHS.success) {
      renderSuccessFallbackSvg(container, size || 110);
    }
    return null;
  }
}

/**
 * 1) Intro oficial de marca (tiendita-logo-intro.json, loop: false, autoplay: true, queda en último frame).
 */
export async function mountBrandIntro(
  container,
  fallbackImgSrc = '/assets/brand/logo-horizontal-green.svg'
) {
  return mountInlineLottie(container, {
    path: LOTTIE_PATHS.intro,
    loop: false,
    autoplay: true,
    fallbackImgSrc,
    fallbackAlt: 'Tiendita',
  });
}

function ensureGlobalLoaderElements() {
  if (loaderOverlayEl) return;

  loaderOverlayEl = document.createElement('div');
  loaderOverlayEl.id = 'td-global-loader';
  loaderOverlayEl.className = 'td-global-loader is-hidden';
  loaderOverlayEl.setAttribute('role', 'status');
  loaderOverlayEl.setAttribute('aria-live', 'polite');

  loaderAnimContainerEl = document.createElement('div');
  loaderAnimContainerEl.className = 'td-global-loader__anim';
  loaderAnimContainerEl.setAttribute('aria-hidden', 'true');

  loaderTextEl = document.createElement('p');
  loaderTextEl.className = 'td-global-loader__text';

  loaderOverlayEl.append(loaderAnimContainerEl, loaderTextEl);
  document.body.appendChild(loaderOverlayEl);
}

/**
 * 2) Overlay global minimalista sobre fondo marfil translúcido (tiendita-loader.json, 64x64px, loop: true).
 */
export async function showGlobalLoader(text = 'Cargando...') {
  ensureGlobalLoaderElements();
  loaderDepth += 1;
  loaderTextEl.textContent = text || 'Cargando...';

  const wasHidden = loaderOverlayEl.classList.contains('is-hidden');
  loaderOverlayEl.classList.remove('is-hidden');

  if (!wasHidden && loaderAnimInstance) {
    return loaderAnimInstance;
  }

  if (loaderAnimInstance) {
    try {
      loaderAnimInstance.destroy();
    } catch {
      // Ignorar
    }
    loaderAnimInstance = null;
  }

  loaderAnimInstance = await mountInlineLottie(loaderAnimContainerEl, {
    path: LOTTIE_PATHS.loader,
    loop: true,
    autoplay: true,
    size: 64,
    fallbackImgSrc: '/assets/brand/isotipo-ti-green.svg',
    fallbackAlt: 'Cargando',
  });

  // Si se llamó hideGlobalLoader antes de que terminara de montar, destruir inmediatamente
  if (loaderDepth <= 0 && loaderAnimInstance) {
    try {
      loaderAnimInstance.destroy();
    } catch {
      // Ignorar
    }
    loaderAnimInstance = null;
    loaderOverlayEl.classList.add('is-hidden');
  }

  return loaderAnimInstance;
}

export function hideGlobalLoader({ force = false } = {}) {
  loaderDepth = force ? 0 : Math.max(0, loaderDepth - 1);
  if (loaderDepth > 0 || !loaderOverlayEl) return;

  loaderOverlayEl.classList.add('is-hidden');
  if (loaderAnimInstance) {
    try {
      loaderAnimInstance.destroy();
    } catch {
      // Ignorar
    }
    loaderAnimInstance = null;
  }
  destroyAnimationOn(loaderAnimContainerEl);
}

function dismissSuccessFeedback() {
  clearTimeout(successCloseTimer);
  successCloseTimer = null;
  if (successBackdropEl) {
    successBackdropEl.classList.add('is-hidden');
  }
  if (successAnimInstance) {
    try {
      successAnimInstance.destroy();
    } catch {
      // Ignorar
    }
    successAnimInstance = null;
  }
  destroyAnimationOn(successAnimContainerEl);
}

function ensureSuccessFeedbackElements() {
  if (successBackdropEl) return;

  successBackdropEl = document.createElement('div');
  successBackdropEl.id = 'td-success-modal';
  successBackdropEl.className = 'td-success-backdrop is-hidden';
  successBackdropEl.setAttribute('role', 'status');
  successBackdropEl.setAttribute('aria-live', 'polite');

  const card = document.createElement('div');
  card.className = 'td-success-card';

  successAnimContainerEl = document.createElement('div');
  successAnimContainerEl.className = 'td-success-card__anim';
  successAnimContainerEl.setAttribute('aria-hidden', 'true');

  successTitleEl = document.createElement('h3');
  successTitleEl.className = 'td-success-card__title';

  successSubtitleEl = document.createElement('p');
  successSubtitleEl.className = 'td-success-card__subtitle';

  card.append(successAnimContainerEl, successTitleEl, successSubtitleEl);
  successBackdropEl.appendChild(card);

  successBackdropEl.addEventListener('click', (e) => {
    if (e.target === successBackdropEl) dismissSuccessFeedback();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && successBackdropEl && !successBackdropEl.classList.contains('is-hidden')) {
      dismissSuccessFeedback();
    }
  });

  document.body.appendChild(successBackdropEl);
}

/**
 * 3) Modal / Toast limpio de éxito (tiendita-success.json, loop: false, 110x110px).
 */
export async function showSuccessFeedback(
  title = '¡Listo!',
  subtitle = '',
  durationMs = 2400
) {
  ensureSuccessFeedbackElements();
  clearTimeout(successCloseTimer);

  if (successAnimInstance) {
    try {
      successAnimInstance.destroy();
    } catch {
      // Ignorar
    }
    successAnimInstance = null;
  }

  successTitleEl.textContent = title || '¡Listo!';
  successSubtitleEl.textContent = subtitle || '';
  successSubtitleEl.style.display = subtitle ? '' : 'none';
  successBackdropEl.classList.remove('is-hidden');

  successAnimInstance = await mountInlineLottie(successAnimContainerEl, {
    path: LOTTIE_PATHS.success,
    loop: false,
    autoplay: true,
    size: 110,
    fallbackImgSrc: '',
    fallbackAlt: title || 'Éxito',
  });

  if (Number(durationMs) > 0) {
    successCloseTimer = setTimeout(() => {
      dismissSuccessFeedback();
    }, Number(durationMs));
  }

  return dismissSuccessFeedback;
}
