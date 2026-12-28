import { loadLocalEnv } from '../../_lib/env.js';
import { getDb } from '../../_lib/db.js';
import { getSession, readJsonBody, sendJson, verifyCsrfOrigin } from '../../_lib/auth.js';
import { isUuid } from '../../_lib/storeAccess.js';
import { encryptSecret } from '../../_lib/cryptoVault.js';
import {
  DEFAULT_GEMINI_BOT_MODEL,
  DEFAULT_OPENAI_BOT_MODEL,
  ensureStoreBotRows,
  testProviderApiKey,
} from '../../_lib/aiProvider.js';

const VALID_MODES = new Set(['trial_10', 'byok_gemini', 'byok_openai', 'managed_plan']);
const VALID_PROVIDERS = new Set(['gemini', 'openai']);

async function requireSuperAdmin(req, res) {
  loadLocalEnv();
  if (req.method !== 'GET' && !verifyCsrfOrigin(req, res)) {
    return null;
  }

  const session = await getSession(req);
  if (!session) {
    sendJson(res, 401, { error: 'Debes iniciar sesión.' });
    return null;
  }

  const sql = getDb();
  const rows = await sql`
    SELECT id, email, role
    FROM users
    WHERE id = ${session.userId} AND role = 'super_admin'
    LIMIT 1
  `;

  if (!rows.length) {
    sendJson(res, 403, { error: 'Acceso restringido solo a Super-Admin.' });
    return null;
  }

  return { admin: rows[0], sql };
}

export default async function handler(req, res) {
  try {
    const ctx = await requireSuperAdmin(req, res);
    if (!ctx) return;

    // GET /api/superadmin/bot-config — Lista todas las tiendas con su estado de asistente e IA (sin secretos)
    if (req.method === 'GET') {
      const rows = await ctx.sql`
        SELECT
          s.id AS store_id,
          s.name,
          s.slug,
          u.email AS owner_email,
          COALESCE(bs.enabled, FALSE) AS enabled,
          COALESCE(ac.ai_mode, 'trial_10') AS ai_mode,
          COALESCE(ac.trial_used, 0)::int AS trial_used,
          COALESCE(ac.trial_limit, 10)::int AS trial_limit,
          COALESCE(ac.ai_provider, 'gemini') AS ai_provider,
          COALESCE(ac.ai_model, ${DEFAULT_GEMINI_BOT_MODEL}) AS ai_model,
          ac.key_last4,
          COALESCE(ac.key_status, 'none') AS key_status
        FROM stores s
        INNER JOIN users u ON u.id = s.owner_id
        LEFT JOIN store_bot_settings bs ON bs.store_id = s.id
        LEFT JOIN store_ai_config ac ON ac.store_id = s.id
        ORDER BY s.created_at DESC
      `;

      return sendJson(res, 200, { stores: rows });
    }

    // POST /api/superadmin/bot-config — Probar llave API contra Gemini u OpenAI sin guardar
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.action !== 'test_key') {
        return sendJson(res, 400, { error: 'Acción no soportada.' });
      }

      const provider = String(body.provider || 'gemini').trim().toLowerCase();
      if (!VALID_PROVIDERS.has(provider)) {
        return sendJson(res, 400, { error: 'Proveedor inválido. Usa "gemini" o "openai".' });
      }

      const model = String(body.model || '').trim().slice(0, 80);
      const apiKey = String(body.apiKey || '').trim();

      const result = await testProviderApiKey({ provider, model, apiKey });
      return sendJson(res, 200, result);
    }

    // PUT /api/superadmin/bot-config — Guardar configuración cifrada o revocar llave
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const storeId = String(body.storeId || body.store_id || '').trim();
      if (!isUuid(storeId)) {
        return sendJson(res, 400, { error: 'Identificador de tienda inválido.' });
      }

      const storeRows = await ctx.sql`
        SELECT id, name, slug FROM stores WHERE id = ${storeId} LIMIT 1
      `;
      if (!storeRows.length) {
        return sendJson(res, 404, { error: 'Tienda no encontrada.' });
      }

      await ensureStoreBotRows(storeId, storeRows[0].name);

      // Revocar llave personal y volver a modo trial_10
      if (body.revoke_key === true) {
        const revoked = await ctx.sql`
          UPDATE store_ai_config
          SET
            encrypted_api_key = NULL,
            key_iv = NULL,
            key_auth_tag = NULL,
            key_last4 = NULL,
            key_status = 'none',
            ai_mode = 'trial_10',
            updated_at = NOW()
          WHERE store_id = ${storeId}
          RETURNING
            store_id,
            ai_mode,
            trial_used,
            trial_limit,
            ai_provider,
            ai_model,
            key_last4,
            key_status
        `;

        return sendJson(res, 200, {
          ok: true,
          message: 'Llave revocada y tienda devuelta a modo prueba.',
          config: revoked[0],
        });
      }

      const currentRows = await ctx.sql`
        SELECT
          ai_mode,
          trial_used,
          trial_limit,
          ai_provider,
          ai_model,
          encrypted_api_key,
          key_iv,
          key_auth_tag,
          key_last4,
          key_status
        FROM store_ai_config
        WHERE store_id = ${storeId}
        LIMIT 1
      `;
      const current = currentRows[0] || {};

      let nextMode = current.ai_mode || 'trial_10';
      if (body.ai_mode !== undefined) {
        const m = String(body.ai_mode || '').trim().toLowerCase();
        if (!VALID_MODES.has(m)) {
          return sendJson(res, 400, { error: 'Modo de IA inválido.' });
        }
        nextMode = m;
      }

      let nextProvider = current.ai_provider || 'gemini';
      if (body.ai_provider !== undefined) {
        const p = String(body.ai_provider || '').trim().toLowerCase();
        if (!VALID_PROVIDERS.has(p)) {
          return sendJson(res, 400, { error: 'Proveedor de IA inválido.' });
        }
        nextProvider = p;
      }
      if (nextMode === 'byok_openai') nextProvider = 'openai';
      if (nextMode === 'byok_gemini') nextProvider = 'gemini';

      const defaultModelForProvider =
        nextProvider === 'openai' ? DEFAULT_OPENAI_BOT_MODEL : DEFAULT_GEMINI_BOT_MODEL;
      let nextModel = current.ai_model || defaultModelForProvider;
      if (body.ai_model !== undefined) {
        const cleanModel = String(body.ai_model || '').trim().slice(0, 80);
        nextModel = cleanModel || defaultModelForProvider;
      }

      let nextTrialLimit = Number(current.trial_limit ?? 10);
      if (body.trial_limit !== undefined && body.trial_limit !== '') {
        const parsed = Number(body.trial_limit);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000) {
          return sendJson(res, 400, {
            error: 'trial_limit debe ser un número entero entre 0 y 10000.',
          });
        }
        nextTrialLimit = parsed;
      }

      let nextTrialUsed = Number(current.trial_used ?? 0);
      if (body.trial_used !== undefined && body.trial_used !== '') {
        const parsed = Number(body.trial_used);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10000) {
          return sendJson(res, 400, {
            error: 'trial_used debe ser un número entero mayor o igual a 0.',
          });
        }
        nextTrialUsed = parsed;
      }

      let nextEncrypted = current.encrypted_api_key || null;
      let nextIv = current.key_iv || null;
      let nextAuthTag = current.key_auth_tag || null;
      let nextLast4 = current.key_last4 || null;
      let nextKeyStatus = current.key_status || 'none';

      const rawNewKey = String(body.apiKey || '').trim();
      if (rawNewKey) {
        if (rawNewKey.length < 10 || rawNewKey.length > 300) {
          return sendJson(res, 400, { error: 'La llave API ingresada no tiene un formato válido.' });
        }
        const sealed = encryptSecret(rawNewKey);
        nextEncrypted = sealed.encrypted;
        nextIv = sealed.iv;
        nextAuthTag = sealed.authTag;
        nextLast4 = rawNewKey.slice(-4);
        nextKeyStatus = 'active';
      }

      if ((nextMode === 'byok_gemini' || nextMode === 'byok_openai') && !nextEncrypted) {
        return sendJson(res, 400, {
          error: 'Para activar un modo BYOK debes ingresar una llave API personal (o ya tener una guardada).',
        });
      }

      const updated = await ctx.sql`
        UPDATE store_ai_config
        SET
          ai_mode = ${nextMode},
          trial_limit = ${nextTrialLimit},
          trial_used = ${nextTrialUsed},
          ai_provider = ${nextProvider},
          ai_model = ${nextModel},
          encrypted_api_key = ${nextEncrypted},
          key_iv = ${nextIv},
          key_auth_tag = ${nextAuthTag},
          key_last4 = ${nextLast4},
          key_status = ${nextKeyStatus},
          updated_at = NOW()
        WHERE store_id = ${storeId}
        RETURNING
          store_id,
          ai_mode,
          trial_used,
          trial_limit,
          ai_provider,
          ai_model,
          key_last4,
          key_status
      `;

      return sendJson(res, 200, {
        ok: true,
        message: 'Configuración de IA guardada correctamente.',
        config: updated[0],
      });
    }

    res.setHeader('Allow', 'GET, POST, PUT');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[superadmin/bot-config] Error:', err?.message);
    return sendJson(res, 500, {
      error: 'Error al gestionar la configuración de IA del asistente.',
    });
  }
}
