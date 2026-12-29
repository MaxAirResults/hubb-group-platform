-- 028: works stages live on the works board only. When a works job moves, the
-- linked survey job's pipeline_stage follows, so the survey card can show
-- "Won - in works" without anyone dragging it in two places.
create or replace function mirror_works_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare stage text;
begin
  if NEW.pc_job_id is null then return NEW; end if;
  stage := case NEW.status
    when 'accepted' then 'accepted' when 'materials' then 'accepted'
    when 'works_booked' then 'works_booked'
    when 'in_progress' then 'works_in_progress' when 'snagging' then 'works_in_progress'
    when 'works_complete' then 'works_complete'
    when 'paid' then 'paid' when 'lost' then 'lost' else null end;
  if stage is null then return NEW; end if;
  update survey_jobs set pipeline_stage = stage,
    works_start_date = coalesce(NEW.scheduled_date, works_start_date),
    works_days = coalesce(NEW.works_days, works_days),
    works_booked_date = case when stage = 'works_booked' and works_booked_date is null then current_date else works_booked_date end,
    practical_completion_date = case when stage in ('works_complete','paid') and practical_completion_date is null then current_date else practical_completion_date end,
    payment_received_at = case when stage = 'paid' and payment_received_at is null then now() else payment_received_at end,
    group_job_id = NEW.id, updated_at = now()
  where id = NEW.pc_job_id;
  return NEW;
end $$;
drop trigger if exists jobs_mirror_works_stage on jobs;
create trigger jobs_mirror_works_stage after insert or update of status, scheduled_date, works_days on jobs for each row execute function mirror_works_stage();
