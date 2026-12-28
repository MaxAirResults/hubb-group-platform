import { Routes, Route } from 'react-router-dom'
import { PcAuthProvider } from './context/AuthContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import SurveyorLayout from './pages/surveyor/SurveyorLayout'
import Today from './pages/surveyor/Today'
import AllJobs from './pages/surveyor/AllJobs'
import Profile from './pages/surveyor/Profile'
import Availability from './pages/surveyor/Availability'
import JobDetail from './pages/surveyor/JobDetail'
import SurveyForm from './pages/surveyor/survey/SurveyForm'
import QuoteBuilder from './pages/surveyor/quote/QuoteBuilder'
import QuoteV2 from './pages/surveyor/quote/QuoteV2'
import EngineerLayout from './pages/engineer/EngineerLayout'
import EngineerToday from './pages/engineer/EngineerToday'
import EngineerJobs from './pages/engineer/EngineerJobs'
import EngineerJobDetail from './pages/engineer/EngineerJobDetail'
import EngineerProfile from './pages/engineer/EngineerProfile'
import AdminLayout from './pages/admin/AdminLayout'
import Dashboard from './pages/admin/Dashboard'
import AdminJobs from './pages/admin/AdminJobs'
import AdminJobDetail from './pages/admin/AdminJobDetail'
import PriceList from './pages/admin/PriceList'
import Users from './pages/admin/Users'
import Settings from './pages/admin/Settings'
import Guarantees from './pages/admin/Guarantees'
import Pipeline from './pages/admin/Pipeline'
import ActionQueue from './pages/admin/ActionQueue'
import SurveyorPay from './pages/admin/SurveyorPay'
import TeamCalendar from './pages/admin/TeamCalendar'
import Knowledge from './pages/admin/Knowledge'
import SurveyFees from './pages/admin/SurveyFees'
import AgentInstructions from './pages/admin/AgentInstructions'
import Assistant from './pages/admin/Assistant'

const STAFF = ['admin', 'owner', 'manager']

// The surveys section (formerly the separate survey app), mounted under /pc.
// Light theme, its own layouts, same database and sign-in as the rest.
export default function PcRoutes() {
  return (
    <PcAuthProvider>
      <div className="min-h-full">
        <Routes>
          <Route path="surveyor" element={<ProtectedRoute allow={['surveyor']}><SurveyorLayout /></ProtectedRoute>}>
            <Route index element={<Today />} />
            <Route path="jobs" element={<AllJobs />} />
            <Route path="calendar" element={<Availability />} />
            <Route path="profile" element={<Profile />} />
            <Route path="job/:id" element={<JobDetail />} />
          </Route>
          <Route path="surveyor/job/:id/survey" element={<ProtectedRoute allow={['surveyor', ...STAFF]}><SurveyForm /></ProtectedRoute>} />
          <Route path="surveyor/job/:id/quote" element={<ProtectedRoute allow={STAFF}><QuoteBuilder /></ProtectedRoute>} />
          <Route path="surveyor/job/:id/quote/:quoteId" element={<ProtectedRoute allow={STAFF}><QuoteBuilder /></ProtectedRoute>} />
          {/* The on-site generator: surveyors build it, the database keeps the prices honest. */}
          <Route path="surveyor/job/:id/quote-v2" element={<ProtectedRoute allow={['surveyor', ...STAFF]}><QuoteV2 /></ProtectedRoute>} />
          <Route path="surveyor/job/:id/quote-v2/:quoteId" element={<ProtectedRoute allow={['surveyor', ...STAFF]}><QuoteV2 /></ProtectedRoute>} />

          <Route path="engineer" element={<ProtectedRoute allow={['engineer']}><EngineerLayout /></ProtectedRoute>}>
            <Route index element={<EngineerToday />} />
            <Route path="jobs" element={<EngineerJobs />} />
            <Route path="profile" element={<EngineerProfile />} />
            <Route path="job/:id" element={<EngineerJobDetail />} />
          </Route>

          <Route path="admin" element={<ProtectedRoute allow={STAFF}><AdminLayout /></ProtectedRoute>}>
            <Route index element={<Dashboard />} />
            <Route path="jobs" element={<AdminJobs />} />
            <Route path="pending" element={<AdminJobs title="Pending Approval" fixedStatus="quote_pending_approval" />} />
            <Route path="sent" element={<AdminJobs title="Sent to Customer" fixedStatus="quote_sent" />} />
            <Route path="job/:id" element={<AdminJobDetail />} />
            <Route path="pipeline" element={<Pipeline />} />
            <Route path="queue" element={<ActionQueue />} />
            <Route path="assistant" element={<Assistant />} />
            <Route path="fees" element={<SurveyFees />} />
            <Route path="guarantees" element={<Guarantees />} />
            <Route path="pay" element={<SurveyorPay />} />
            <Route path="calendar" element={<TeamCalendar />} />
            <Route path="knowledge" element={<Knowledge />} />
            <Route path="instructions" element={<AgentInstructions />} />
            <Route path="pricing" element={<PriceList />} />
            <Route path="users" element={<Users />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<RoleHome />} />
        </Routes>
      </div>
    </PcAuthProvider>
  )
}
