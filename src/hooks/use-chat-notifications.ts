import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { toast } from 'sonner';
import { messagePreview } from '@/lib/chat';
import { auth } from '@/lib/firebase';
import { connectChat, onMessage } from '@/services/chatSocketService';

let chatOnScreen: string | null = null;

/** The chat the person is looking at gives no notifications. */
export const setChatOnScreen = (chatId: string | null) => {
  chatOnScreen = chatId;
  if (chatId) {toast.dismiss(`chat:${chatId}`);}
};

/**
 * Keeps the live connection for chats while somebody is signed in, and shows a
 * short message for every new chat message that is not on the screen.
 */
export const useChatNotifications = () => {
  const navigate = useNavigate();

  useEffect(() => {
    let uid: string | undefined;
    let disconnect: (() => void) | undefined;
    const stopAuth = onAuthStateChanged(auth, (user) => {
      if (user?.uid === uid) {return;}
      disconnect?.();
      uid = user?.uid;
      disconnect = uid ? connectChat() : undefined;
    });
    const stopMessages = onMessage((message) => {
      if (!uid || message.senderId === uid || (message.chatId === chatOnScreen && !document.hidden)) {return;}
      const text = messagePreview(message);
      toast(message.senderName || 'New message', {
        id: `chat:${message.chatId}`,
        description: text.length > 80 ? `${text.slice(0, 80)}…` : text,
        duration: 4000,
        action: { label: 'Open', onClick: () => navigate(`/dashboard/chat?chat=${encodeURIComponent(message.chatId)}`) },
      });
    });
    return () => {
      stopAuth();
      stopMessages();
      disconnect?.();
    };
  }, [navigate]);
};
