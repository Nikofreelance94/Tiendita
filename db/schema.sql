-- Referencia del esquema PostgreSQL en Neon — Tiendita Fase 1

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'super_admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS magic_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL,
  banner_text TEXT DEFAULT '',
  payment_methods JSONB NOT NULL DEFAULT '["Nequi", "Daviplata", "Efectivo"]'::jsonb,
  brand_theme JSONB NOT NULL DEFAULT '{"accent": "#D96B43", "primary": "#4A2C5A", "logo_url": "", "archetype": "artesanal", "secondary": "#F8F3EC"}'::jsonb,
  canva_bg_url TEXT DEFAULT '',
  webhook_url TEXT DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  max_products INTEGER NOT NULL DEFAULT 30,
  daily_ai_limit INTEGER NOT NULL DEFAULT 10,
  order_seq INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
