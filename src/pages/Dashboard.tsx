import { useIsMobile } from "@/hooks/use-mobile";
import { lazyView } from "@/lib/lazy-view";

const DesktopView = lazyView(() => import("@/components/views/DesktopView"));
const MobileView = lazyView(() => import("@/components/views/MobileView"));

const Dashboard = () => {
  const isMobile = useIsMobile();

  if (isMobile) {
    return <MobileView />;
  }

  return <DesktopView />;
};

export default Dashboard;
