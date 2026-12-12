import { loadLocalEnv } from './env.js';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function getGeminiConfig() {
  loadLocalEnv();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const model = String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const configured = Boolean(apiKey && apiKey !== 'AIza...' && apiKey.length > 12);
  return { apiKey, model, configured };
}

/**
 * Llama a la API REST de Gemini con fetch nativo solicitando salida JSON estructurada.
 */
export async function callGeminiJson({ systemPrompt, userPrompt, responseSchema, temperature = 0.7 }) {
  const { apiKey, model, configured } = getGeminiConfig();

  if (!configured) {
    const err = new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Agrégala en tus variables de entorno (.env.local / Vercel).'
    );
    err.httpStatus = 500;
    throw err;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      temperature,
      responseMimeType: 'application/json',
      ...(responseSchema ? { responseSchema } : {}),
    },
  };

  if (systemPrompt) {
    payload.systemInstruction = {
      parts: [{ text: systemPrompt }],
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 22000);

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
  } catch (netErr) {
    clearTimeout(timeout);
    const err = new Error(
      netErr?.name === 'AbortError'
        ? 'Gemini tardó demasiado en responder. Intenta nuevamente.'
        : 'No pudimos conectar con Gemini API en este momento.'
    );
    err.httpStatus = 502;
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const providerMsg = data?.error?.message || `HTTP ${res.status}`;
    console.error('[gemini] API error:', providerMsg);
    const err = new Error(
      res.status === 429
        ? 'El servicio de IA está momentáneamente saturado. Intenta de nuevo en unos segundos.'
        : 'Gemini API rechazó la solicitud. Verifica tu GEMINI_API_KEY o intenta de nuevo.'
    );
    err.httpStatus = res.status === 429 ? 429 : 502;
    throw err;
  }

  const rawText = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!rawText) {
    const err = new Error('Gemini devolvió una respuesta vacía.');
    err.httpStatus = 502;
    throw err;
  }

  const cleanJson = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleanJson);
  } catch {
    console.error('[gemini] Invalid JSON output:', cleanJson.slice(0, 300));
    const err = new Error('No se pudo interpretar la respuesta estructurada de Gemini.');
    err.httpStatus = 502;
    throw err;
  }
}
