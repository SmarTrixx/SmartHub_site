import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';

// Lazy-load every page so each route is a separate JS chunk.
// The browser only downloads the code for the page the user actually visits.
const Home                  = lazy(() => import('../pages/Home'));
const Services              = lazy(() => import('../pages/Services'));
const Portfolio             = lazy(() => import('../pages/Portfolio'));
const ProjectDetail         = lazy(() => import('../pages/ProjectDetail'));
const Contact               = lazy(() => import('../pages/Contact'));
const ProjectRequest        = lazy(() => import('../pages/ProjectRequest'));
const About                 = lazy(() => import('../pages/About'));
const Privacy               = lazy(() => import('../pages/Privacy'));
const Terms                 = lazy(() => import('../pages/Terms'));
const AdminLogin            = lazy(() => import('../pages/AdminLogin'));
const AdminDashboardHome    = lazy(() => import('../pages/AdminDashboardHome'));
const AdminProjects         = lazy(() => import('../pages/AdminProjects'));
const AdminProfile          = lazy(() => import('../pages/AdminProfile'));
const AdminServices         = lazy(() => import('../pages/AdminServices'));
const AdminServiceRequests  = lazy(() => import('../pages/AdminServiceRequests'));
const AdminSettings         = lazy(() => import('../pages/AdminSettings'));

const PageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
    <div style={{ width: 36, height: 36, border: '3px solid #e5e7eb', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
  </div>
);

const AppRoutes = () => (
  <Suspense fallback={<PageLoader />}>
    <Routes>
      {/* Public */}
      <Route path="/"                    element={<Home />} />
      <Route path="/services"            element={<Services />} />
      <Route path="/portfolio"           element={<Portfolio />} />
      <Route path="/portfolio/:projectId" element={<ProjectDetail />} />
      <Route path="/contact"             element={<Contact />} />
      <Route path="/project-request"     element={<ProjectRequest />} />
      <Route path="/about"               element={<About />} />
      <Route path="/privacy"             element={<Privacy />} />
      <Route path="/terms"               element={<Terms />} />

      {/* Admin */}
      <Route path="/admin/login"            element={<AdminLogin />} />
      <Route path="/admin/dashboard"        element={<AdminDashboardHome />} />
      <Route path="/admin/projects"         element={<AdminProjects />} />
      <Route path="/admin/profile"          element={<AdminProfile />} />
      <Route path="/admin/services"         element={<AdminServices />} />
      <Route path="/admin/service-requests" element={<AdminServiceRequests />} />
      <Route path="/admin/settings"         element={<AdminSettings />} />
    </Routes>
  </Suspense>
);

export default AppRoutes;
