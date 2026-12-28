import { Field, MultiOptionGrid } from '../../../components/form'
import { DAMP_TYPES } from '../../../lib/surveyOptions'

export default function Step2DampType({ data, patch }) {
  return (
    <div>
      <Field
        label="Damp type(s) identified"
        hint="Select all that apply — choosing more than one records a combination."
      >
        <MultiOptionGrid
          options={DAMP_TYPES}
          value={data.damp_type ?? []}
          onChange={(arr) => patch({ damp_type: arr })}
        />
      </Field>
    </div>
  )
}
