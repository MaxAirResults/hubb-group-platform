import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { PcAuthProvider } from './context/AuthContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import SurveyorLayout from './pages/surveyor/SurveyorLayout'
import Today from './pages/surveyor/Today'
import AllJobs from './pages/surveyor/AllJobs'
import Profile from './pages/surveyor/Profile'
import Availability from './pages/surveyor/Availability'
import Prices from './pages/surveyor/Prices'
import MyQuotes from './pages/surveyor/MyQuotes'
import JobDetail from './pages/surveyor/JobDetail'
import SurveyForm from './pages/surveyor/survey/SurveyForm'
import QuoteBuilder from './pages/surveyor/quote/QuoteBuilder'
import QuoteV2 from './pages/surveyor/quote/QuoteV2'
import OrderForm from './pages/surveyor/quote/OrderForm'
import FreeSurveySheet from './pages/surveyor/survey/FreeSurveySheet'
import EngineerLayout from './pages/engineer/EngineerLayout'
import EngineerToday from './pages/engineer/EngineerToday'
import EngineerJobs from './pages/engineer/EngineerJobs'
import EngineerJobDetail from './pages/engineer/EngineerJobDetail'
import EngineerProfile from './pages/engineer/EngineerProfile'

const STAFF = ['admin', 'owner', 'manager']
const ToOffice = () => { const { pathname, search } = useLocation(); return <Navigate to={pathname.replace(/^\/pc\/admin/, '/office/surveys') + search} replace /> }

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
            <Route path="prices" element={<Prices />} />
            <Route path="quotes" element={<MyQuotes />} />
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
          <Route path="surveyor/job/:id/sheet" element={<ProtectedRoute allow={['surveyor', ...STAFF]}><FreeSurveySheet /></ProtectedRoute>} />
          <Route path="surveyor/job/:id/order/:quoteId" element={<ProtectedRoute allow={['surveyor', ...STAFF]}><OrderForm /></ProtectedRoute>} />

          <Route path="engineer" element={<ProtectedRoute allow={['engineer']}><EngineerLayout /></ProtectedRoute>}>
            <Route index element={<EngineerToday />} />
            <Route path="jobs" element={<EngineerJobs />} />
            <Route path="profile" element={<EngineerProfile />} />
            <Route path="job/:id" element={<EngineerJobDetail />} />
          </Route>

          {/* The old admin section now lives inside the group office frame. */}
          <Route path="admin/*" element={<ToOffice />} />
          <Route path="*" element={<RoleHome />} />
        </Routes>
      </div>
    </PcAuthProvider>
  )
}
