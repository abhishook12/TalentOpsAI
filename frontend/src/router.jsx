import { createRouter, createRoute, createRootRoute, Navigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'

// Import AppShell directly as the root component
import AppShell from './App.jsx'

const rootRoute = createRootRoute({
  component: AppShell,
})

import AdminRoute from './components/AdminRoute'
const adminLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'adminLayout',
  component: AdminRoute,
})

// Lazy load pages
const lazyComponent = (importFn) => {
  const LazyComp = lazy(importFn)
  return function Wrapper() {
    return (
      <Suspense fallback={
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ height: 28, width: 200, background: 'var(--border)', borderRadius: 4, animation: 'ccPulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
             <div style={{ height: 180, background: 'rgba(33, 37, 41, 0.3)', borderRadius: 6, animation: 'ccPulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite' }} />
             <div style={{ height: 180, background: 'rgba(33, 37, 41, 0.3)', borderRadius: 6, animation: 'ccPulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite' }} />
             <div style={{ height: 180, background: 'rgba(33, 37, 41, 0.3)', borderRadius: 6, animation: 'ccPulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite' }} />
          </div>
        </div>
      }>
        <LazyComp />
      </Suspense>
    )
  }
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: lazyComponent(() => import('./pages/Dashboard')),
})

const recruitersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/recruiters',
  component: lazyComponent(() => import('./pages/Recruiters')),
})

const candidatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/candidates',
  component: lazyComponent(() => import('./pages/Recruiters')),
})

const candidateProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/candidates/$id',
  component: lazyComponent(() => import('./pages/CandidateProfile')),
})

const candidateProfileQueryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/candidate-profile',
  component: lazyComponent(() => import('./pages/CandidateProfile')),
})

const recruiterProfileDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/recruiters/$id',
  component: lazyComponent(() => import('./pages/CandidateProfile')),
})

const analyticsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/analytics',
  component: lazyComponent(() => import('./pages/Analytics')),
})

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  component: lazyComponent(() => import('./pages/Search')),
})

const directoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/directory',
  component: lazyComponent(() => import('./pages/Directory')),
})

const statesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/states',
  component: lazyComponent(() => import('./pages/Directory')),
})

const companiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/companies',
  component: lazyComponent(() => import('./pages/Directory')),
})

const adminRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin',
  component: lazyComponent(() => import('./pages/AdminTerminal')),
})

const activityRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/activity',
  component: lazyComponent(() => import('./pages/ActivityLog')),
})

const reviewQueueRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/review-queue',
  component: lazyComponent(() => import('./pages/admin/ReviewQueue')),
})

const sentinelRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/sentinel',
  component: lazyComponent(() => import('./pages/admin/DataQualityCenter')),
})

const intelligenceCenterRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/intelligence-center',
  component: lazyComponent(() => import('./pages/DatabaseIntelligenceCenter')),
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: lazyComponent(() => import('./pages/Settings')),
})

const extensionHubRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/extension',
  component: lazyComponent(() => import('./pages/ExtensionHub')),
})

const extensionHubAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/extension-hub',
  component: lazyComponent(() => import('./pages/ExtensionHub')),
})

const downloadScoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/download-scout',
  component: lazyComponent(() => import('./pages/DownloadScout')),
})


const profileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/profile',
  component: lazyComponent(() => import('./pages/Profile')),
})


const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search) => ({
    redirect: search.redirect || '/',
  }),
  component: lazyComponent(() => import('./pages/auth/Login')),
})

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  component: lazyComponent(() => import('./pages/auth/Register')),
})

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: lazyComponent(() => import('./pages/auth/ForgotPassword')),
})

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: lazyComponent(() => import('./pages/auth/ResetPassword')),
})

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  component: lazyComponent(() => import('./pages/auth/VerifyEmail')),
})

const visitorAnalyticsRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/visitor-analytics',
  component: lazyComponent(() => import('./pages/admin/VisitorAnalytics')),
})

const userManagementRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/users',
  component: lazyComponent(() => import('./pages/admin/UserManagement')),
})

const adminSettingsRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/settings',
  component: lazyComponent(() => import('./pages/admin/AdminSettings')),
})

const auditLogsRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/audit-logs',
  component: lazyComponent(() => import('./pages/admin/AuditLogs')),
})

const backgroundJobsRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/jobs',
  component: lazyComponent(() => import('./pages/admin/BackgroundJobs')),
})

const systemHealthRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/health',
  component: lazyComponent(() => import('./pages/admin/SystemHealth')),
})

const trustedDevicesRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/devices',
  component: lazyComponent(() => import('./pages/admin/TrustedDevices')),
})

const extensionReportRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/extension',
  component: () => <Navigate to="/admin/scout-contributors" replace />,
})

const stagingPipelineRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/staging',
  component: lazyComponent(() => import('./pages/StagingPipeline')),
})

const scoutContributorsAdminRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/scout-contributors',
  component: lazyComponent(() => import('./pages/ScoutContributors')),
})

const webHarvestAdminRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/web-harvest',
  component: lazyComponent(() => import('./pages/admin/WebHarvestAdmin')),
})

const teamsHarvestAdminRoute = createRoute({
  getParentRoute: () => adminLayoutRoute,
  path: '/admin/teams-harvest',
  component: lazyComponent(() => import('./pages/admin/TeamsHarvestAdmin')),
})

const scoutContributorsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scout/contributors',
  component: lazyComponent(() => import('./pages/ScoutContributors')),
})


const campaignsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/campaigns',
  component: lazyComponent(() => import('./pages/Campaigns')),
})

const testCampaignsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/test-campaigns',
  component: lazyComponent(() => import('./pages/Campaigns')),
})

const mailIntelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mailintel',
  component: lazyComponent(() => import('./pages/MailIntelDashboard')),
})

const mcpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mcp',
  component: function MCPPage() {
    return (
      <div style={{ maxWidth: 820, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="sylva-phead">
          <div>
            <h1 className="sylva-phead__title">Model Context Protocol (MCP) Gateway</h1>
            <p className="sylva-phead__sub">Standardized JSON-RPC 2.0 interface for AI assistants and edge telemetry tools.</p>
          </div>
        </div>
        <section className="sylva-card">
          <div className="sylva-eyebrow" style={{ padding: '0 0 8px' }}>Registered Tools</div>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5, color: 'var(--text)' }}>
            <li><strong>echo</strong> — Diagnostic roundtrip test tool.</li>
            <li><strong>list_recruiters</strong> — Query talent intelligence database with parameter filters.</li>
          </ul>
        </section>
        <section className="sylva-card">
          <div className="sylva-eyebrow" style={{ padding: '0 0 8px' }}>Endpoint Details</div>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Protocol: <code style={{ fontFamily: 'var(--mono)' }}>mcp-jsonrpc-2.0</code> | Methods:{' '}
            <code style={{ fontFamily: 'var(--mono)' }}>tools/list</code>, <code style={{ fontFamily: 'var(--mono)' }}>tools/call</code>
          </p>
        </section>
      </div>
    )
  },
})

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '*',
  component: function NotFound() {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: 14, color: 'var(--muted)' }}>
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 72, fontWeight: 700, color: 'var(--text)', lineHeight: 1 }}>404</div>
        <p style={{ fontSize: 15, margin: 0 }}>This page doesn&apos;t exist.</p>
        <a href="/" className="sylva-btn sylva-btn--primary" style={{ textDecoration: 'none', marginTop: 6 }}>Return to Dashboard</a>
      </div>
    )
  },
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  registerRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  verifyEmailRoute,
  recruitersRoute,
  candidatesRoute,
  candidateProfileRoute,
  candidateProfileQueryRoute,
  recruiterProfileDetailRoute,
  analyticsRoute,
  searchRoute,
  directoryRoute,
  statesRoute,
  companiesRoute,
  campaignsRoute,
  testCampaignsRoute,
  mailIntelRoute,
  profileRoute,
  settingsRoute,
  extensionHubRoute,
  extensionHubAliasRoute,
  downloadScoutRoute,
  scoutContributorsRoute,
  mcpRoute,
  adminLayoutRoute.addChildren([
    adminRoute,
    activityRoute,
    reviewQueueRoute,
    sentinelRoute,
    visitorAnalyticsRoute,
    userManagementRoute,
    adminSettingsRoute,
    systemHealthRoute,
    backgroundJobsRoute,
    auditLogsRoute,
    trustedDevicesRoute,
    intelligenceCenterRoute,
    extensionReportRoute,
    stagingPipelineRoute,
    scoutContributorsAdminRoute,
    webHarvestAdminRoute,
    teamsHarvestAdminRoute,
  ]),
  notFoundRoute
])

export const router = createRouter({ routeTree, defaultPreload: 'intent', defaultPreloadDelay: 200 })




