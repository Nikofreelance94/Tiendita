import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { requireOwnedStore } from '../../_lib/storeAccess.js';
import { checkWindowRateLimit } from '../../_lib/rateLimit.js';
import { QUICK_REPLIES, generateAssistantReply } from '../../_lib/aiProvider.js';

const SIMULATE_MAX_PER_MINUTE = 20;
const SIMULATE_WINDOW_SECONDS = 60;
const MAX_STORED_MESSAGES = 12; // Últimos 6 turnos (user + assistant)

const QUICK_ACTION_LABELS = {
  ver_catalogo: 'Ver catálogo',
  medios_pago: 'Medios de pago',
  horarios: 'Horarios',
  hablar_humano: 'Hablar con alguien',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const body = await readJsonBody(req);
    const storeId = body.storeId || body.store_id;
    const ctx = await requireOwnedStore(req, res, storeId);
    if (!ctx) return;

    // Rate limit ligero por sesión + tienda (máx. 20 mensajes/min)
    const rate = await checkWindowRateLimit({
      key: `bot:sim:${ctx.session.userId}:${ctx.store.id}`,
      maxAttempts: SIMULATE_MAX_PER_MINUTE,
      windowSeconds: SIMULATE_WINDOW_SECONDS,
    });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      return sendJson(res, 429, {
        error: 'Estás probando muy rápido. Espera unos segundos para enviar otro mensaje.',
      });
    }

    const sessionKey = String(ctx.session.userId);

    // Limpieza automática de conversaciones vencidas (expires_at < NOW())
    try {
      await ctx.sql`DELETE FROM bot_conversations WHERE expires_at < NOW()`;
    } catch {
      // No bloquear simulador por limpieza
    }

    // Reinicio manual del chat del simulador
    if (body.reset === true) {
      await ctx.sql`
        DELETE FROM bot_conversations
        WHERE store_id = ${ctx.store.id}
          AND channel = 'simulator'
          AND session_key = ${sessionKey}
      `;
      return sendJson(res, 200, {
        ok: true,
        reset: true,
        quick_replies: QUICK_REPLIES,
      });
    }

    const quickAction = String(body.quickAction || '').trim().toLowerCase();
    const rawMessage = String(body.message || '').trim();

    if (!quickAction && !rawMessage) {
      return sendJson(res, 400, { error: 'Escribe un mensaje o elige una opción rápida.' });
    }

    if (rawMessage.length > 500) {
      return sendJson(res, 400, {
        error: 'El mensaje es demasiado largo (máximo 500 caracteres).',
      });
    }

    if (quickAction && !QUICK_ACTION_LABELS[quickAction]) {
      return sendJson(res, 400, { error: 'Acción rápida no reconocida.' });
    }

    // Leer historial reciente del simulador (máx. 6 turnos, vigente 24 h)
    const convRows = await ctx.sql`
      SELECT id, messages_json
      FROM bot_conversations
      WHERE store_id = ${ctx.store.id}
        AND channel = 'simulator'
        AND session_key = ${sessionKey}
        AND expires_at > NOW()
      ORDER BY updated_at DESC
      LIMIT 1
    `;

    const existingConv = convRows[0] || null;
    const prevMessages = Array.isArray(existingConv?.messages_json)
      ? existingConv.messages_json.slice(-MAX_STORED_MESSAGES)
      : [];

    const result = await generateAssistantReply({
      storeId: ctx.store.id,
      message: rawMessage,
      quickAction,
      history: prevMessages,
    });

    const userDisplayText = rawMessage || QUICK_ACTION_LABELS[quickAction] || 'Hola';
    const nextMessages = [
      ...prevMessages,
      { role: 'user', content: userDisplayText },
      { role: 'assistant', content: result.reply },
    ].slice(-MAX_STORED_MESSAGES);

    if (existingConv?.id) {
      await ctx.sql`
        UPDATE bot_conversations
        SET
          messages_json = ${JSON.stringify(nextMessages)}::jsonb,
          expires_at = NOW() + INTERVAL '24 hours',
          updated_at = NOW()
        WHERE id = ${existingConv.id}
      `;
    } else {
      await ctx.sql`
        INSERT INTO bot_conversations (
          store_id,
          channel,
          session_key,
          messages_json,
          expires_at,
          updated_at
        )
        VALUES (
          ${ctx.store.id},
          'simulator',
          ${sessionKey},
          ${JSON.stringify(nextMessages)}::jsonb,
          NOW() + INTERVAL '24 hours',
          NOW()
        )
      `;
    }

    return sendJson(res, 200, {
      reply: result.reply,
      source: result.source,
      consumed_credit: result.consumed_credit,
      quick_replies: result.quick_replies,
      quota: result.quota,
      fallback_reason: result.fallback_reason,
    });
  } catch (err) {
    console.error('[bot/simulate] Error:', err);
    return sendJson(res, 500, {
      error: 'No se pudo generar la respuesta del asistente en este momento.',
    });
  }
}
