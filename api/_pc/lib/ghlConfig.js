// Property Care GHL IDs (from reference). Keep in one place for easy edits.
// Remedial Works pipeline (legacy — kept for reference, no longer the target).
export const PIPELINE_ID = 'U76hAfmzFeItj7ddb0BX' // Remedial Works
export const STAGE = {
  quoteNeeded: 'ccc1d0df-ed4c-4efc-97d1-b18159e4140c',
  quoted: 'a8bdaaec-40f1-4cc8-ba35-03e94c064de6',
  booked: '0ba07c0f-e158-4fe2-8cff-cc0d49e3b8e3',
  jobWon: '872c5823-e450-40f8-9da9-104d7d459eba',
  jobLost: '1d1916dc-511d-4baf-b616-fb00e0da0a2b',
}

// HUBB INBOUND SURVEY — the single pipeline a job lives on for its whole life.
// The app is source of truth; we mirror each job here as one opportunity that
// moves through these stages as its app pipeline_stage changes.
export const SURVEY_PIPELINE_ID = 'ogfZhRtKhBbIUXnSRYHE'
export const SURVEY_STAGE = {
  newLead: '6a9e8704-5e8c-475c-bd0a-f808a2341028',
  surveyBooked: '73a07ee2-7de4-4f45-9945-5aeb0dd55412',
  surveyComplete: '8b964c7a-c7f8-4db8-949a-4221e808158f',
  quoteReportSent: '1844cb66-cfed-4b11-9c14-18c6962fd990',
  jobWon: 'd05b1fde-b389-404c-8bdd-fd4bdd1cb0ed',
  jobLost: '35c07ddf-48ac-44f6-8695-d1caf11e7c7e',
}

// Map an app pipeline_stage key (src/lib/pipeline.js) → a HUBB INBOUND SURVEY
// stage key above. Used to keep the GHL card in step with the app.
export const APP_STAGE_TO_SURVEY = {
  booked: 'surveyBooked',
  surveyed: 'surveyComplete',
  survey_paid: 'surveyComplete',
  report_sent: 'quoteReportSent',
  quote_requested: 'surveyComplete',
  quote_sent: 'quoteReportSent',
  accepted: 'jobWon',
  works_booked: 'jobWon',
  works_in_progress: 'jobWon',
  works_complete: 'jobWon',
  paid: 'jobWon',
  lost: 'jobLost',
}
export const FIELD = {
  quoteNumber: '2JO9g6wNmTmWCocyl8EV',
  quoteTotal: 'Q2pXwP9RKvk3Oms1kVjY',
  quoteStatus: '7EJ7h8PT6M0G5MlwcpWB',
  quoteLink: 'Ptj8rHCg7Boo8b0IKIho',
  surveyPaymentLink: 'IlVkImCvd73t1JjapYMS', // contact.survey_payment_link — the per-job survey fee link for the WhatsApp workflow
}

// The two pipelines a survey job can live on, with the shared five stages the
// app moves cards through (new → booked → surveyed → quoted → won / lost).
// Stage ids survive renames in GHL, so renaming a stage there changes nothing here.
export const FREE_PIPELINE_ID = 'ibjVLLGABOBCN6hRWdzv'
export const FREE_STAGE = {
  newLead: 'c03a00c7-7808-4686-899c-8b0978651dad',
  surveyBooked: '76140d7f-7fb1-41d4-89e3-7fe34115cec9',
  noShow: '6c211050-176f-4a31-9c27-feda96d4d05d',
  surveyDone: '385ce79c-4ed3-41be-b1eb-f3e395aa0433',
  quoted: 'a566b6f7-4fd9-417d-964f-cb15485527e7', // added 29 Dec 2026
  sold: '3f9166f6-dbae-46f0-8947-3af1db606f54',
  notSold: 'dfc4d2a7-5cef-4476-90ce-20e997046920',
}
const stageNamer = (names) => (id) => names[id] || id
export const PIPELINES = {
  paid: {
    name: 'Paid Survey', id: SURVEY_PIPELINE_ID, defaultOwner: null,
    stages: { new: SURVEY_STAGE.newLead, booked: SURVEY_STAGE.surveyBooked, surveyed: SURVEY_STAGE.surveyComplete, quoted: SURVEY_STAGE.quoteReportSent, won: SURVEY_STAGE.jobWon, lost: SURVEY_STAGE.jobLost },
    stageName: stageNamer({ [SURVEY_STAGE.newLead]: 'New lead', '1667124d-aa7c-40b1-a586-66749d9b0076': 'Chasing 1', '66a331db-372e-4724-a984-182c1db59499': 'Chasing 2', '3df00931-7644-41ee-a506-3b078d50ba2c': 'Chasing 3', [SURVEY_STAGE.surveyBooked]: 'Booked', [SURVEY_STAGE.surveyComplete]: 'Surveyed', [SURVEY_STAGE.quoteReportSent]: 'Quoted', [SURVEY_STAGE.jobWon]: 'Won', [SURVEY_STAGE.jobLost]: 'Lost' }),
  },
  free: {
    name: 'Free Survey', id: FREE_PIPELINE_ID, defaultOwner: 'RBwoaWichh2D0Kbw8YvB', // David
    stages: { new: FREE_STAGE.newLead, booked: FREE_STAGE.surveyBooked, surveyed: FREE_STAGE.surveyDone, quoted: FREE_STAGE.quoted, won: FREE_STAGE.sold, lost: FREE_STAGE.notSold },
    stageName: stageNamer({ [FREE_STAGE.newLead]: 'New lead', 'c61de019-d0a7-474c-a4ed-66f6c97da0e8': 'Chasing 1', '80d2bf3d-b85b-4946-aa73-c9b764446e6a': 'Chasing 2', '2806fd13-9839-4883-ad63-a611609ecb9c': 'Chasing 3', [FREE_STAGE.surveyBooked]: 'Booked', [FREE_STAGE.noShow]: 'No show', [FREE_STAGE.surveyDone]: 'Surveyed', [FREE_STAGE.quoted]: 'Quoted', [FREE_STAGE.sold]: 'Won', [FREE_STAGE.notSold]: 'Lost' }),
  },
}
// Tags the app writes on the contact so smart lists work without anyone remembering.
export const GHL_TAGS = { free: 'free-survey', paid: 'paid-survey', surveyed: 'surveyed', quoted: 'quoted', customer: 'customer', worksComplete: 'works-complete', lost: 'lost' }

// Tag the app adds to fire Max's GHL WhatsApp payment workflow (which sends
// {{contact.survey_payment_link}}). Set the workflow trigger to this tag.
export const TAG_SURVEY_PAYMENT = 'request-survey-payment'

// The customer-booking survey calendars in GHL. The reconciler keeps the app's
// survey_jobs in step with these so a booking/reschedule/cancel can never be
// missed. (Remedial Works Schedule is excluded — that is works, not surveys.)
export const SURVEY_CALENDARS = [
  { name: 'Standard Damp Survey', id: 'XtilFRITPHQGZ9VFWnWN', survey_type: 'standard' },
  { name: 'Advanced Damp Survey', id: 'lBrCF2jpbDyKknlRhfwv', survey_type: 'advanced' },
  // David's free surveys. Bookings land assigned to him, ready to quote on site.
  { name: 'Free Home Survey', id: 'D2YOHeR59qtGoDxH4VJu', survey_type: 'free', assign_email: 'david.lucas@hubbgroupltd.co.uk' },
]
// Until the old survey app is retired it still owns the paid calendars; this
// app only syncs the free one, so no booking ends up as two jobs. Flip at cutover.
export const FREE_ONLY_UNTIL_CUTOVER = false

// WhatsApp template names (created by Max in GHL). Used by the template send.
export const WA_TEMPLATE = {
  quote: 'quote_ready',
  report: 'survey_report',
}
