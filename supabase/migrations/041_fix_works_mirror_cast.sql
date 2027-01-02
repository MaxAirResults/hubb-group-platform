-- 041: mirror_works_stage compared survey_jobs.id (uuid) with jobs.pc_job_id (text)
-- and raised "operator does not exist: uuid = text" on every insert or status change
-- of a works job linked to a survey. Since 028 (29 Dec) that blocked Won -> works job
-- and any move on the Remedial works board. Cast the link.
create or replace function mirror_works_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare stage text; target uuid;
begin
  if NEW.pc_job_id is null then return NEW; end if;
  begin target := NEW.pc_job_id::uuid; exception when others then return NEW; end;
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
  where id = target;
  return NEW;
end $$;
