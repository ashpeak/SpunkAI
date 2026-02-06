-- Migration: Add plan column to coaches table
-- Date: 2026-02-05

ALTER TABLE coaches 
ADD COLUMN plan TEXT DEFAULT 'starter';

COMMENT ON COLUMN coaches.plan IS 'Pricing plan tier: starter, basic, plus, pro, elite';
