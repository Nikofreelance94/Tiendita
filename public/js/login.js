// Tiendita — Lógica de autenticación (Google + Enlace Mágico + Correo y Contraseña)

import { mountBrandIntro, showSuccessFeedback } from './lottiePlayer.js';

const loginBrandIntroEl = document.getElementById('login-brand-intro');
if (loginBrandIntroEl) {
  mountBrandIntro(loginBrandIntroEl, '/assets/brand/logo-stacked-green.svg');
}

const feedbackEl = document.getElementById('auth-feedback');
const googleLoginBtn = document.getElementById('google-login-btn');
const googleLoginLabel = document.getElementById('google-login-label');
const webviewNoticeEl = document.getElementById('webview-notice');
const copyLoginLinkBtn = document.getElementById('copy-login-link-btn');

const tabMagic = document.getElementById('tab-magic');
const tabPassword = document.getElementById('tab-password');
const panelMagic = document.getElementById('panel-magic');
const panelPassword = document.getElementById('panel-password');

const SOCIAL_WEBVIEW_RE =
  /Instagram|FBAN|FBAV|FB_IAB|TikTok|BytedanceWebview|musical_ly|LinkedInApp|Line\//i;

const URL_ERROR_MESSAGES = {
  google_cancelled:
    'Cancelaste el ingreso con Google. Puedes intentarlo de nuevo o entrar con tu correo.',
  google_unverified:
    'Tu cuenta de Google necesita tener el correo verificado para continuar.',
  google_unavailable:
    'El ingreso con Google no está disponible en este momento. Puedes ingresar con tu correo.',
  google_failed:
    'No pudimos completar el ingreso con Google. Intenta de nuevo o entra con tu correo.',
  enlace_expirado:
    'Tu enlace mágico expiró o ya fue utilizado. Solicita uno nuevo.',
  enlace_invalido:
    'El enlace de acceso no es válido. Solicita uno nuevo.',
  error_verificacion:
    'Ocurrió un problema verificando tu acceso. Intenta nuevamente.',
};

const magicEmailInput = document.getElementById('magic-email');
const magicSubmitBtn = document.getElementById('magic-submit');

const pwEmailInput = document.getElementById('pw-email');
const pwPasswordInput = document.getElementById('pw-password');
const pwSubmitBtn = document.getElementById('pw-submit');
const pwModeText = document.getElementById('pw-mode-text');
const pwModeToggle = document.getElementById('pw-mode-toggle');

let passwordMode = 'login'; // 'login' | 'register'

function showFeedback(message, type = 'info') {
  feedbackEl.textContent = message;
  feedbackEl.className = `alert alert--${type}`;
}

function clearFeedback() {
  feedbackEl.textContent = '';
  feedbackEl.className = 'alert hidden';
}

function setActiveTab(tab) {
  clearFeedback();
  const isMagic = tab === 'magic';
  tabMagic.setAttribute('aria-selected', String(isMagic));
  tabPassword.setAttribute('aria-selected', String(!isMagic));
  panelMagic.classList.toggle('hidden', !isMagic);
  panelPassword.classList.toggle('hidden', isMagic);
}

function updatePasswordModeUI() {
  clearFeedback();
  if (passwordMode === 'register') {
    pwSubmitBtn.textContent = 'Crear cuenta y entrar';
    pwPasswordInput.setAttribute('autocomplete', 'new-password');
    pwModeText.textContent = '¿Ya tienes cuenta?';
    pwModeToggle.textContent = 'Iniciar sesión';
  } else {
    pwSubmitBtn.textContent = 'Iniciar sesión';
    pwPasswordInput.setAttribute('autocomplete', 'current-password');
    pwModeText.textContent = '¿Aún no tienes cuenta?';
    pwModeToggle.textContent = 'Crear cuenta ahora';
  }
}

tabMagic.addEventListener('click', () => setActiveTab('magic'));
tabPassword.addEventListener('click', () => setActiveTab('password'));

pwModeToggle.addEventListener('click', () => {
  passwordMode = passwordMode === 'login' ? 'register' : 'login';
  updatePasswordModeUI();
});

// Detector de navegadores internos de redes sociales (evita 403 disallowed_useragent de Google)
const isSocialWebView = SOCIAL_WEBVIEW_RE.test(navigator.userAgent || '');
if (isSocialWebView) {
  if (googleLoginBtn) {
    googleLoginBtn.classList.add('hidden');
  }
  if (webviewNoticeEl) {
    webviewNoticeEl.classList.remove('hidden');
  }
}

async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('No se pudo copiar');
  }
}

if (copyLoginLinkBtn) {
  let copyTimerId = null;
  copyLoginLinkBtn.addEventListener('click', async () => {
    const loginUrl = `${window.location.origin}/login`;
    try {
      await copyTextWithFallback(loginUrl);
      copyLoginLinkBtn.textContent = '¡Enlace copiado!';
      clearTimeout(copyTimerId);
      copyTimerId = setTimeout(() => {
        copyLoginLinkBtn.textContent = 'Copiar enlace';
      }, 2500);
    } catch {
      showFeedback(
        'No pudimos copiar el enlace automáticamente. Puedes copiar la dirección desde arriba y abrirla en Chrome o Safari.',
        'info'
      );
    }
  });
}

function resetGoogleButton() {
  if (!googleLoginBtn) return;
  googleLoginBtn.disabled = false;
  if (googleLoginLabel) {
    googleLoginLabel.textContent = 'Continuar con Google';
  }
}

if (googleLoginBtn) {
  googleLoginBtn.addEventListener('click', () => {
    clearFeedback();
    googleLoginBtn.disabled = true;
    if (googleLoginLabel) {
      googleLoginLabel.textContent = 'Conectando con Google...';
    }
    window.location.href = '/api/auth/google';
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      resetGoogleButton();
    }
  });
}

// Leer errores de redirección (Google y Enlace Mágico) y limpiar ?error= de la URL
const params = new URLSearchParams(window.location.search);
const urlError = params.get('error');
if (urlError && URL_ERROR_MESSAGES[urlError]) {
  showFeedback(URL_ERROR_MESSAGES[urlError], 'error');
}
if (params.has('error')) {
  params.delete('error');
  const nextQuery = params.toString();
  const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);
}

// Redirigir si ya existe sesión activa
(async () => {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.ok) {
      window.location.replace('/admin');
    }
  } catch {
    // Continuar en login
  }
})();

// Envío de Enlace Mágico
panelMagic.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();

  const email = magicEmailInput.value.trim().toLowerCase();
  if (!email) {
    showFeedback('Ingresa tu correo electrónico.', 'error');
    magicEmailInput.focus();
    return;
  }

  magicSubmitBtn.disabled = true;
  const originalLabel = magicSubmitBtn.textContent;
  magicSubmitBtn.textContent = 'Enviando enlace...';

  try {
    const res = await fetch('/api/auth/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();

    if (!res.ok) {
      showFeedback(data.error || 'No pudimos enviar el enlace.', 'error');
      return;
    }

    const successMsg =
      data.message || 'Te enviamos un enlace mágico. Revisa tu bandeja de entrada o carpeta de spam.';
    showFeedback(successMsg, 'success');
    showSuccessFeedback('¡Revisa tu correo!', successMsg, 3200);
  } catch {
    showFeedback('Error de conexión con el servidor. Intenta de nuevo.', 'error');
  } finally {
    magicSubmitBtn.disabled = false;
    magicSubmitBtn.textContent = originalLabel;
  }
});

// Envío con Correo y Contraseña
panelPassword.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();

  const email = pwEmailInput.value.trim().toLowerCase();
  const password = pwPasswordInput.value;

  if (!email || password.length < 8) {
    showFeedback(
      'Ingresa un correo válido y una contraseña de al menos 8 caracteres.',
      'error'
    );
    return;
  }

  pwSubmitBtn.disabled = true;
  const originalLabel = pwSubmitBtn.textContent;
  pwSubmitBtn.textContent =
    passwordMode === 'register' ? 'Creando cuenta...' : 'Ingresando...';

  try {
    const res = await fetch('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ email, password, mode: passwordMode }),
    });
    const data = await res.json();

    if (!res.ok) {
      showFeedback(data.error || 'No se pudo completar el acceso.', 'error');
      return;
    }

    window.location.replace('/admin');
  } catch {
    showFeedback('Error de conexión con el servidor. Intenta de nuevo.', 'error');
  } finally {
    pwSubmitBtn.disabled = false;
    pwSubmitBtn.textContent = originalLabel;
  }
});
