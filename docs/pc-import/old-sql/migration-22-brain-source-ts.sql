-- Migration 22: remember which inbound message a Brain item was drafted for
--
-- The inbox monitor drafts a reply when a customer has messaged and the ball is
-- in our court. Because our email reply goes out via Gmail (not through GHL), the
-- GHL conversation still looks "unanswered" afterwards. source_ts records the
-- timestamp of the inbound message the item was drafted for, so the scheduler
-- only drafts a NEW reply when a NEWER inbound message arrives.

alter table brain_queue
  add column if not exists source_ts timestamptz,
  -- a note / instruction the office adds to steer or change the objective of the
  -- message; passed to the AI on re-draft, and kept so the team can see it.
  add column if not exists note text;
