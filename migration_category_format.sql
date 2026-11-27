-- Migración: agregar soporte de formato directo a llaves en categories
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS format VARCHAR(20) DEFAULT 'groups' CHECK (format IN ('groups', 'bracket'));
