import { loadLocalEnv } from './env.js';

const DEFAULT_FROM_EMAIL = 'Tiendita <hola@nikofreelance.app>';
const WELCOME_SUBJECT = '¡Bienvenido a Tiendita! Tu espacio ya está listo';
const WELCOME_ADMIN_URL = 'https://tiendita.nikofreelance.app/admin';
const WELCOME_TIMEOUT_MS = 3500;

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractFirstName(fullName) {
  const clean = String(fullName || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.split(' ')[0].slice(0, 40);
}

/**
 * Construye el HTML del correo de bienvenida alineado con BRAND_TIENDITA.md y tokens.css.
 */
export function buildWelcomeEmailHtml({ fullName = '' } = {}) {
  const firstName = extractFirstName(fullName);
  const greeting = firstName
    ? `¡Hola, ${escapeHtml(firstName)}!`
    : '¡Qué alegría tenerte por aquí!';

  return `
    <div style="margin:0;padding:32px 16px;background-color:#F7F5F0;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#181D1B;">
      <div style="max-width:520px;margin:0 auto;padding:36px 28px;background-color:#FFFFFF;border:1px solid rgba(24,29,27,0.12);border-radius:20px;">
        <img src="https://tiendita.nikofreelance.app/assets/brand/logo-email-green.png" alt="Tiendita" width="160" style="display:block;margin:0 auto 20px;">
        <h1 style="font-family:'Bitter',Georgia,serif;font-size:22px;font-weight:900;line-height:1.25;margin:0 0 12px;color:#143A2F;text-align:center;">
          ${greeting}
        </h1>
        <p style="font-size:15px;line-height:1.6;margin:0 0 16px;color:#181D1B;text-align:center;">
          Tu espacio en <strong>Tiendita</strong> ya está listo. Ahora puedes armar tu catálogo en minutos, compartir tu enlace propio en redes y recibir pedidos ordenados directo en tu WhatsApp, sin comisiones.
        </p>
        <p style="font-size:14px;line-height:1.6;margin:0 0 24px;color:#4D695F;text-align:center;">
          Sube tu logo, elige el estilo de tu marca y agrega tus primeros productos desde el celular cuando quieras.
        </p>
        <div style="text-align:center;margin:0 0 24px;">
          <a href="${WELCOME_ADMIN_URL}" style="display:inline-block;background-color:#143A2F;color:#F7F5F0;text-decoration:none;font-weight:600;padding:14px 28px;border-radius:12px;font-size:15px;">
            Ir a mi Tiendita
          </a>
        </div>
        <hr style="border:none;border-top:1px solid rgba(24,29,27,0.12);margin:24px 0 16px;" />
        <p style="font-size:13px;font-weight:600;color:#143A2F;margin:0 0 6px;text-align:center;">
          Tiendita te acompaña
        </p>
        <p style="font-size:11px;color:#66706C;margin:0;text-align:center;">
          Creado con <a href="https://tiendita.nikofreelance.app/" style="color:#143A2F;text-decoration:underline;">Tiendita</a> · Desarrollado por <a href="https://www.nikofreelance.app/" style="color:#143A2F;text-decoration:underline;">Nikofreelance</a>
        </p>
      </div>
    </div>
  `.trim();
}

/**
 * Envía el correo de bienvenida mediante la API de Resend usando fetch nativo
 * y un timeout acotado para no bloquear el flujo serverless.
 */
export async function sendWelcomeEmail({ to, fullName = '' }) {
  loadLocalEnv();
  const recipient = String(to || '').trim().toLowerCase();
  if (!recipient) {
    return { sent: false, skipped: true };
  }

  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey || apiKey === 're_...') {
    console.error('[emailTemplates] RESEND_API_KEY no configurada; se omite correo de bienvenida.');
    return { sent: false, skipped: true };
  }

  const from =
    String(process.env.RESEND_FROM_EMAIL || '').trim() || DEFAULT_FROM_EMAIL;
  const html = buildWelcomeEmailHtml({ fullName });

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [recipient],
      subject: WELCOME_SUBJECT,
      html,
    }),
    signal: AbortSignal.timeout(WELCOME_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(
      `Resend respondió HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 200)}` : ''}`
    );
  }

  return { sent: true };
}
