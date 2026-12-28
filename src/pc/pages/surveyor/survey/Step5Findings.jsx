import { Field, TextInput, TextArea, OptionGrid } from '../../../components/form'
import { SEVERITIES, URGENCIES } from '../../../lib/surveyOptions'

export default function Step5Findings({ data, patch }) {
  return (
    <div>
      <Field
        label="Condition on the day of survey"
        hint="The overall state of the property as found on the day — e.g. occupied, furnished, weather, access."
      >
        <TextArea
          rows={4}
          value={data.condition_on_day ?? ''}
          onChange={(e) => patch({ condition_on_day: e.target.value })}
          placeholder="e.g. Property occupied and furnished. Dry, mild day. Full access to all affected rooms except Flat 3."
        />
      </Field>

      <Field
        label="Owner comments"
        hint="Anything the owner / occupant told you on the day — history, previous works, their concerns."
      >
        <TextArea
          rows={4}
          value={data.owner_comments ?? ''}
          onChange={(e) => patch({ owner_comments: e.target.value })}
          placeholder="e.g. Owner reports the damp returned within a year of previous treatment; tenants report condensation worst in winter."
        />
      </Field>

      <Field label="Primary cause" hint="What is causing the damp / mould?">
        <TextInput
          value={data.primary_cause ?? ''}
          onChange={(e) => patch({ primary_cause: e.target.value })}
          placeholder="e.g. Failed DPC + poor ventilation"
        />
      </Field>

      <Field
        label="Summary for customer"
        hint="Plain English — this appears on the quote the customer reads."
      >
        <TextArea
          rows={5}
          value={data.summary_findings ?? ''}
          onChange={(e) => patch({ summary_findings: e.target.value })}
          placeholder="What you found, in language the customer will understand."
        />
      </Field>

      <Field
        label="Technical findings"
        hint="Full technical write-up — goes into the survey report for insurers / loss adjusters."
      >
        <TextArea
          rows={6}
          value={data.technical_findings ?? ''}
          onChange={(e) => patch({ technical_findings: e.target.value })}
          placeholder="Detailed technical assessment, readings interpretation, etc."
        />
      </Field>

      <Field
        label="Visible timbers"
        hint="List the structural / joinery timbers you could see and their condition — e.g. floor joists, skirtings, door frames, roof timbers, lintels. Note any decay, woodworm or damage."
      >
        <TextArea
          rows={5}
          value={data.timber_visible ?? ''}
          onChange={(e) => patch({ timber_visible: e.target.value })}
          placeholder="e.g. Ground-floor skirtings and the understairs door frame were visible and sound. Suspended timber floor joists visible via the hatch to the hallway — no decay or insect attack seen."
        />
      </Field>

      <Field
        label="Hidden / concealed timbers"
        hint="Timbers you could NOT see (embedded, plastered over, under coverings) and your assessment of their likely condition / risk."
      >
        <TextArea
          rows={4}
          value={data.timber_hidden ?? ''}
          onChange={(e) => patch({ timber_hidden: e.target.value })}
          placeholder="e.g. Timbers built into the damp party wall and beneath the solid floor could not be inspected. Given the elevated wall moisture, embedded wall-plate timbers are at risk and should be exposed during works."
        />
      </Field>

      <Field
        label="Access / limitations"
        hint="What access was or was not available on the day — lifted coverings, hatches, areas you couldn't reach."
      >
        <TextArea
          rows={3}
          value={data.timber_access ?? ''}
          onChange={(e) => patch({ timber_access: e.target.value })}
          placeholder="e.g. No access to the sub-floor void beyond the hallway hatch. Fitted carpets and furniture not lifted. Loft inspected from the hatch only."
        />
      </Field>

      <Field
        label="Conclusion"
        hint="Closing statement for the report — ties the cause to the remedy and the expected outcome. Reads well to insurers / loss adjusters."
      >
        <TextArea
          rows={5}
          value={data.conclusion ?? ''}
          onChange={(e) => patch({ conclusion: e.target.value })}
          placeholder="e.g. The dampness is a building defect (failed DPC) rather than lifestyle-related. Once the recommended DPC, replastering and ventilation works are completed, the property will be returned to a dry, habitable condition."
        />
      </Field>

      <Field label="Severity">
        <OptionGrid
          cols={3}
          options={SEVERITIES}
          value={data.severity}
          onChange={(v) => patch({ severity: v })}
        />
      </Field>

      <Field label="Urgency">
        <OptionGrid
          options={URGENCIES}
          value={data.urgency}
          onChange={(v) => patch({ urgency: v })}
        />
      </Field>
    </div>
  )
}
