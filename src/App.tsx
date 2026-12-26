import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { queryPersister } from "./lib/query-persister";
import { queryClient } from "./lib/query-client";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useParams } from "react-router-dom";
import { ThemeProvider } from "@/components/ThemeProvider";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { Suspense, useEffect, useState, type ComponentType } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { lazyView } from "@/lib/lazy-view";
import { ConfirmProvider } from "@/hooks/use-confirm";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RequireLogin } from "@/components/auth/RequireLogin";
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

/** Chat, offline changes and so on are loaded only for people who are logged in. */
const WhenSignedIn = () => {
  const [signedIn, setSignedIn] = useState(false);
  const [Services, setServices] = useState<ComponentType | null>(null);
  useEffect(() => onAuthStateChanged(auth, (user) => setSignedIn(Boolean(user))), []);
  useEffect(() => {
    if (!signedIn) { return; }
    import("@/components/SignedInServices")
      .then(({ default: loaded }) => setServices(() => loaded))
      .catch((error) => console.warn("Live updates could not be started:", error));
  }, [signedIn]);
  return signedIn && Services ? <Services /> : null;
};

const AppContent = () => {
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
      <WhenSignedIn />
      <MotionConfig reducedMotion="user">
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
      </MotionConfig>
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
