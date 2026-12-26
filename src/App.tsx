import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { queryPersister } from "./lib/query-persister";
import { queryClient } from "./lib/query-client";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useParams } from "react-router-dom";
import { ThemeProvider } from "@/components/ThemeProvider";
import { motion, AnimatePresence } from "framer-motion";
import { Suspense } from "react";
import { lazyView } from "@/lib/lazy-view";
import { ConfirmProvider } from "@/hooks/use-confirm";
import { useActivityTracker } from "./hooks/useActivity";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { OfflineBar } from "@/components/OfflineBar";
import { RequireLogin } from "@/components/auth/RequireLogin";
import { useChatNotifications } from "./hooks/use-chat-notifications";
import { useUserSync } from "./hooks/use-user-sync";
import { useSyncData } from "./hooks/useSyncData";
import { usePushNotifications } from "./hooks/use-push-notifications";
import { WakeUpService } from "@/components/WakeUpService";

const Index = lazyView(() => import("./pages/Index"));
const Login = lazyView(() => import("./pages/Login"));
const Signup = lazyView(() => import("./pages/Signup"));
const NotFound = lazyView(() => import("./pages/NotFound"));
const Dashboard = lazyView(() => import("./pages/Dashboard"));
const PrivacyPolicy = lazyView(() => import("./pages/PrivacyPolicy"));
const Privacy = lazyView(() => import("./pages/Privacy"));
const Terms = lazyView(() => import("./pages/Terms"));
const WelcomeToZync = lazyView(() => import("./pages/WelcomeToZync"));

/** What comes after /dashboard/ in the address of each page. */
const DASHBOARD_PAGES = [
  '', 'workspace', 'workspace/project/:id', 'workspace/project/:id/architecture', 'projects', 'calendar', 'design', 'tasks',
  'notes', 'files', 'activity', 'people', 'meet', 'settings', 'chat',
];

const AppContent = () => {
  useActivityTracker();
  useChatNotifications();
  useUserSync();
  useSyncData();
  usePushNotifications();
  const location = useLocation();

  const getPageKey = (pathname: string) => {
    if (pathname.startsWith('/dashboard')) {
      return 'dashboard-layout';
    }
    return pathname;
  };

  return (
    <>
      <WakeUpService />
      <OfflineBar />
      <AnimatePresence mode="wait">
        <motion.div
          key={getPageKey(location.pathname)}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="h-full w-full"
        >
          <ErrorBoundary where="page" page={location.pathname} fullScreen>
          <Suspense fallback={<div className="min-h-screen w-full bg-background" />}>
            <Routes location={location}>
              <Route path="/" element={<Index />} />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/welcome" element={<RequireLogin><WelcomeToZync /></RequireLogin>} />
              {DASHBOARD_PAGES.map((page) => (
                <Route key={page} path={`/dashboard/${page}`} element={<RequireLogin><Dashboard /></RequireLogin>} />
              ))}
              {/* Old addresses, still used by saved links and notifications. */}
              <Route path="/new-project" element={<Navigate to="/dashboard/workspace?action=create_project" replace />} />
              <Route path="/dashboard/new-project" element={<Navigate to="/dashboard/workspace?action=create_project" replace />} />
              <Route path="/projects/:id" element={<OldProjectLink />} />

              <Route path="/privacy-policy" element={<PrivacyPolicy />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          </ErrorBoundary>
        </motion.div>
      </AnimatePresence>
    </>
  );
};

/** /projects/<id> was the address of a project before. */
const OldProjectLink = () => <Navigate to={`/dashboard/workspace/project/${useParams().id}${useLocation().search}`} replace />;

const App = () => (
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={{
      persister: queryPersister,
      maxAge: 1000 * 60 * 60 * 24 * 7,
      // Data stays kept when asking for it again failed: without internet it is all there is.
      dehydrateOptions: { shouldDehydrateQuery: (query) => query.state.data !== undefined && !query.meta?.onlyInMemory },
    }}
    // What was kept from the last visit is only a first picture. Every page asks the server again.
    onSuccess={() => {
      queryClient.invalidateQueries({ refetchType: 'none' });
    }}
  >
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <ConfirmProvider>
        <TooltipProvider>
        <Sonner />
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
        </TooltipProvider>
      </ConfirmProvider>
    </ThemeProvider>
  </PersistQueryClientProvider>
);

export default App;
