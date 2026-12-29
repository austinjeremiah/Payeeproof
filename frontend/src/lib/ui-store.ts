import { create } from 'zustand';
/** Shell-level overlays that any page can open. */
export const useUi = create<{
  demoOpen: boolean; setDemoOpen: (v: boolean) => void;
  whatIsOpen: boolean; setWhatIsOpen: (v: boolean) => void;
  /** The copilot pane. Docked rather than modal: it is read beside a page, not instead of one. */
  copilotOpen: boolean; setCopilotOpen: (v: boolean) => void;
}>((set) => ({
  demoOpen: false, setDemoOpen: (demoOpen) => set({ demoOpen }),
  whatIsOpen: false, setWhatIsOpen: (whatIsOpen) => set({ whatIsOpen }),
  copilotOpen: false, setCopilotOpen: (copilotOpen) => set({ copilotOpen }),
}));
