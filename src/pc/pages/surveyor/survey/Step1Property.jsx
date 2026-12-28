import { Field, Select, OptionGrid, TextArea, TextInput, NumberInput } from '../../../components/form'
import PhotoUploader from '../../../components/PhotoUploader'
import {
  PROPERTY_TYPES,
  PROPERTY_AGES,
  TENURES,
  CONDITIONS,
  FRONT_OF_PROPERTY,
} from '../../../lib/surveyOptions'

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

export default function Step1Property({ job, data, patch, patchJob }) {
  const prev =
    data.previous_treatment === true ? 'yes'
      : data.previous_treatment === false ? 'no' : null
  const resp =
    data.respiratory_concern === true ? 'yes'
      : data.respiratory_concern === false ? 'no' : null

  return (
    <div>
      <Field label="Front of property photo" hint="A photo of the front elevation — appears at the top of the report.">
        <PhotoUploader jobId={job.id} roomName={FRONT_OF_PROPERTY} max={1} showCaption={false} />
      </Field>

      <Field label="Property type">
        <Select options={PROPERTY_TYPES} value={job.property_type}
          onChange={(e) => patchJob({ property_type: e.target.value })} />
      </Field>

      <Field label="Estimated property age">
        <Select options={PROPERTY_AGES} value={job.property_age}
          onChange={(e) => patchJob({ property_age: e.target.value })} />
      </Field>

      <Field label="Tenure">
        <Select options={TENURES} value={job.tenure}
          onChange={(e) => patchJob({ tenure: e.target.value })} />
      </Field>

      <Field label="Overall condition">
        <OptionGrid cols={3} options={CONDITIONS} value={data.overall_condition}
          onChange={(v) => patch({ overall_condition: v })} />
      </Field>

      <Field label="Had previous damp treatment?">
        <OptionGrid cols={3} options={YES_NO} value={prev}
          onChange={(v) => patch({ previous_treatment: v === 'yes' })} />
      </Field>

      {prev === 'yes' && (
        <Field label="When, and what type of treatment?">
          <TextArea value={data.previous_treatment_detail ?? ''}
            onChange={(e) => patch({ previous_treatment_detail: e.target.value })}
            placeholder="e.g. DPC injection to front wall, approx. 2019" />
        </Field>
      )}

      {/* Occupant health */}
      <div className="my-6 border-t border-white/10 pt-5">
        <p className="mb-3 text-sm font-bold uppercase tracking-wider text-brand-yellow">
          Occupant health
        </p>
        <Field label="Any occupants with a respiratory illness or health vulnerability?">
          <OptionGrid cols={3} options={YES_NO} value={resp}
            onChange={(v) => patch({ respiratory_concern: v === 'yes' })} />
        </Field>

        {resp === 'yes' && (
          <>
            <Field label="Details" hint="Who is affected and the condition — e.g. asthma, COPD, young children, elderly.">
              <TextArea value={data.respiratory_detail ?? ''}
                onChange={(e) => patch({ respiratory_detail: e.target.value })}
                placeholder="e.g. Tenant has asthma; two children under 5 in the property." />
            </Field>
            <Field label="Number of occupants affected">
              <NumberInput value={data.respiratory_count ?? ''}
                onChange={(e) => patch({ respiratory_count: e.target.value })}
                placeholder="e.g. 3" />
            </Field>
          </>
        )}
      </div>
    </div>
  )
}
