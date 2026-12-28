import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { DivisionProvider } from './context/DivisionContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import ReleaseCheck from './components/ReleaseCheck'
import PcRoutes from './pc/PcRoutes'

import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import OfficeLayout from './pages/office/OfficeLayout'
import Dashboard from './pages/office/Dashboard'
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
              <Route path="settings" element={<Settings />} />
              <Route path="insights" element={<Insights />} />
              <Route path="rates" element={<Rates />} />
              <Route path="team" element={<Team />} />
              <Route path="person/:id" element={<Person />} />
              <Route path="integrations" element={<Integrations />} />
              <Route path="divisions" element={<Divisions />} />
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
