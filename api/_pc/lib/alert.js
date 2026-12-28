import nodemailer from 'nodemailer'
import { admin } from './supabaseAdmin.js'
import { pushStaff } from './push.js'

// Operational alerting. When a best-effort step fails (a webhook, an invoice, an
// email), we no longer bury it in audit_log where nobody looks. We now surface it
// TWO ways so nothing is missed and everything is tracked:
//   1) an in-app notification for every active office user (shows in the bell), and
//   2) an email to the Property Care inbox.
// Never throws: alerting must not break the caller.
const ALERT_TO = process.env.ALERT_EMAIL || 'propertycare@hubbgroupltd.co.uk'

export async function alertMax(subject, detail, jobId) {
  // 1) In-app notification for office staff (tracked in the app).
  try {
    const sb = admin()
    const { data: staff } = await sb
      .from('pc_profiles').select('id')
      .in('role', ['admin', 'owner', 'manager'])
      .not('active', 'is', false)
    if (staff?.length) {
      await sb.from('notifications').insert(
        staff.map((s) => ({ user_id: s.id, job_id: jobId || null, type: 'alert', message: `⚠ ${subject}` }))
      )
    }
  } catch {
    // best effort — never block on in-app notification
  }

  // 2) Push to staff phones (best-effort).
  await pushStaff({ title: `⚠ ${subject}`, body: (detail || '').slice(0, 140), url: jobId ? `/office/surveys/job/${jobId}` : '/office/surveys/queue' })

  // 3) Email to the Property Care inbox.
  try {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    })
    await transporter.sendMail({
      from: `"HUBB Platform Alerts" <${process.env.GMAIL_USER}>`,
      to: ALERT_TO,
      subject: `⚠ HUBB platform: ${subject}`,
      text: `Something needs your attention on the survey platform.\n\n${subject}\n\n${detail || ''}\n\nThis is an automated alert (also shown in the app notifications).`,
    })
  } catch {
    // email send failed — swallow (we cannot usefully recover here)
  }
}
