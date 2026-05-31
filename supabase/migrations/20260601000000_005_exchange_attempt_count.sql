/*
  # Add exchange_attempt_count to negotiations
  
  Tracks how many times the AI has pushed for a link exchange
  before pivoting to paid negotiation.
  Max 3 attempts before switching to paid strategy.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'negotiations' AND column_name = 'exchange_attempt_count'
  ) THEN
    ALTER TABLE negotiations ADD COLUMN exchange_attempt_count integer NOT NULL DEFAULT 0;
  END IF;
END $$;

-- Backfill existing rows
UPDATE negotiations SET exchange_attempt_count = 0 WHERE exchange_attempt_count IS NULL;

COMMENT ON COLUMN negotiations.exchange_attempt_count IS 
  'Number of times AI has re-pitched link exchange (max 3 before pivoting to paid)';
