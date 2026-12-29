import { create } from 'zustand';
/** Shell-level overlays that any page can open. */
export const useUi = create<{ demoOpen: boolean; setDemoOpen: (v: boolean) => void; whatIsOpen: boolean; setWhatIsOpen: (v: boolean) => void }>((set) => ({
  demoOpen: false, setDemoOpen: (demoOpen) => set({ demoOpen }), whatIsOpen: false, setWhatIsOpen: (whatIsOpen) => set({ whatIsOpen }),
}));
