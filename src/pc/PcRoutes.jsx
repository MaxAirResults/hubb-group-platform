import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { PcAuthProvider } from './context/AuthContext'
import ProtectedRoute, { RoleHome } from './components/ProtectedRoute'
import { lazy, Suspense } from 'react'
const SurveyorLayout = lazy(() => import('./pages/surveyor/SurveyorLayout'))
const Today = lazy(() => import('./pages/surveyor/Today'))
const AllJobs = lazy(() => import('./pages/surveyor/AllJobs'))
const Profile = lazy(() => import('./pages/surveyor/Profile'))
const Availability = lazy(() => import('./pages/surveyor/Availability'))
const Prices = lazy(() => import('./pages/surveyor/Prices'))
const MyQuotes = lazy(() => import('./pages/surveyor/MyQuotes'))
const JobDetail = lazy(() => import('./pages/surveyor/JobDetail'))
const SurveyForm = lazy(() => import('./pages/surveyor/survey/SurveyForm'))
const QuoteBuilder = lazy(() => import('./pages/surveyor/quote/QuoteBuilder'))
const QuoteV2 = lazy(() => import('./pages/surveyor/quote/QuoteV2'))
const OrderForm = lazy(() => import('./pages/surveyor/quote/OrderForm'))
const FreeSurveySheet = lazy(() => import('./pages/surveyor/survey/FreeSurveySheet'))
const EngineerLayout = lazy(() => import('./pages/engineer/EngineerLayout'))
const EngineerToday = lazy(() => import('./pages/engineer/EngineerToday'))
const EngineerJobs = lazy(() => import('./pages/engineer/EngineerJobs'))
const EngineerJobDetail = lazy(() => import('./pages/engineer/EngineerJobDetail'))
const EngineerProfile = lazy(() => import('./pages/engineer/EngineerProfile'))

const STAFF = ['admin', 'owner', 'manager']
const ToOffice = () => { const { pathname, search } = useLocation(); return <Navigate to={pathname.replace(/^\/pc\/admin/, '/office/surveys') + search} replace /> }

// The surveys section (formerly the separate survey app), mounted under /pc.
// Light theme, its own layouts, same database and sign-in as the rest.
export default function PcRoutes() {
  return (
    <PcAuthProvider>
      <div className="min-h-full">
        <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-neutral-950"><div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-brand-yellow" /></div>}>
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
        </Suspense>
      </div>
    </PcAuthProvider>
  )
}
