import { Field, Select, TextInput, TextArea } from '../../../components/form'
import PhotoUploader from '../../../components/PhotoUploader'
import { EXTERNAL_ITEMS, EXTERNAL_CONDITIONS, EXTERNAL_TAG } from '../../../lib/surveyOptions'

// External inspection of the property. Stored in survey_data.externals as
// { [key]: { condition, notes }, general_notes }. Photos via the External tag.
export default function Step4Externals({ job, data, patch }) {
  const ext = data.externals ?? {}

  function setItem(key, field, value) {
    patch({ externals: { ...ext, [key]: { ...(ext[key] || {}), [field]: value } } })
  }
  function setGeneral(value) {
    patch({ externals: { ...ext, general_notes: value } })
  }

  return (
    <div>
      <p className="mb-4 text-sm text-white/50">
        Rate the condition of each external element and note anything relevant.
      </p>

      <div className="space-y-3">
        {EXTERNAL_ITEMS.map((item) => {
          const val = ext[item.key] || {}
          return (
            <div key={item.key} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="mb-2 text-sm font-semibold text-brand-white">{item.label}</p>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  options={EXTERNAL_CONDITIONS}
                  value={val.condition}
                  placeholder="Condition"
                  onChange={(e) => setItem(item.key, 'condition', e.target.value)}
                />
                <TextInput
                  value={val.notes ?? ''}
                  onChange={(e) => setItem(item.key, 'notes', e.target.value)}
                  placeholder="Notes"
                />
              </div>
            </div>
          )
        })}
      </div>

      <Field label="General external notes" hint="Anything else observed externally.">
        <TextArea
          rows={3}
          value={ext.general_notes ?? ''}
          onChange={(e) => setGeneral(e.target.value)}
          placeholder="e.g. High ground level to rear elevation bridging the DPC."
        />
      </Field>

      <Field label="External photos">
        <PhotoUploader jobId={job.id} roomName={EXTERNAL_TAG} />
      </Field>
    </div>
  )
}
