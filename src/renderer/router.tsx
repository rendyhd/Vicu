import {
  createRouter,
  createRootRoute,
  createRoute,
  createHashHistory,
  lazyRouteComponent,
} from '@tanstack/react-router'
import { AppShell } from '@/components/layout/AppShell'
import { InboxView } from '@/views/InboxView'
import { TodayView } from '@/views/TodayView'
import { UpcomingView } from '@/views/UpcomingView'
import { AnytimeView } from '@/views/AnytimeView'
import { LogbookView } from '@/views/LogbookView'
import { ProjectView } from '@/views/ProjectView'
import { TagView } from '@/views/TagView'
import { CustomListView } from '@/views/CustomListView'
import { SearchView } from '@/views/SearchView'
import { pageTransitionTypes, trackInput } from '@/lib/navigation-motion'

// Routines, Review, the guided sessions and Settings are used now and then and are their own chunks, loaded when first
// opened, so the main chunk holds what every session needs.
const rootRoute = createRootRoute({
  component: AppShell,
})

// Index route redirects to inbox
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: InboxView,
})

const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/inbox',
  component: InboxView,
})

const todayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/today',
  component: TodayView,
})

const upcomingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/upcoming',
  component: UpcomingView,
})

const routinesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/routines',
  component: lazyRouteComponent(() => import('@/views/RoutinesView'), 'RoutinesView'),
})

const anytimeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/anytime',
  component: AnytimeView,
})

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/review',
  component: lazyRouteComponent(() => import('@/views/ReviewView'), 'ReviewView'),
})

// Guided organizing (cross-app semantics 14): a session on its own page, and the weekly review.
const guidedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/guided/$session',
  component: lazyRouteComponent(() => import('@/views/GuidedView'), 'GuidedView'),
  validateSearch: (search: Record<string, unknown>): { from?: 'weekly' } => (search.from === 'weekly' ? { from: 'weekly' } : {}),
})

const weeklyReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/weekly-review',
  component: lazyRouteComponent(() => import('@/views/WeeklyReviewView'), 'WeeklyReviewView'),
})

// The Plan screen (contract 16): its own chunk, only opened with the planner on.
const planRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/plan',
  component: lazyRouteComponent(() => import('@/views/PlanView'), 'PlanView'),
})

const logbookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/logbook',
  component: LogbookView,
})

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/project/$projectId',
  component: ProjectView,
})

const tagRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tag/$labelId',
  component: TagView,
})

const customListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/list/$listId',
  component: CustomListView,
})

const taskLinkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/task/$taskId',
  component: lazyRouteComponent(() => import('@/views/TaskLinkView'), 'TaskLinkView'),
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: lazyRouteComponent(() => import('@/views/SettingsView'), 'SettingsView'),
  // `section=calendars` opens Pro at the Plan settings' calendars (the Plan gear's Manage).
  // `section=pro` opens the Pro tab (the palette's Pro settings); `section=assistant` the Assistant
  // tab (the notes screen, when no model reads pictures).
  validateSearch: (search: Record<string, unknown>): { section?: 'calendars' | 'pro' | 'assistant' } =>
    search.section === 'calendars' ? { section: 'calendars' } : search.section === 'pro' ? { section: 'pro' } : search.section === 'assistant' ? { section: 'assistant' } : {},
})

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/search',
  component: SearchView,
  validateSearch: (search: Record<string, unknown>) => ({
    q: (search.q as string) || '',
  }),
})

// Pro (cross-app semantics 21): every page its own chunk, so Pro adds nothing to the first chunk.
const flaggedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/flagged',
  component: lazyRouteComponent(() => import('@/views/pro/FlaggedView'), 'FlaggedView'),
})

const waitingOnRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/waiting-on',
  component: lazyRouteComponent(() => import('@/views/pro/WaitingOnView'), 'WaitingOnView'),
})

const peopleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/people',
  component: lazyRouteComponent(() => import('@/views/pro/PeopleView'), 'PeopleView'),
})

const personRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/person/$labelId',
  component: lazyRouteComponent(() => import('@/views/pro/PersonView'), 'PersonView'),
})

const meetingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/meeting/$meetingId',
  component: lazyRouteComponent(() => import('@/views/pro/MeetingView'), 'MeetingView'),
})

const groupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/group/$labelId',
  component: lazyRouteComponent(() => import('@/views/pro/GroupView'), 'GroupView'),
})

const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/session/$meetingId/$kind',
  component: lazyRouteComponent(() => import('@/views/pro/SessionView'), 'SessionView'),
})

const projectPlanRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/project-plan/$projectId',
  component: lazyRouteComponent(() => import('@/views/pro/ProjectPlanView'), 'ProjectPlanView'),
})

const portfolioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/portfolio',
  component: lazyRouteComponent(() => import('@/views/pro/PortfolioView'), 'PortfolioView'),
})

const sponsorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sponsor',
  component: lazyRouteComponent(() => import('@/views/pro/SponsorView'), 'SponsorView'),
})

const standardWorkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/standard-work',
  component: lazyRouteComponent(() => import('@/views/pro/StandardWorkView'), 'StandardWorkView'),
})

const leadershipMeetingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/leadership-meeting/$meetingId',
  component: lazyRouteComponent(() => import('@/views/pro/LeadershipMeetingView'), 'LeadershipMeetingView'),
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  inboxRoute,
  todayRoute,
  routinesRoute,
  upcomingRoute,
  anytimeRoute,
  reviewRoute,
  guidedRoute,
  weeklyReviewRoute,
  planRoute,
  logbookRoute,
  projectRoute,
  tagRoute,
  customListRoute,
  taskLinkRoute,
  settingsRoute,
  searchRoute,
  flaggedRoute,
  waitingOnRoute,
  peopleRoute,
  personRoute,
  meetingRoute,
  groupRoute,
  sessionRoute,
  projectPlanRoute,
  portfolioRoute,
  sponsorRoute,
  standardWorkRoute,
  leadershipMeetingRoute,
])

// Use hash history for Electron compatibility (file:// URLs don't support browser history)
const hashHistory = createHashHistory()

// Changing view by pointer cross-fades the content region (card 4.6, assets/index.css); by keyboard it is instant.
trackInput(window)

export const router = createRouter({
  routeTree,
  history: hashHistory,
  defaultPreload: 'intent',
  defaultViewTransition: {
    types: ({ fromLocation, pathChanged }) => pageTransitionTypes({ hasFrom: !!fromLocation, pathChanged }),
  },
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
