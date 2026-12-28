// Tiendita — Controlador de Pedidos -> Asistente (Configuración + Simulador en vivo)

import { showSuccessFeedback } from './lottiePlayer.js';

const SOURCE_LABELS = {
  rule: 'Respuesta automática · sin gasto',
  ai: 'Respuesta inteligente',
  fallback: 'Menú de respaldo',
};

const QUICK_ACTION_TEXT = {
  ver_catalogo: 'Ver catálogo',
  medios_pago: 'Medios de pago',
  horarios: 'Horarios',
  hablar_humano: 'Hablar con alguien',
};

export function createAssistantManager({ showToast } = {}) {
  const statusDotEl = document.getElementById('assistant-status-dot');
  const enabledToggle = document.getElementById('bot-enabled-toggle');
  const enabledLabel = document.getElementById('bot-enabled-label');

  // Cupo y soporte
  const quotaTrialWrap = document.getElementById('bot-quota-trial-wrap');
  const quotaTrialText = document.getElementById('bot-quota-trial-text');
  const quotaBarFill = document.getElementById('bot-quota-bar-fill');
  const quotaExhaustedNote = document.getElementById('bot-quota-exhausted-note');
  const quotaPersonalOk = document.getElementById('bot-quota-personal-ok');
  const quotaPersonalWarn = document.getElementById('bot-quota-personal-warn');
  const btnRequestMore = document.getElementById('btn-bot-request-more');

  // Formulario de configuración
  const formSettings = document.getElementById('form-bot-settings');
  const settingsErrorEl = document.getElementById('bot-settings-error');
  const nameInput = document.getElementById('bot-assistant-name');
  const toneButtons = Array.from(
    document.querySelectorAll('#bot-tone-selector [data-bot-tone]')
  );
  const welcomeInput = document.getElementById('bot-welcome-message');
  const pauseButtons = Array.from(
    document.querySelectorAll('#bot-pause-selector [data-bot-pause]')
  );
  const hoursInput = document.getElementById('bot-business-hours');
  const outOfHoursInput = document.getElementById('bot-out-of-hours');
  const shippingInput = document.getElementById('bot-shipping-info');
  const faqListEl = document.getElementById('bot-faq-list');
  const faqCountEl = document.getElementById('bot-faq-count');
  const btnAddFaq = document.getElementById('btn-bot-add-faq');
  const btnSave = document.getElementById('btn-bot-save');

  // Simulador
  const unsavedHintEl = document.getElementById('bot-unsaved-hint');
  const btnSaveInline = document.getElementById('btn-bot-save-inline');
  const quickActionBtns = Array.from(
    document.querySelectorAll('#bot-quick-actions [data-quick-action]')
  );
  const btnSimReset = document.getElementById('btn-bot-sim-reset');
  const chatBoxEl = document.getElementById('bot-chat-messages');
  const simForm = document.getElementById('bot-sim-form');
  const simInput = document.getElementById('bot-sim-input');
  const btnSimSend = document.getElementById('btn-bot-sim-send');

  let currentStore = null;
  let selectedTone = 'cercano';
  let selectedPause = 30;
  let faqItems = [];
  let hasUnsavedChanges = false;
  let isSimBusy = false;

  function setUnsavedState(dirty) {
    hasUnsavedChanges = Boolean(dirty);
    if (unsavedHintEl) {
      unsavedHintEl.classList.toggle('hidden', !hasUnsavedChanges);
    }
  }

  function updateEnabledVisual(isEnabled) {
    if (enabledToggle) enabledToggle.checked = Boolean(isEnabled);
    if (enabledLabel) enabledLabel.textContent = isEnabled ? 'Activo' : 'Pausado';
    if (statusDotEl) statusDotEl.classList.toggle('is-on', Boolean(isEnabled));
  }

  function applyToneSelection(tone) {
    selectedTone = ['cercano', 'directo', 'formal'].includes(tone) ? tone : 'cercano';
    for (const btn of toneButtons) {
      const active = btn.dataset.botTone === selectedTone;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  function applyPauseSelection(minutes) {
    const val = [15, 30, 60].includes(Number(minutes)) ? Number(minutes) : 30;
    selectedPause = val;
    for (const btn of pauseButtons) {
      const active = Number(btn.dataset.botPause) === val;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  function renderQuota(quota, supportUrl) {
    const q = quota || {
      ai_mode: 'trial_10',
      trial_used: 0,
      trial_limit: 10,
      key_status: 'none',
      has_personal_key: false,
    };

    const mode = q.ai_mode || 'trial_10';
    const isTrial = mode === 'trial_10';
    const hasKeyProblem =
      (mode === 'byok_gemini' || mode === 'byok_openai') &&
      (q.key_status === 'invalid' || q.key_status === 'quota_exceeded');

    if (quotaTrialWrap) quotaTrialWrap.classList.toggle('hidden', !isTrial);
    if (quotaPersonalOk) quotaPersonalOk.classList.toggle('hidden', isTrial || hasKeyProblem);
    if (quotaPersonalWarn) quotaPersonalWarn.classList.toggle('hidden', !hasKeyProblem);

    let emphasizeRequestBtn = false;

    if (isTrial) {
      const used = Math.max(0, Number(q.trial_used || 0));
      const limit = Math.max(1, Number(q.trial_limit ?? 10));
      const remaining = Math.max(0, limit - used);
      const pct = Math.min(100, Math.round((used / limit) * 100));

      if (quotaTrialText) {
        quotaTrialText.textContent = `Prueba gratuita: ${used} de ${limit} respuestas inteligentes usadas`;
      }
      if (quotaBarFill) {
        quotaBarFill.style.width = `${pct}%`;
        quotaBarFill.classList.toggle('is-full', remaining === 0);
      }
      if (quotaExhaustedNote) {
        quotaExhaustedNote.classList.toggle('hidden', remaining > 0);
      }
      emphasizeRequestBtn = remaining <= 2;
    } else if (hasKeyProblem) {
      emphasizeRequestBtn = true;
    }

    if (btnRequestMore) {
      if (supportUrl !== undefined) {
        if (supportUrl) {
          btnRequestMore.href = supportUrl;
          btnRequestMore.classList.remove('hidden');
        } else {
          btnRequestMore.classList.add('hidden');
        }
      }
      btnRequestMore.classList.toggle('btn--primary', emphasizeRequestBtn);
      btnRequestMore.classList.toggle('btn--secondary', !emphasizeRequestBtn);
    }
  }

  function renderFaqList() {
    if (!faqListEl) return;
    faqListEl.innerHTML = '';
    if (faqCountEl) faqCountEl.textContent = `${faqItems.length} / 5`;
    if (btnAddFaq) btnAddFaq.disabled = faqItems.length >= 5;

    if (faqItems.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'field__hint';
      empty.textContent =
        'Agrega hasta 5 dudas frecuentes (ej. tiempos de preparación, personalizaciones o cambios).';
      faqListEl.appendChild(empty);
      return;
    }

    faqItems.forEach((item, index) => {
      const box = document.createElement('div');
      box.className = 'bot-faq-item';

      const head = document.createElement('div');
      head.className = 'bot-faq-item__head';

      const title = document.createElement('span');
      title.textContent = `Pregunta ${index + 1}`;

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn--ghost btn--sm';
      btnDel.textContent = 'Quitar';
      btnDel.addEventListener('click', () => {
        faqItems.splice(index, 1);
        setUnsavedState(true);
        renderFaqList();
      });

      head.append(title, btnDel);

      const qInput = document.createElement('input');
      qInput.type = 'text';
      qInput.className = 'input';
      qInput.maxLength = 120;
      qInput.placeholder = 'Pregunta (ej. ¿Hacen envíos a otras ciudades?)';
      qInput.value = item.question || '';
      qInput.addEventListener('input', () => {
        faqItems[index].question = qInput.value;
        setUnsavedState(true);
      });

      const aInput = document.createElement('textarea');
      aInput.className = 'textarea';
      aInput.rows = 2;
      aInput.maxLength = 260;
      aInput.placeholder = 'Respuesta breve y clara';
      aInput.value = item.answer || '';
      aInput.addEventListener('input', () => {
        faqItems[index].answer = aInput.value;
        setUnsavedState(true);
      });

      box.append(head, qInput, aInput);
      faqListEl.appendChild(box);
    });
  }

  function renderInitialChatState() {
    if (!chatBoxEl) return;
    chatBoxEl.innerHTML = '';
    const introMsg = document.createElement('div');
    introMsg.className = 'bot-msg bot-msg--assistant';
    const bubble = document.createElement('div');
    bubble.className = 'bot-msg__bubble';
    bubble.textContent =
      'Toca un botón rápido arriba o escribe una pregunta como si fueras un cliente para ver cómo responde tu asistente con tu catálogo real.';
    introMsg.appendChild(bubble);
    chatBoxEl.appendChild(introMsg);
  }

  function appendChatMessage({ role, text, source = null }) {
    if (!chatBoxEl) return;
    const wrap = document.createElement('div');
    wrap.className = `bot-msg bot-msg--${role === 'user' ? 'user' : 'assistant'}`;

    const bubble = document.createElement('div');
    bubble.className = 'bot-msg__bubble';
    bubble.textContent = text;
    wrap.appendChild(bubble);

    if (role !== 'user' && source && SOURCE_LABELS[source]) {
      const tag = document.createElement('span');
      tag.className = 'bot-msg__tag';
      tag.textContent = SOURCE_LABELS[source];
      wrap.appendChild(tag);
    }

    chatBoxEl.appendChild(wrap);
    chatBoxEl.scrollTop = chatBoxEl.scrollHeight;
  }

  function appendTypingIndicator() {
    if (!chatBoxEl) return null;
    const wrap = document.createElement('div');
    wrap.className = 'bot-msg bot-msg--assistant';
    const bubble = document.createElement('div');
    bubble.className = 'bot-msg__bubble bot-typing';

    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.textContent = 'Escribiendo respuesta...';

    bubble.append(spinner, txt);
    wrap.appendChild(bubble);
    chatBoxEl.appendChild(wrap);
    chatBoxEl.scrollTop = chatBoxEl.scrollHeight;
    return wrap;
  }

  function setSimulatorBusy(busy) {
    isSimBusy = Boolean(busy);
    if (btnSimSend) btnSimSend.disabled = isSimBusy;
    if (simInput) simInput.disabled = isSimBusy;
    if (btnSimReset) btnSimReset.disabled = isSimBusy;
    for (const btn of quickActionBtns) {
      btn.disabled = isSimBusy;
    }
  }

  async function saveSettings({ showCelebration = true } = {}) {
    if (!currentStore) return false;
    if (settingsErrorEl) {
      settingsErrorEl.textContent = '';
      settingsErrorEl.classList.add('hidden');
    }

    // Validar FAQs no incompletas
    const cleanedFaqs = [];
    for (const item of faqItems) {
      const q = String(item.question || '').trim();
      const a = String(item.answer || '').trim();
      if (!q && !a) continue;
      if (!q || !a) {
        if (settingsErrorEl) {
          settingsErrorEl.textContent =
            'Completa tanto la pregunta como la respuesta en cada pregunta frecuente (o quita la que esté incompleta).';
          settingsErrorEl.classList.remove('hidden');
        }
        return false;
      }
      cleanedFaqs.push({ question: q, answer: a });
    }

    if (btnSave) {
      btnSave.disabled = true;
      btnSave.textContent = 'Guardando configuración...';
    }

    try {
      const res = await fetch('/api/bot/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          storeId: currentStore.id,
          enabled: Boolean(enabledToggle?.checked),
          assistant_name: nameInput?.value.trim() || '',
          tone: selectedTone,
          welcome_message: welcomeInput?.value.trim() || '',
          business_hours: hoursInput?.value.trim() || '',
          out_of_hours_message: outOfHoursInput?.value.trim() || '',
          shipping_info: shippingInput?.value.trim() || '',
          faq_json: cleanedFaqs,
          human_pause_minutes: selectedPause,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (settingsErrorEl) {
          settingsErrorEl.textContent = data.error || 'No se pudo guardar la configuración.';
          settingsErrorEl.classList.remove('hidden');
        }
        return false;
      }

      faqItems = Array.isArray(data.settings?.faq_json) ? data.settings.faq_json : [];
      renderFaqList();
      updateEnabledVisual(Boolean(data.settings?.enabled));
      setUnsavedState(false);

      if (showCelebration) {
        showSuccessFeedback(
          '¡Asistente guardado!',
          'Ya puedes probarlo aquí abajo con tu catálogo en vivo.',
          2200
        );
      }
      if (typeof showToast === 'function') {
        showToast('Configuración del asistente guardada.', 'success');
      }
      return true;
    } catch {
      if (settingsErrorEl) {
        settingsErrorEl.textContent = 'Error de conexión al guardar la configuración.';
        settingsErrorEl.classList.remove('hidden');
      }
      return false;
    } finally {
      if (btnSave) {
        btnSave.disabled = false;
        btnSave.textContent = 'Guardar configuración';
      }
    }
  }

  async function sendSimulation({ message = '', quickAction = '' }) {
    if (!currentStore || isSimBusy) return;

    const cleanMsg = String(message || '').trim();
    if (!cleanMsg && !quickAction) return;

    const userText = cleanMsg || QUICK_ACTION_TEXT[quickAction] || 'Hola';
    appendChatMessage({ role: 'user', text: userText });

    if (simInput) simInput.value = '';
    setSimulatorBusy(true);
    const typingEl = appendTypingIndicator();

    try {
      const res = await fetch('/api/bot/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          storeId: currentStore.id,
          message: cleanMsg,
          quickAction: quickAction || undefined,
        }),
      });
      const data = await res.json();
      if (typingEl) typingEl.remove();

      if (!res.ok) {
        appendChatMessage({
          role: 'assistant',
          text: data.error || 'No pudimos probar el asistente en este momento. Intenta de nuevo.',
        });
        return;
      }

      if (data.quota) {
        renderQuota(data.quota);
      }
      appendChatMessage({
        role: 'assistant',
        text: data.reply || '',
        source: data.source || null,
      });
    } catch {
      if (typingEl) typingEl.remove();
      appendChatMessage({
        role: 'assistant',
        text: 'Hubo un problema de conexión al probar el asistente. Intenta de nuevo.',
      });
    } finally {
      setSimulatorBusy(false);
    }
  }

  // Eventos del toggle principal (guarda inmediatamente al cambiar)
  if (enabledToggle) {
    enabledToggle.addEventListener('change', async () => {
      const nextVal = enabledToggle.checked;
      updateEnabledVisual(nextVal);
      const saved = await saveSettings({ showCelebration: false });
      if (!saved) {
        updateEnabledVisual(!nextVal);
      }
    });
  }

  // Eventos de formulario (marcan cambios sin guardar)
  for (const inputEl of [nameInput, welcomeInput, hoursInput, outOfHoursInput, shippingInput]) {
    if (inputEl) {
      inputEl.addEventListener('input', () => setUnsavedState(true));
    }
  }

  for (const btn of toneButtons) {
    btn.addEventListener('click', () => {
      applyToneSelection(btn.dataset.botTone);
      setUnsavedState(true);
    });
  }

  for (const btn of pauseButtons) {
    btn.addEventListener('click', () => {
      applyPauseSelection(Number(btn.dataset.botPause));
      setUnsavedState(true);
    });
  }

  if (btnAddFaq) {
    btnAddFaq.addEventListener('click', () => {
      if (faqItems.length >= 5) return;
      faqItems.push({ question: '', answer: '' });
      setUnsavedState(true);
      renderFaqList();
    });
  }

  if (formSettings) {
    formSettings.addEventListener('submit', (e) => {
      e.preventDefault();
      saveSettings({ showCelebration: true });
    });
  }

  if (btnSaveInline) {
    btnSaveInline.addEventListener('click', () => {
      saveSettings({ showCelebration: false });
    });
  }

  // Eventos del simulador
  for (const btn of quickActionBtns) {
    btn.addEventListener('click', () => {
      const action = btn.dataset.quickAction;
      if (action) sendSimulation({ quickAction: action });
    });
  }

  if (simForm) {
    simForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = simInput?.value.trim() || '';
      if (!text) return;
      sendSimulation({ message: text });
    });
  }

  if (btnSimReset) {
    btnSimReset.addEventListener('click', async () => {
      if (!currentStore || isSimBusy) return;
      setSimulatorBusy(true);
      try {
        await fetch('/api/bot/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ storeId: currentStore.id, reset: true }),
        });
        renderInitialChatState();
        if (typeof showToast === 'function') {
          showToast('Conversación de prueba reiniciada.', 'success');
        }
      } catch {
        if (typeof showToast === 'function') {
          showToast('No se pudo reiniciar el chat.', 'error');
        }
      } finally {
        setSimulatorBusy(false);
      }
    });
  }

  async function loadStore(store) {
    currentStore = store;
    setUnsavedState(false);
    if (settingsErrorEl) settingsErrorEl.classList.add('hidden');
    renderInitialChatState();
    if (!store) return;

    try {
      const res = await fetch(
        `/api/bot/settings?storeId=${encodeURIComponent(store.id)}`,
        { credentials: 'same-origin' }
      );
      if (!res.ok) return;
      const data = await res.json();
      const s = data.settings || {};

      updateEnabledVisual(Boolean(s.enabled));
      if (nameInput) nameInput.value = s.assistant_name || '';
      applyToneSelection(s.tone || 'cercano');
      if (welcomeInput) welcomeInput.value = s.welcome_message || '';
      applyPauseSelection(s.human_pause_minutes || 30);
      if (hoursInput) hoursInput.value = s.business_hours || '';
      if (outOfHoursInput) outOfHoursInput.value = s.out_of_hours_message || '';
      if (shippingInput) shippingInput.value = s.shipping_info || '';
      faqItems = Array.isArray(s.faq_json)
        ? s.faq_json.map((f) => ({ question: f.question || '', answer: f.answer || '' })).slice(0, 5)
        : [];
      renderFaqList();
      renderQuota(data.quota, data.support_whatsapp_url || '');
      setUnsavedState(false);
    } catch {
      // Silencioso al cargar en segundo plano
    }
  }

  return {
    loadStore,
    reload() {
      if (currentStore) return loadStore(currentStore);
      return Promise.resolve();
    },
  };
}
