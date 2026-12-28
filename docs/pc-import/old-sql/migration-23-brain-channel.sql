-- Migration 23: reply channel on the Brain queue
--
-- A reply must go out on the SAME channel the customer used. When a reply item
-- is created, we record whether the inbound came via WhatsApp, SMS or email, so
-- the office sends the reply back the right way (WhatsApp/SMS via GHL, email via
-- Gmail). Outbound chasers default to email (null).

alter table brain_queue
  add column if not exists channel text;  -- 'whatsapp' | 'sms' | 'email' | null(=email)
