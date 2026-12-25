// Tiendita — Lógica de autenticación (Enlace Mágico + Correo y Contraseña)

import { mountBrandIntro, showSuccessFeedback } from './lottiePlayer.js';

const loginBrandIntroEl = document.getElementById('login-brand-intro');
if (loginBrandIntroEl) {
  mountBrandIntro(loginBrandIntroEl, '/assets/brand/logo-stacked-green.svg');
}

const feedbackEl = document.getElementById('auth-feedback');
const tabMagic = document.getElementById('tab-magic');
const tabPassword = document.getElementById('tab-password');
const panelMagic = document.getElementById('panel-magic');
const panelPassword = document.getElementById('panel-password');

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

// Leer errores de redirección de /api/auth/verify
const params = new URLSearchParams(window.location.search);
const urlError = params.get('error');
if (urlError === 'enlace_expirado') {
  showFeedback(
    'Tu enlace mágico expiró o ya fue utilizado. Solicita uno nuevo.',
    'error'
  );
} else if (urlError === 'enlace_invalido') {
  showFeedback('El enlace de acceso no es válido. Solicita uno nuevo.', 'error');
} else if (urlError === 'error_verificacion') {
  showFeedback(
    'Ocurrió un problema verificando tu acceso. Intenta nuevamente.',
    'error'
  );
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
