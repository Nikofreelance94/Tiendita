// Tiendita — Detección silenciosa de sesión activa en la portada (/)
// Nunca fuerza redirección automática; solo adapta los CTA a "Ir a mi tienda →" si hay sesión.

export async function initLandingSession() {
  const navLogin = document.getElementById('landing-nav-login');
  const navCta = document.getElementById('landing-nav-cta');
  const heroCta = document.getElementById('landing-hero-cta');
  const bandCta = document.getElementById('landing-band-cta');

  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) return;

    const data = await res.json();
    if (!data?.authenticated || !data?.user) return;

    if (navLogin) {
      navLogin.classList.add('hidden');
    }

    for (const cta of [navCta, heroCta, bandCta]) {
      if (!cta) continue;
      cta.href = '/admin';
      cta.textContent = 'Ir a mi tienda →';
    }
  } catch {
    // Silencioso: conservar flujo normal hacia /login sin errores en consola
  }
}
