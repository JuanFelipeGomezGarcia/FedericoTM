-- Migración: agregar soporte para modalidad Federico 50 (3 llaves: B, C y D)

-- 1. Ampliar el CHECK constraint de categories.format para permitir 'federico50'
DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'categories'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%format%'
  LOOP
    EXECUTE format('ALTER TABLE categories DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE categories
  ADD CONSTRAINT categories_format_check
  CHECK (format IN ('groups', 'bracket', 'federico50'));

-- 2. Agregar columna bracket_tier a elimination_matches para soportar múltiples llaves (main, B, C, D)
ALTER TABLE elimination_matches
  ADD COLUMN IF NOT EXISTS bracket_tier VARCHAR(10) NOT NULL DEFAULT 'main';

CREATE INDEX IF NOT EXISTS idx_elim_matches_category_tier
  ON elimination_matches(category_id, bracket_tier);
