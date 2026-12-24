import algihazLogo from '@/assets/algihaz-logo.png';
import { useEffect, useState, type FormEvent } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import {
  getGetCurrentUserQueryKey, setAuthTokenGetter, useGetCurrentUser, useLogin, useGetAuthConfiguration,
  type AuthResponse,
  getGetAuthConfigurationQueryKey,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Toaster } from '@/components/ui/toaster';
import { WorkflowConfirmationHost } from '@/components/workflow-confirmation';
import { TooltipProvider } from '@/components/ui/tooltip';
import { userFacingApiError } from '@/lib/api-error';
import { LandingPage } from '@/pages/landing';
import { SyncPage } from '@/pages/landing/sync';
import { ExecutivePage } from '@/pages/executive';
import { NotificationsPage } from '@/pages/notifications';
import NotFound from '@/pages/not-found';
import { QaqcRoutes } from './pages/qaqc';
import { LessonsRoutes } from './pages/lessons';
import { AuditRoutes } from './pages/audit';
import { AdminRoutes } from './pages/settings';
import { MasterDataRoutes } from './pages/master-data';
import { FeedbackPage } from './pages/feedback';
import { DateFormatProvider } from '@/components/date-format-provider';
import { DronaSignIn } from '@/components/drona-sign-in';

const queryClient = new QueryClient();
setAuthTokenGetter(() => typeof window === 'undefined' ? null : localStorage.getItem('qms360_token'));

function LoginPage() {
  const [, setLocation] = useLocation();
  const login = useLogin();
  const authConfig = useGetAuthConfiguration({ query: {
    queryKey: getGetAuthConfigurationQueryKey(), staleTime: 0, retry: false,
  } });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const acceptSession = (session: AuthResponse) => {
    localStorage.setItem('qms360_token', session.token);
    queryClient.clear();
    queryClient.setQueryData(getGetCurrentUserQueryKey(), session.user);
    setLocation('/');
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    login.mutate({ data: { email, password } }, {
      onSuccess: acceptSession,
      onError: loginError => {
        const details = userFacingApiError(loginError, 'Sign-in could not be completed.');
        setError(details.technicalCode === 'HTTP 401'
          ? 'Email or password is incorrect. Please try again.'
          : `${details.message} (${details.technicalCode})`);
      },
    });
  };
  return <div className="grid min-h-dvh lg:grid-cols-[1.05fr_.95fr]">
    <section className="hidden flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
      <div className="flex items-center gap-3 text-xl font-bold"><span className="rounded-xl bg-white p-2"><img src={algihazLogo} alt="Algihaz Holding" className="h-12 w-auto" /></span>QMS360</div>
      <div><p className="text-xs font-bold uppercase tracking-[.2em] text-sidebar-primary">Algihaz Holding</p><h1 className="mt-5 max-w-xl text-5xl font-bold leading-tight">One quality system.<br />Three specialist applications.</h1><p className="mt-6 max-w-lg text-sm leading-6 text-sidebar-foreground/70">Connected quality governance, organizational learning, and audit assurance.</p></div>
      <p className="flex items-center gap-2 text-xs text-sidebar-foreground/60"><LockKeyhole className="h-4 w-4 text-sidebar-primary" />Secure enterprise access</p>
    </section>
    <section className="flex items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-lg">
        <p className="text-xs font-bold uppercase tracking-widest text-accent">Welcome to QMS360</p>
        <h2 className="mt-3 text-3xl font-bold">{authConfig.data?.mode === 'drona' ? 'Continue from Drona' : 'Sign in'}</h2>
        {authConfig.data?.localLoginAllowed && <p className="mt-2 text-sm text-muted-foreground">Sign in with your QMS360 account.</p>}
        {error && <div className="mt-5 rounded-lg bg-destructive p-3 text-sm text-destructive-foreground">{error}</div>}
        {authConfig.isLoading && <p className="mt-6 text-sm text-muted-foreground" role="status">Loading sign-in configuration…</p>}
        {authConfig.isError && <div className="mt-6 space-y-3" role="alert"><p className="text-sm text-destructive">Unable to load sign-in configuration. No sign-in method has been selected.</p><Button variant="outline" onClick={() => void authConfig.refetch()}>Retry</Button></div>}
        {authConfig.data?.mode === 'drona' && <DronaSignIn config={authConfig.data} onSession={acceptSession} />}
        {authConfig.data?.mode === 'disabled' && <p className="mt-6 text-sm text-destructive" role="alert">Sign-in is unavailable because the authentication configuration is invalid. Contact your administrator.</p>}
        {authConfig.data?.localLoginAllowed && <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" /></div>
          <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" type="password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" /></div>
          <Button className="w-full" type="submit" disabled={login.isPending}>{login.isPending ? 'Signing in…' : 'Sign in'}</Button>
        </form>}
      </div>
    </section>
  </div>;
}

function AuthenticatedRouter() {
  const [location, setLocation] = useLocation();
  const token = typeof window === 'undefined' ? null : localStorage.getItem('qms360_token');
  const isLogin = location === '/login';
  const session = useGetCurrentUser({ query: { enabled: Boolean(token) && !isLogin, queryKey: getGetCurrentUserQueryKey() } });
  useEffect(() => {
    if (!isLogin && (!token || session.isError)) {
      if (session.isError) localStorage.removeItem('qms360_token');
      setLocation('/login');
    }
    // A stored token alone is not a valid session. Do not bounce /login back
    // into an invalid/stale token loop; successful sign-in navigates explicitly.
  }, [isLogin, token, session.isError, setLocation]);
  if (isLogin) return <LoginPage />;
  if (!token || session.isLoading || !session.data) return <div className="flex min-h-dvh items-center justify-center bg-background"><div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>;
  const isAdmin = ['Super Admin', 'Org Admin'].includes(session.data.platformRole ?? '')
    || (session.data.workspaceRoles?.some((role) => /\b(admin|administrator)\b/i.test(role)) ?? false);
  return <DateFormatProvider userId={session.data.id} organization={session.data.organizationName ?? ''}><AppShell user={session.data}><ErrorBoundary resetKey={location}><Switch>
    <Route path="/" component={LandingPage} />
    <Route path="/executive" component={ExecutivePage} />
    <Route path="/sync" component={SyncPage} />
    <Route path="/notifications" component={NotificationsPage} />
    <Route path="/qaqc/settings/historical-balances"><QaqcRoutes /></Route>
    <Route path="/qaqc/settings/daily-historical-balances"><QaqcRoutes /></Route>
    <Route path="/qaqc"><QaqcRoutes /></Route><Route path="/qaqc/:rest*"><QaqcRoutes /></Route><Route path="/qaqc/metrics/new"><QaqcRoutes /></Route><Route path="/qaqc/metrics/reports/:id"><QaqcRoutes /></Route><Route path="/qaqc/monthly/new"><QaqcRoutes /></Route><Route path="/qaqc/monthly/:id"><QaqcRoutes /></Route><Route path="/qaqc/daily/new"><QaqcRoutes /></Route><Route path="/qaqc/daily/:id"><QaqcRoutes /></Route><Route path="/qaqc/csat/new"><QaqcRoutes /></Route><Route path="/qaqc/csat/:id"><QaqcRoutes /></Route><Route path="/qaqc/briefs/:id"><QaqcRoutes /></Route>
    <Route path="/lessons"><LessonsRoutes /></Route><Route path="/lessons/:rest*"><LessonsRoutes /></Route>
    <Route path="/audit/plans/:id"><AuditRoutes /></Route>
    <Route path="/audit/audits/:id/report"><AuditRoutes /></Route>
    <Route path="/audit/audits/:id"><AuditRoutes /></Route>
    <Route path="/audit/schedules/:parentId"><AuditRoutes /></Route>
    <Route path="/audit/cars/:id"><AuditRoutes /></Route>
    <Route path="/audit"><AuditRoutes /></Route><Route path="/audit/:rest*"><AuditRoutes /></Route>
    <Route path="/cockpit/project-master/:projectId/additional-data">{isAdmin ? <AdminRoutes /> : <NotFound />}</Route>
    <Route path="/cockpit">{isAdmin ? <AdminRoutes /> : <NotFound />}</Route><Route path="/cockpit/:rest*">{isAdmin ? <AdminRoutes /> : <NotFound />}</Route>
    <Route path="/settings/:app/:tab">{isAdmin ? <AdminRoutes /> : <NotFound />}</Route><Route path="/settings/:rest*">{isAdmin ? <AdminRoutes /> : <NotFound />}</Route>
    <Route path="/master-data"><MasterDataRoutes /></Route>
    <Route path="/feedback" component={FeedbackPage} />
    <Route component={NotFound} />
  </Switch></ErrorBoundary></AppShell></DateFormatProvider>;
}

export default function App() {
  const dronaBuild = import.meta.env.MODE === 'drona';
  // Path-based routing + an absolute BASE_PATH (e.g. "/qms360/1.0.11") for
  // the web build -- this is what 1.0.6 (last confirmed-working version)
  // shipped, and it only works when BASE_PATH is the real absolute deploy
  // path, not a relative "./": wouter strips `base` off location.pathname
  // to match routes, so a relative value there breaks matching.
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter hook={dronaBuild ? useHashLocation : undefined} base={dronaBuild ? '' : import.meta.env.BASE_URL.replace(/\/$/, '')}><AuthenticatedRouter /><WorkflowConfirmationHost /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}
