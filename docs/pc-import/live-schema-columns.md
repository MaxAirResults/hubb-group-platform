# Survey app live schema (from PostgREST, 28 Dec 2026)

## agent_directives
- id: uuid  (PK; not null; default gen_random_uuid())
- kind: text  (not null; default rule)
- title: text  (not null)
- content: text  (not null)
- trigger: text
- tags: text[]
- active: boolean  (not null; default True)
- sort: integer  (default 0)
- created_at: timestamp with time zone  (default now())
- updated_at: timestamp with time zone  (default now())

## app_integrations
- provider: text  (PK; not null)
- access_token: text
- refresh_token: text
- expires_at: timestamp with time zone
- tenant_id: text
- tenant_name: text
- connected_by: uuid  (FK profiles.id)
- connected_at: timestamp with time zone  (default now())
- updated_at: timestamp with time zone  (default now())
- meta: jsonb

## audit_log
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- user_id: uuid  (FK profiles.id)
- action: text  (not null)
- detail: text
- created_at: timestamp with time zone  (default now())

## brain_queue
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- kind: text  (not null)
- mode: text  (not null; default ai)
- status: text  (not null; default pending)
- draft_subject: text
- draft_body: text
- draft_to: text
- draft_cc: text
- draft_attach: jsonb
- reason: text
- inbound: text
- snooze_until: timestamp with time zone
- created_at: timestamp with time zone  (default now())
- updated_at: timestamp with time zone  (default now())
- acted_by: uuid  (FK profiles.id)
- sent_at: timestamp with time zone
- source_ts: timestamp with time zone
- note: text
- channel: text
- reasoning: text

## counters
- name: text  (PK; not null)
- value: integer  (not null; default 0)

## guarantees
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id; not null)
- survey_id: uuid  (FK survey_data.id; not null)
- quote_id: uuid  (FK quotes.id; not null)
- certificate_number: text  (not null)
- customer_name: text  (not null)
- property_address: text  (not null)
- defect_description: text  (not null)
- legal_entity_name: text  (not null)
- company_number: text  (not null)
- guaranteed_items: jsonb  (not null)
- excluded_items: jsonb  (not null)
- guaranteed_value_ex_vat: numeric  (not null)
- manufacturer_guarantee_provider: text
- manufacturer_guarantee_ref: text
- exclusions: jsonb  (not null)
- exclusions_other: text
- terms_version: text  (not null)
- ibg_provider: text
- ibg_policy_number: text
- ibg_term_years: integer
- commencement_date: date  (not null)
- expiry_date: date  (not null)
- status: text  (not null; default draft)
- issued_at: timestamp with time zone
- issued_by: uuid  (FK profiles.id)
- void_reason: text
- voided_at: timestamp with time zone
- pdf_path: text
- transferred_to: text
- transferred_at: timestamp with time zone
- created_at: timestamp with time zone  (not null; default now())
- updated_at: timestamp with time zone  (not null; default now())

## kb_entries
- id: uuid  (PK; not null; default gen_random_uuid())
- category: text  (not null; default faq)
- title: text  (not null)
- content: text  (not null)
- tags: text[]
- active: boolean  (not null; default True)
- pinned: boolean  (not null; default False)
- sort: integer  (default 0)
- created_at: timestamp with time zone  (default now())
- updated_at: timestamp with time zone  (default now())

## notifications
- id: uuid  (PK; not null; default gen_random_uuid())
- user_id: uuid  (FK profiles.id)
- job_id: uuid  (FK survey_jobs.id)
- type: text  (not null)
- message: text  (not null)
- read: boolean  (default False)
- created_at: timestamp with time zone  (default now())

## pricing_templates
- id: uuid  (PK; not null; default gen_random_uuid())
- category: text  (not null)
- description: text  (not null)
- specification: text
- unit: text  (default item)
- unit_price: numeric  (not null)
- active: boolean  (default True)

## profiles
- id: uuid  (PK; not null)
- full_name: text  (not null)
- role: text  (not null)
- email: text  (not null)
- phone: text
- created_at: timestamp with time zone  (default now())
- active: boolean  (default True)
- qualifications: text

## push_subscriptions
- id: uuid  (PK; not null; default gen_random_uuid())
- user_id: uuid  (FK profiles.id)
- endpoint: text  (not null)
- subscription: jsonb  (not null)
- created_at: timestamp with time zone  (default now())

## quote_lines
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- sort_order: integer  (default 0)
- description: text  (not null)
- specification: text
- quantity: numeric  (default 1)
- unit: text  (default item)
- unit_price: numeric  (not null)
- total: numeric
- is_damp_proofing: boolean  (not null; default False)
- is_ibg: boolean  (not null; default False)
- damp_work_type: text
- is_survey_credit: boolean  (not null; default False)
- quote_id: uuid  (FK quotes.id)

## quotes
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- quote_number: text  (not null)
- subtotal: numeric
- vat_rate: numeric  (default 20)
- vat_amount: numeric
- total_inc_vat: numeric
- valid_days: integer  (default 30)
- valid_until: date
- submitted_for_approval_at: timestamp with time zone
- submitted_by: uuid  (FK profiles.id)
- reviewed_by: uuid  (FK profiles.id)
- approved_at: timestamp with time zone
- rejected_at: timestamp with time zone
- rejection_reason: text
- sent_to_customer_at: timestamp with time zone
- sent_by: uuid  (FK profiles.id)
- customer_response: text
- customer_responded_at: timestamp with time zone
- created_at: timestamp with time zone  (default now())
- label: text

## settings
- id: boolean  (PK; not null; default True)
- legal_entity_name: text
- company_number: text
- registered_office: text
- telephone: text
- email: text
- current_terms_version: text
- updated_at: timestamp with time zone  (not null; default now())

## survey_data
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- surveyor_id: uuid  (FK profiles.id)
- damp_type: text[]
- severity: text
- primary_cause: text
- summary_findings: text
- technical_findings: text
- room_readings: jsonb
- recommendations: jsonb
- surveyor_signature: text
- completed_at: timestamp with time zone
- created_at: timestamp with time zone  (default now())
- overall_condition: text
- previous_treatment: boolean
- previous_treatment_detail: text
- urgency: text
- last_step: integer  (default 1)
- externals: jsonb
- respiratory_concern: boolean
- respiratory_detail: text
- respiratory_count: text
- conclusion: text
- started_at: timestamp with time zone
- works_duration: text
- video_sent_at: timestamp with time zone
- materials: jsonb
- guarantee_exclusions: jsonb  (not null)
- guarantee_exclusions_other: text
- guarantee_exclusions_completed_at: timestamp with time zone
- owner_comments: text
- condition_on_day: text
- moisture_maps: jsonb  (not null)
- video_path: text
- timber_visible: text
- timber_hidden: text
- timber_access: text

## survey_jobs
- id: uuid  (PK; not null; default gen_random_uuid())
- job_number: text  (not null)
- status: text  (not null; default booked)
- assigned_surveyor_id: uuid  (FK profiles.id)
- created_by: uuid  (FK profiles.id)
- customer_name: text  (not null)
- customer_email: text  (not null)
- customer_phone: text
- property_address: text  (not null)
- property_postcode: text  (not null)
- property_type: text
- property_age: text
- tenure: text
- survey_date: date
- survey_time: text
- notes: text
- created_at: timestamp with time zone  (default now())
- updated_at: timestamp with time zone  (default now())
- ghl_contact_id: text
- ghl_opportunity_id: text
- ghl_appointment_id: text
- survey_unlocked: boolean  (not null; default False)
- practical_completion_date: date
- payment_received_at: timestamp with time zone
- pipeline_stage: text
- pipeline_note: text
- works_booked_date: date
- survey_fee_link: text
- survey_fee_plink_id: text
- survey_fee_paid_at: timestamp with time zone
- report_payment_requested_at: timestamp with time zone
- xero_survey_invoice_id: text
- xero_survey_invoice_number: text
- xero_deposit_invoice_id: text
- xero_deposit_invoice_number: text
- xero_balance_invoice_id: text
- xero_balance_invoice_number: text
- deposit_pct: numeric
- deposit_stripe_link: text
- deposit_plink_id: text
- deposit_paid_at: timestamp with time zone
- balance_stripe_link: text
- balance_plink_id: text
- balance_paid_at: timestamp with time zone
- brain_context: text
- last_agent_run_at: timestamp with time zone
- assigned_engineer_id: uuid  (FK profiles.id)
- works_start_date: date
- works_days: integer
- works_status: text

## survey_photos
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- room_name: text
- photo_url: text  (not null)
- caption: text
- uploaded_at: timestamp with time zone  (default now())

## surveyor_calendar
- id: uuid  (PK; not null; default gen_random_uuid())
- surveyor_id: uuid  (FK profiles.id; not null)
- start_date: date  (not null)
- end_date: date  (not null)
- type: text  (not null; default time_off)
- note: text
- created_at: timestamp with time zone  (default now())
- start_time: time without time zone
- end_time: time without time zone

## works_updates
- id: uuid  (PK; not null; default gen_random_uuid())
- job_id: uuid  (FK survey_jobs.id)
- engineer_id: uuid  (FK profiles.id)
- note: text
- percent_complete: integer
- photos: jsonb
- is_completion: boolean  (default False)
- created_at: timestamp with time zone  (default now())
