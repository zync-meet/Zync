import { useRef } from 'react';

interface Handlers {
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

/** What had the keyboard. An item of a menu is gone after the menu closes, so then it is the button of that menu. */
const openerOf = (element: Element | null) => {
  const menu = element?.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  return menu ? document.getElementById(menu) : element;
};

/** After a window closes, the keyboard is back where it was. Radix does this only for windows with a trigger of their own. */
export const useReturnFocus = ({ onOpenAutoFocus, onCloseAutoFocus }: Handlers) => {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: (event: Event) => {
      opener.current = openerOf(document.activeElement);
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event: Event) => {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented || !(opener.current instanceof HTMLElement) || !opener.current.isConnected) {return;}
      event.preventDefault();
      opener.current.focus();
    },
  };
};
