# Identidad Visual Oficial — Tiendita

Guía técnica de tokens, tipografías, activos gráficos y animaciones Lottie implementados en `public/css/tokens.css` y `public/assets/`.

## 1. Paleta de Colores Oficial

Todos los códigos HEX fueron extraídos directamente de los archivos vectoriales maestros en `public/assets/brand/`.

| Token CSS | Valor | Uso obligatorio | Contraste / Nota |
| --- | --- | --- | --- |
| `--td-green` | `#143A2F` | Verde profundo al 100%. Textos destacados, títulos de marca, íconos activos y botones primarios (CTA). | WCAG AA+ sobre `#F7F5F0` y `#FFFFFF`. |
| `--td-ivory` | `#F7F5F0` | Blanco marfil. Fondo principal editorial de la app y correos. | Base cálida oficial. |
| `--td-ink` | `#181D1B` | Negro tinta. Texto de lectura, etiquetas y cifras operativas. | WCAG AAA sobre `#F7F5F0` y `#FFFFFF`. |
| `--td-green-75` | `color-mix(in srgb, var(--td-green) 75%, var(--td-ivory))` (respaldo sólido `#4D695F`) | Superficies secundarias, divisores, bordes acentuados y estados hover. | No usar para texto fino pequeño; reservar `--td-green` (100%) y `--td-ink`. |
| `--td-surface` | `#FFFFFF` | Elevación sutil de tarjetas sobre fondo marfil. | Siempre acompañado de borde `rgba(24, 29, 27, 0.12)`. |
| `--td-border` | `rgba(24, 29, 27, 0.12)` | Bordes finos de tarjetas, inputs y separadores. | Derivado de `--td-ink` (`rgb(24, 29, 27)`). |
| `--td-green-12` | `rgba(20, 58, 47, 0.12)` | Píldora suave de estado activo en la barra inferior de `/admin`. | Combinado con ícono y texto en `--td-green`. |

## 2. Tipografías (Google Fonts `display=swap`)

- **Serif de marca (títulos editoriales):** `Bitter` peso `900` (`Bitter Black`) → `--td-font-serif: 'Bitter', Georgia, serif;`
- **Sans-serif operativa (UI, botones, formularios, tablas):** `Inter` peso `400` (`Inter Regular`, más pesos `500`, `600`, `700` para jerarquía) → `--td-font-sans: 'Inter', system-ui, sans-serif;`
- **Cifras tabulares:** precios en COP, KPIs, stock y tablas usan `font-variant-numeric: tabular-nums`.

## 3. Regla de Aislamiento Visual Obligatoria

- **Superficies gobernadas por `public/css/tokens.css`:**
  - `public/index.html` (landing pública)
  - `public/login.html` (acceso con Enlace Mágico y contraseña)
  - `public/admin.html` (panel del emprendedor; excepto `.live-preview-shell`, que muestra el `brand_theme` del negocio)
  - `public/superadmin.html` (panel global)
  - `api/_handlers/auth/magic-link.js` (correo de Resend)
- **Catálogo público (`public/store.html` — `/{slug}`):**
  - **NO** carga `tokens.css` ni sobreescribe el diseño del emprendedor.
  - Respeta el **100% del `brand_theme`** de cada tienda (colores, arquetipo, tipografías y logo).
  - La identidad de Tiendita solo aparece de forma discreta en el favicon/manifest, el loader inicial antes de cargar la tienda, la confirmación no bloqueante al enviar pedido y el footer obligatorio (`Creado con Tiendita · Desarrollado por Nikofreelance`).

## 4. Estructura de Activos (`public/assets/`)

- **`public/assets/brand/`**
  - `logo-horizontal-green.svg` / `logo-horizontal-ivory.svg`
  - `logo-stacked-green.svg` / `logo-stacked-ivory.svg`
  - `isotipo-ti-green.svg` / `isotipo-ti-ivory.svg` / `isotipo-ti-black.svg`
  - `logo-email-green.png` (correo de Resend)
  - `favicon.svg`, `favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`
- **`public/assets/icons/`** (inyectados inline con `currentColor` vía `public/js/iconLoader.js`)
  - `icon-orders.svg` (Pedidos)
  - `icon-catalog.svg` (Catálogo)
  - `icon-brand.svg` (Marca)
  - `icon-graphics.svg` (Gráficos)
  - `icon-share-link.svg` (Copiar / compartir enlace)
- **`public/assets/lottie/`** (orquestados vía `public/js/lottiePlayer.js` con `lottie_light.min.js`)
  - `tiendita-logo-intro.json` — `mountBrandIntro(container, fallbackImgSrc)` (`loop: false`, `autoplay: true`, permanece en el último frame)
  - `tiendita-loader.json` — `showGlobalLoader(text)` / `hideGlobalLoader()` (`loop: true`, `64x64px`, fondo marfil translúcido)
  - `tiendita-success.json` (+ `images/img_0.png` para track matte) — `showSuccessFeedback(title, subtitle, durationMs)` (`loop: false`, `110x110px`)
- **`public/assets/social/`**
  - `og-image.png` (`1201×631`, usado en `og:image` y `twitter:image` en `index.html` y `login.html`)
