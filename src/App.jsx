import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { DivisionProvider } from './context/DivisionContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import ReleaseCheck from './components/ReleaseCheck'
import PcRoutes from './pc/PcRoutes'
import PcAdminShell from './pc/pages/admin/PcAdminShell'
import PcOverview from './pc/pages/admin/sections/PcOverview'
import FreeSurveys from './pc/pages/admin/sections/FreeSurveys'
import PaidSurveys from './pc/pages/admin/sections/PaidSurveys'
import WorksHub from './pc/pages/admin/sections/WorksHub'
import CloseHub from './pc/pages/admin/sections/CloseHub'
import PayHub from './pc/pages/admin/sections/PayHub'
import SettingsHub from './pc/pages/admin/sections/SettingsHub'
import PcJobDetail from './pc/pages/admin/AdminJobDetail'
import PcTeamCalendar from './pc/pages/admin/TeamCalendar'
import PcPriceList from './pc/pages/admin/PriceList'

import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import OfficeLayout from './pages/office/OfficeLayout'
import Dashboard from './pages/office/Dashboard'
import Todo from './pages/office/Todo'
import Board from './pages/office/Board'
import Jobs from './pages/office/Jobs'
import NewJob from './pages/office/NewJob'
import JobDetail from './pages/office/JobDetail'
import Schedule from './pages/office/Schedule'
import Pay from './pages/office/Pay'
import Timesheets from './pages/office/Timesheets'
import Materials from './pages/office/Materials'
import Invoices from './pages/office/Invoices'
import Customers from './pages/office/Customers'
import Customer from './pages/office/Customer'
import Settings from './pages/office/Settings'
import Insights from './pages/office/Insights'
import PayPage from './pages/PayPage'
import PayStatementDoc from './pages/docs/PayStatementDoc'
import TimesheetDoc from './pages/docs/TimesheetDoc'
import ReportDoc from './pages/docs/ReportDoc'
import InvoiceDoc from './pages/docs/InvoiceDoc'
import Rates from './pages/office/Rates'
import Team from './pages/office/Team'
import Person from './pages/office/Person'
import Integrations from './pages/office/Integrations'
import Divisions from './pages/office/Divisions'

import FieldLayout from './pages/field/FieldLayout'
import Today from './pages/field/Today'
import MyJobs from './pages/field/MyJobs'
import FieldJobDetail from './pages/field/FieldJobDetail'
import Profile from './pages/field/Profile'
import FieldTimesheets from './pages/field/Timesheets'
import LeakReport from './pages/field/report/LeakReport'
import JobSheet from './pages/field/report/JobSheet'
import WorksDaySheet from './pages/field/report/WorksDaySheet'

const OFFICE = ['admin', 'manager']
const FIELD = ['engineer', 'surveyor']

export default function App() {
  return (
    <AuthProvider>
      <DivisionProvider>
        <BrowserRouter>
          <ReleaseCheck />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            <Route path="/office" element={<ProtectedRoute allow={OFFICE}><OfficeLayout /></ProtectedRoute>}>
              <Route index element={<Dashboard />} />
              <Route path="todo" element={<Todo />} />
              <Route path="board" element={<Board />} />
              <Route path="jobs" element={<Jobs />} />
              <Route path="jobs/new" element={<NewJob />} />
              <Route path="job/:id" element={<JobDetail />} />
              <Route path="schedule" element={<Schedule />} />
              <Route path="pay" element={<Pay />} />
              <Route path="timesheets" element={<Timesheets />} />
              <Route path="materials" element={<Materials />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="customers" element={<Customers />} />
              <Route path="customers/:key" element={<Customer />} />
              <Route path="settings" element={<Settings />} />
              <Route path="insights" element={<Insights />} />
              <Route path="rates" element={<Rates />} />
              <Route path="team" element={<Team />} />
              <Route path="person/:id" element={<Person />} />
              <Route path="integrations" element={<Integrations />} />
              <Route path="divisions" element={<Divisions />} />

              {/* Property Care surveys and quotes, inside the same frame. */}
              <Route path="surveys" element={<PcAdminShell />}>
                <Route index element={<PcOverview />} />
                <Route path="free" element={<FreeSurveys />} />
                <Route path="paid" element={<PaidSurveys />} />
                <Route path="works" element={<WorksHub />} />
                <Route path="close" element={<CloseHub />} />
                <Route path="pay" element={<PayHub />} />
                <Route path="calendar" element={<PcTeamCalendar />} />
                <Route path="pricing" element={<PcPriceList />} />
                <Route path="settings" element={<SettingsHub />} />
                <Route path="job/:id" element={<PcJobDetail />} />
                {/* old addresses keep working */}
                <Route path="jobs" element={<Navigate to="/office/surveys/paid?tab=jobs" replace />} />
                <Route path="pending" element={<Navigate to="/office/surveys/paid?tab=approve" replace />} />
                <Route path="sent" element={<Navigate to="/office/surveys/paid?tab=jobs" replace />} />
                <Route path="pipeline" element={<Navigate to="/office/surveys/paid" replace />} />
                <Route path="queue" element={<Navigate to="/office/surveys" replace />} />
                <Route path="assistant" element={<Navigate to="/office/surveys" replace />} />
                <Route path="knowledge" element={<Navigate to="/office/surveys/settings?tab=knowledge" replace />} />
                <Route path="instructions" element={<Navigate to="/office/surveys/settings?tab=rules" replace />} />
                <Route path="fees" element={<Navigate to="/office/surveys/paid?tab=fees" replace />} />
                <Route path="guarantees" element={<Navigate to="/office/surveys/works?tab=guarantees" replace />} />
              </Route>
            </Route>

            <Route path="/field" element={<ProtectedRoute allow={FIELD}><FieldLayout /></ProtectedRoute>}>
              <Route index element={<Today />} />
              <Route path="jobs" element={<MyJobs />} />
              <Route path="job/:id" element={<FieldJobDetail />} />
              <Route path="profile" element={<Profile />} />
              <Route path="timesheets" element={<FieldTimesheets />} />
            </Route>

            {/* Full-screen report form, outside the bottom-nav shell. The office
                can open it too, to see what the engineer sees. */}
            <Route path="/field/job/:id/report"
              element={<ProtectedRoute allow={[...FIELD, ...OFFICE]}><LeakReport /></ProtectedRoute>} />
            <Route path="/field/job/:id/sheet"
              element={<ProtectedRoute allow={[...FIELD, ...OFFICE]}><JobSheet /></ProtectedRoute>} />
            <Route path="/field/job/:id/works"
              element={<ProtectedRoute allow={[...FIELD, ...OFFICE]}><WorksDaySheet /></ProtectedRoute>} />

            {/* The documents, as the customer receives them. Light, printable. */}
            <Route path="/doc/report/:id" element={<ProtectedRoute><ReportDoc /></ProtectedRoute>} />
            <Route path="/doc/invoice/:id/:invoiceId?" element={<ProtectedRoute><InvoiceDoc /></ProtectedRoute>} />
            <Route path="/doc/pay/:divisionId/:profileId/:month" element={<ProtectedRoute allow={OFFICE}><PayStatementDoc /></ProtectedRoute>} />
            <Route path="/doc/timesheet/:divisionId/:profileId/:month" element={<ProtectedRoute allow={OFFICE}><TimesheetDoc /></ProtectedRoute>} />

            {/* Property Care surveys and quotes (the former survey app). */}
            <Route path="/pc/*" element={<PcRoutes />} />

            {/* The customer's payment page - no sign-in, the link is the key. */}
            <Route path="/pay/:number" element={<PayPage />} />

            <Route path="*" element={<RoleHome />} />
          </Routes>
        </BrowserRouter>
      </DivisionProvider>
    </AuthProvider>
  )
}
