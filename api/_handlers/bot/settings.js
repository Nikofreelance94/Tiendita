import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { getQueryParam, requireOwnedStore } from '../../_lib/storeAccess.js';
import {
  buildSafeQuotaView,
  buildSupportWhatsAppUrl,
  ensureStoreBotRows,
} from '../../_lib/aiProvider.js';

const VALID_TONES = new Set(['cercano', 'directo', 'formal']);
const VALID_PAUSE_MINUTES = new Set([15, 30, 60]);

function sanitizeText(raw, maxLen) {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeFaqList(raw) {
  if (!Array.isArray(raw)) return [];
  const cleaned = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const question = sanitizeText(item.question, 120);
    const answer = sanitizeText(item.answer, 260);
    if (!question && !answer) continue;
    if (!question || !answer) {
      return {
        valid: false,
        error: 'Cada pregunta frecuente debe tener tanto la pregunta como su respuesta.',
      };
    }
    cleaned.push({ question, answer });
    if (cleaned.length >= 5) break;
  }
  return { valid: true, items: cleaned };
}

export default async function handler(req, res) {
  try {
    // GET /api/bot/settings?storeId=...
    if (req.method === 'GET') {
      const storeId = getQueryParam(req, 'storeId') || getQueryParam(req, 'store_id');
      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      await ensureStoreBotRows(ctx.store.id, ctx.store.name);

      const [settingsRows, aiRows] = await Promise.all([
        ctx.sql`
          SELECT
            store_id,
            enabled,
            assistant_name,
            tone,
            welcome_message,
            business_hours,
            out_of_hours_message,
            shipping_info,
            faq_json,
            human_pause_minutes,
            updated_at
          FROM store_bot_settings
          WHERE store_id = ${ctx.store.id}
          LIMIT 1
        `,
        ctx.sql`
          SELECT
            ai_mode,
            trial_used,
            trial_limit,
            encrypted_api_key,
            key_status
          FROM store_ai_config
          WHERE store_id = ${ctx.store.id}
          LIMIT 1
        `,
      ]);

      const settings = settingsRows[0] || {
        store_id: ctx.store.id,
        enabled: false,
        assistant_name: `Asistente de ${ctx.store.name}`.slice(0, 60),
        tone: 'cercano',
        welcome_message: '',
        business_hours: '',
        out_of_hours_message: '',
        shipping_info: '',
        faq_json: [],
        human_pause_minutes: 30,
      };

      return sendJson(res, 200, {
        settings: {
          ...settings,
          faq_json: Array.isArray(settings.faq_json) ? settings.faq_json.slice(0, 5) : [],
        },
        quota: buildSafeQuotaView(aiRows[0]),
        support_whatsapp_url: buildSupportWhatsAppUrl(ctx.store),
      });
    }

    // PUT /api/bot/settings — Guardar configuración del asistente de la tienda
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const storeId = body.storeId || body.store_id;
      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      await ensureStoreBotRows(ctx.store.id, ctx.store.name);

      const currentRows = await ctx.sql`
        SELECT
          enabled,
          assistant_name,
          tone,
          welcome_message,
          business_hours,
          out_of_hours_message,
          shipping_info,
          faq_json,
          human_pause_minutes
        FROM store_bot_settings
        WHERE store_id = ${ctx.store.id}
        LIMIT 1
      `;
      const current = currentRows[0] || {};

      const enabled =
        typeof body.enabled === 'boolean' ? body.enabled : Boolean(current.enabled);

      const assistantName =
        body.assistant_name !== undefined
          ? sanitizeText(body.assistant_name, 60) || `Asistente de ${ctx.store.name}`.slice(0, 60)
          : current.assistant_name || `Asistente de ${ctx.store.name}`.slice(0, 60);

      let tone = current.tone || 'cercano';
      if (body.tone !== undefined) {
        const candidateTone = String(body.tone || '').trim().toLowerCase();
        if (!VALID_TONES.has(candidateTone)) {
          return sendJson(res, 400, {
            error: 'Selecciona un tono válido: cercano, directo o formal.',
          });
        }
        tone = candidateTone;
      }

      const welcomeMessage =
        body.welcome_message !== undefined
          ? sanitizeText(body.welcome_message, 300)
          : current.welcome_message || '';

      const businessHours =
        body.business_hours !== undefined
          ? sanitizeText(body.business_hours, 250)
          : current.business_hours || '';

      const outOfHoursMessage =
        body.out_of_hours_message !== undefined
          ? sanitizeText(body.out_of_hours_message, 250)
          : current.out_of_hours_message || '';

      const shippingInfo =
        body.shipping_info !== undefined
          ? sanitizeText(body.shipping_info, 400)
          : current.shipping_info || '';

      let faqItems = Array.isArray(current.faq_json) ? current.faq_json.slice(0, 5) : [];
      if (body.faq_json !== undefined) {
        const faqCheck = sanitizeFaqList(body.faq_json);
        if (!faqCheck.valid) {
          return sendJson(res, 400, { error: faqCheck.error });
        }
        faqItems = faqCheck.items;
      }

      let humanPauseMinutes = VALID_PAUSE_MINUTES.has(Number(current.human_pause_minutes))
        ? Number(current.human_pause_minutes)
        : 30;
      if (body.human_pause_minutes !== undefined) {
        const parsedPause = Number(body.human_pause_minutes);
        if (!VALID_PAUSE_MINUTES.has(parsedPause)) {
          return sendJson(res, 400, {
            error: 'La pausa automática debe ser de 15, 30 o 60 minutos.',
          });
        }
        humanPauseMinutes = parsedPause;
      }

      const updated = await ctx.sql`
        UPDATE store_bot_settings
        SET
          enabled = ${enabled},
          assistant_name = ${assistantName},
          tone = ${tone},
          welcome_message = ${welcomeMessage},
          business_hours = ${businessHours},
          out_of_hours_message = ${outOfHoursMessage},
          shipping_info = ${shippingInfo},
          faq_json = ${JSON.stringify(faqItems)}::jsonb,
          human_pause_minutes = ${humanPauseMinutes},
          updated_at = NOW()
        WHERE store_id = ${ctx.store.id}
        RETURNING
          store_id,
          enabled,
          assistant_name,
          tone,
          welcome_message,
          business_hours,
          out_of_hours_message,
          shipping_info,
          faq_json,
          human_pause_minutes,
          updated_at
      `;

      return sendJson(res, 200, {
        ok: true,
        settings: updated[0],
      });
    }

    res.setHeader('Allow', 'GET, PUT');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[bot/settings] Error:', err);
    return sendJson(res, 500, {
      error: 'No se pudo cargar o guardar la configuración del asistente.',
    });
  }
}
