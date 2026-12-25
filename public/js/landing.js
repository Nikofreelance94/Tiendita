// Tiendita — Inicialización visual de la landing pública (Hero Lottie + 5 íconos inline + detección de sesión)

import { hydrateIcons } from './iconLoader.js';
import { mountBrandIntro } from './lottiePlayer.js';
import { initLandingSession } from './landingAuth.js';

const heroIntroContainer = document.getElementById('hero-brand-intro');

hydrateIcons(document);
initLandingSession();

if (heroIntroContainer) {
  mountBrandIntro(heroIntroContainer, '/assets/brand/logo-horizontal-green.svg');
}
