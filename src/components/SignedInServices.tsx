import { OfflineBar } from '@/components/OfflineBar';
import { useActivityTracker } from '@/hooks/useActivity';
import { useChatNotifications } from '@/hooks/use-chat-notifications';
import { usePushNotifications } from '@/hooks/use-push-notifications';
import { useUserSync } from '@/hooks/use-user-sync';

/** What runs on every page while somebody is logged in. */
export default function SignedInServices() {
  useActivityTracker();
  useChatNotifications();
  useUserSync();
  usePushNotifications();
  return <OfflineBar />;
}
