# Reglas de Arquitectura — Tiendita
- Frontend 100% Vanilla: HTML5, CSS3 y JavaScript ES Modules (CERO React, Vue, Next.js ni Tailwind build). Mobile-first.
- Backend exclusivamente en funciones Serverless de Vercel (`/api/*.js`) usando Node.js ESM (`"type": "module"`).
- Base de datos: Neon PostgreSQL vía `@neondatabase/serverless`. El frontend NUNCA se conecta directo a Neon.
- Imágenes: compresión WebP en cliente (~100-150KB) y almacenamiento en Vercel Blob (`@vercel/blob`), borrando el archivo anterior al reemplazar.
- Dominio oficial público: `https://tiendita.nikofreelance.app/` (versión corta visible `tiendita.nikofreelance.app`).
- Firma obligatoria en footer público y piezas Canvas 1080x1920: "Creado con Tiendita · Desarrollado por Nikofreelance".
- Moneda: Pesos colombianos (COP), formato sin decimales (ej. $20.000).
- Privacidad: jamás guardar teléfono ni dirección de compradores en BD (eso se acuerda en WhatsApp).
- Código de pedido: formato #TD-001 consecutivo por tienda.
