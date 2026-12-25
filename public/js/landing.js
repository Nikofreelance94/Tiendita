// Tiendita — Inicialización visual de la landing pública (Hero Lottie + 5 íconos inline)

import { hydrateIcons } from './iconLoader.js';
import { mountBrandIntro } from './lottiePlayer.js';

const heroIntroContainer = document.getElementById('hero-brand-intro');

hydrateIcons(document);

if (heroIntroContainer) {
  mountBrandIntro(heroIntroContainer, '/assets/brand/logo-horizontal-green.svg');
}
