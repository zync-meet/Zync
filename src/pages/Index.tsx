import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { motion, AnimatePresence } from "framer-motion";
import Navbar from "@/components/layout/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import FeaturesSection from "@/components/landing/FeaturesSection";
import MobileAppSection from "@/components/landing/MobileAppSection";
import CTASection from "@/components/landing/CTASection";
import Footer from "@/components/landing/Footer";

const Index = () => {
  const navigate = useNavigate();

  // What: Automatically redirect authenticated users to the dashboard so they don't land on marketing page.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        navigate('/dashboard', { replace: true });
      }
    });
    return () => unsubscribe();
  }, [navigate]);

  // What: State to manage the initialization phases ("loading", "snapping", "done").
  // Why: Gives us fine-grained control over the loading animation sequence.
  const [phase, setPhase] = useState<"loading" | "snapping" | "done">("loading");

  // What: Effect hook that runs once on component mount to trigger phase transitions.
  // Why: We need to transition from "loading" to "snapping", then finally to "done" using timed intervals to orchestrate the animation.
  useEffect(() => {
    // What: First timer transitions state to "snapping" after 1200ms.
    // Why: Creates a brief delay before the initial animation snap effect begins.
    const timer1 = setTimeout(() => {
      setPhase("snapping");
    }, 1200);

    // What: Second timer completes the loading sequence by setting state to "done" after 1500ms.
    // Why: Ensures the snapping animation has time to run before we reveal the main page content.
    const timer2 = setTimeout(() => {
      setPhase("done");
    }, 1500);

    // What: Cleanup function for our timeouts.
    // Why: If the component unmounts before timeouts fire, clearing them prevents memory leaks and state updates on unmounted components.
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, []);

  return (
    <div className="min-h-screen bg-background relative selection:bg-primary/10">
      <AnimatePresence mode="wait">
        {phase !== "done" ? (
          <motion.div
            key="loader"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-background"
            exit={{ opacity: 0, transition: { duration: 0.3, ease: "easeInOut" } }}
          >
            <motion.div
              initial={{ opacity: 0.5, scale: 1, filter: "blur(0px)" }}
              animate={
                phase === "loading" 
                  ? { opacity: [0.5, 0.9, 0.5] } 
                  : { scale: 0.95, opacity: 0, filter: "blur(8px)" }
              }
              transition={
                phase === "loading"
                  ? { duration: 1.5, repeat: Infinity, ease: "easeInOut" }
                  : { type: "spring", stiffness: 400, damping: 25, opacity: { duration: 0.2 }, filter: { duration: 0.2 } }
              }
              className={`text-2xl sm:text-3xl font-semibold tracking-tight transition-colors duration-150 ${
                phase === "loading" ? "text-muted-foreground" : "text-foreground"
              }`}
            >
              Zync
            </motion.div>
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.25, 1, 0.5, 1] }}
            className="min-h-screen flex flex-col"
          >
            <Navbar />
            <main>
              <HeroSection />
              <FeaturesSection />
              <MobileAppSection />
              <CTASection />
            </main>
            <Footer />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Index;
