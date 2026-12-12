import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let lastMtimeMs = 0;

function findLocalEnvPath() {
  const fromModule = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '.env.local'
  );
  if (fs.existsSync(fromModule)) return fromModule;

  const fromCwd = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(fromCwd)) return fromCwd;

  return null;
}

/**
 * Carga (y recarga si cambió en disco) las variables de `.env.local` en desarrollo local.
 * En producción (Vercel) no hace nada y respeta siempre process.env del entorno.
 */
export function loadLocalEnv() {
  if (process.env.VERCEL_ENV === 'production' || process.env.VERCEL_ENV === 'preview') {
    return;
  }

  try {
    const envPath = findLocalEnvPath();
    if (!envPath) return;

    const stat = fs.statSync(envPath);
    if (stat.mtimeMs === lastMtimeMs) return;
    lastMtimeMs = stat.mtimeMs;

    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;

      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();

      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }

      if (key) {
        process.env[key] = val;
      }
    }
  } catch {
    // Silencioso en entornos sin acceso al archivo local
  }
}

loadLocalEnv();
