-- Migration 25: agentic Brain support
--
-- The agent reasons per job from the real conversation and (a) proposes a next
-- message, (b) raises "needs checking" flags (e.g. money conflicts), and (c)
-- auto-corrects the safe stage. These columns store the agent's reasoning on a
-- queue item and remember when a job was last reasoned about (to cycle through
-- all open jobs a batch at a time).

alter table brain_queue
  add column if not exists reasoning text;

alter table survey_jobs
  add column if not exists last_agent_run_at timestamptz;
