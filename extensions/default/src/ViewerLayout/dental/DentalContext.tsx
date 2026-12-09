import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { clearDentalSessions, unsavedSessions } from './state';

type DentalContextValue = {
  open: boolean;
  setOpen: (v: boolean) => void;
  undo?: () => void;
  redo?: () => void;
  setHistory: (history: { undo?: () => void; redo?: () => void }) => void;
};
const Context = createContext<DentalContextValue>(null);
export function DentalProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState({});
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsavedSessions.size) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      clearDentalSessions();
    };
  }, []);
  return <Context.Provider value={{ open, setOpen, ...history, setHistory }}>
    {children}
  </Context.Provider>;
}
export const useDental = () => useContext(Context);

/** Keep the general renderer mounted, but exclude its controls from focus/input. */
export function DentalGeneralGuard({ children }) {
  const dental = useDental();
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (element.current) element.current.inert = dental.open;
  }, [dental.open]);
  return <div ref={element} style={{ display: 'contents' }} aria-hidden={dental.open || undefined}>
    {children}
  </div>;
}

export function ToothIcon() {
  return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <path d="M12 4C8 1 3 3 4 8c.5 3 2 3 2 7 0 7 3 6 4 1 .6-3 3.4-3 4 0 1 5 4 6 4-1 0-4 1.5-4 2-7 1-5-4-7-8-4Z" />
  </svg>;
}