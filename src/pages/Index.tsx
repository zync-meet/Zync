import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import Navbar from "@/components/layout/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import FeaturesSection from "@/components/landing/FeaturesSection";
import MobileAppSection from "@/components/landing/MobileAppSection";
import CTASection from "@/components/landing/CTASection";
import Footer from "@/components/landing/Footer";

const Index = () => {
  const navigate = useNavigate();

  // Somebody who is logged in wants the app, not the page about it.
  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (user) { navigate("/dashboard", { replace: true }); }
  }), [navigate]);

  return (
    <div className="min-h-screen bg-background relative selection:bg-primary/10 flex flex-col">
      <Navbar />
      <main>
        <HeroSection />
        <FeaturesSection />
        <MobileAppSection />
        <CTASection />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
