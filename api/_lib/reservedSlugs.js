export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'login',
  'superadmin',
  'app',
  'public',
  'static',
  'tiendita',
  'css',
  'js',
  'assets',
  'favicon',
  'manifest',
]);

/**
 * Normaliza un texto a formato de slug URL válido (minúsculas, sin tildes, solo [a-z0-9-]).
 */
export function normalizeSlug(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Valida formato y verifica que el slug no pertenezca a la lista de reservados.
 */
export function validateSlug(raw) {
  const slug = normalizeSlug(raw);

  if (!slug || slug.length < 3) {
    return {
      valid: false,
      slug,
      error: 'El enlace (slug) debe tener al menos 3 caracteres.',
    };
  }

  if (slug.length > 48) {
    return {
      valid: false,
      slug,
      error: 'El enlace (slug) no puede superar los 48 caracteres.',
    };
  }

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return {
      valid: false,
      slug,
      error: 'El enlace solo puede contener letras minúsculas, números y guiones.',
    };
  }

  if (RESERVED_SLUGS.has(slug)) {
    return {
      valid: false,
      slug,
      error: `El nombre "${slug}" está reservado por el sistema. Elige otro.`,
    };
  }

  return { valid: true, slug, error: null };
}
