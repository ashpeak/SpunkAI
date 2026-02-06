-- Migration: Add recurrence to alarms and status to reminders
-- Date: 2026-02-01

-- Add recurrence column to alarms (default 'daily' for recurring alarms)
ALTER TABLE alarms 
ADD COLUMN recurrence TEXT DEFAULT 'daily' CHECK (recurrence IN ('once', 'daily', 'weekdays', 'weekends', 'weekly'));

-- Add time_of_day to store the local time (HH:MM) for recurring alarms
ALTER TABLE alarms
ADD COLUMN time_of_day TEXT;

-- Add timezone to alarms to know user's local timezone
ALTER TABLE alarms
ADD COLUMN timezone TEXT;

-- Add status column to reminders (replacing is_completed boolean)
ALTER TABLE reminders 
ADD COLUMN status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'awaiting_confirmation'));

-- Add timezone to reminders
ALTER TABLE reminders
ADD COLUMN timezone TEXT;

-- Migrate existing is_completed data to new status column
UPDATE reminders SET status = 'completed' WHERE is_completed = TRUE;
UPDATE reminders SET status = 'pending' WHERE is_completed = FALSE;

-- Note: We keep is_completed for backwards compatibility but new code will use status
-- In a future migration, is_completed can be dropped

-- Add comment for clarity
COMMENT ON COLUMN alarms.recurrence IS 'Recurrence pattern: once, daily, weekdays, weekends, weekly';
COMMENT ON COLUMN alarms.time_of_day IS 'Local time in HH:MM format for recurring alarms';
COMMENT ON COLUMN alarms.timezone IS 'IANA timezone string (e.g., Asia/Kolkata, America/New_York)';
COMMENT ON COLUMN reminders.status IS 'Reminder status: pending, completed, or awaiting_confirmation';
COMMENT ON COLUMN reminders.timezone IS 'IANA timezone string for the reminder';
