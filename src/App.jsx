import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { DivisionProvider } from './context/DivisionContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import ReleaseCheck from './components/ReleaseCheck'

import Login from './pages/Login'
import { lazy, Suspense } from 'react'
const PcRoutes = lazy(() => import('./pc/PcRoutes'))
// Every page is its own chunk: a surveyor's phone never downloads the office, and vice versa.
const Boot = () => <div className="flex min-h-screen items-center justify-center bg-neutral-950"><div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-brand-yellow" /></div>
const PcAdminShell = lazy(() => import('./pc/pages/admin/PcAdminShell'))
const PcOverview = lazy(() => import('./pc/pages/admin/sections/PcOverview'))
const FreeSurveys = lazy(() => import('./pc/pages/admin/sections/FreeSurveys'))
const PaidSurveys = lazy(() => import('./pc/pages/admin/sections/PaidSurveys'))
const WorksHub = lazy(() => import('./pc/pages/admin/sections/WorksHub'))
const CloseHub = lazy(() => import('./pc/pages/admin/sections/CloseHub'))
const PayHub = lazy(() => import('./pc/pages/admin/sections/PayHub'))
const SettingsHub = lazy(() => import('./pc/pages/admin/sections/SettingsHub'))
const PcJobDetail = lazy(() => import('./pc/pages/admin/AdminJobDetail'))
const PcTeamCalendar = lazy(() => import('./pc/pages/admin/TeamCalendar'))
const PcPriceList = lazy(() => import('./pc/pages/admin/PriceList'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const OfficeLayout = lazy(() => import('./pages/office/OfficeLayout'))
const Dashboard = lazy(() => import('./pages/office/Dashboard'))
const Todo = lazy(() => import('./pages/office/Todo'))
const Board = lazy(() => import('./pages/office/Board'))
const Jobs = lazy(() => import('./pages/office/Jobs'))
const NewJob = lazy(() => import('./pages/office/NewJob'))
const JobDetail = lazy(() => import('./pages/office/JobDetail'))
const Schedule = lazy(() => import('./pages/office/Schedule'))
const Pay = lazy(() => import('./pages/office/Pay'))
const Timesheets = lazy(() => import('./pages/office/Timesheets'))
const Materials = lazy(() => import('./pages/office/Materials'))
const Invoices = lazy(() => import('./pages/office/Invoices'))
const Customers = lazy(() => import('./pages/office/Customers'))
const Customer = lazy(() => import('./pages/office/Customer'))
const Settings = lazy(() => import('./pages/office/Settings'))
const Insights = lazy(() => import('./pages/office/Insights'))
const PayPage = lazy(() => import('./pages/PayPage'))
const PayStatementDoc = lazy(() => import('./pages/docs/PayStatementDoc'))
const TimesheetDoc = lazy(() => import('./pages/docs/TimesheetDoc'))
const ReportDoc = lazy(() => import('./pages/docs/ReportDoc'))
const InvoiceDoc = lazy(() => import('./pages/docs/InvoiceDoc'))
const Rates = lazy(() => import('./pages/office/Rates'))
const Team = lazy(() => import('./pages/office/Team'))
const Person = lazy(() => import('./pages/office/Person'))
const Integrations = lazy(() => import('./pages/office/Integrations'))
const Divisions = lazy(() => import('./pages/office/Divisions'))
const FieldLayout = lazy(() => import('./pages/field/FieldLayout'))
const Today = lazy(() => import('./pages/field/Today'))
const MyJobs = lazy(() => import('./pages/field/MyJobs'))
const FieldJobDetail = lazy(() => import('./pages/field/FieldJobDetail'))
const Profile = lazy(() => import('./pages/field/Profile'))
const FieldTimesheets = lazy(() => import('./pages/field/Timesheets'))
const LeakReport = lazy(() => import('./pages/field/report/LeakReport'))
const JobSheet = lazy(() => import('./pages/field/report/JobSheet'))
const WorksDaySheet = lazy(() => import('./pages/field/report/WorksDaySheet'))


const OFFICE = ['admin', 'manager']
const FIELD = ['engineer', 'surveyor']

export default function App() {
  return (
    <AuthProvider>
      <DivisionProvider>
        <BrowserRouter>
          <ReleaseCheck />
          <Suspense fallback={<Boot />}>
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
          </Suspense>
        </BrowserRouter>
      </DivisionProvider>
    </AuthProvider>
  )
}
