'use client';
import type { ReactNode } from 'react';
import { useUi } from '@/lib/ui-store';
import { CopilotPanel } from '../copilot/CopilotPanel';
import { DemoDrawer } from '../demo/DemoDrawer';
import { Providers } from '../Providers';
import { SmartAccountDialog } from '../wallet/SmartAccountDialog';
import { AppShell } from './AppShell';

export function AppFrame({ children }: { children: ReactNode }) {
  const ui = useUi();
  return (
    <Providers>
      <AppShell>{children}</AppShell>
      {ui.demoOpen && <DemoDrawer onClose={() => ui.setDemoOpen(false)} />}
      {ui.whatIsOpen && <SmartAccountDialog onClose={() => ui.setWhatIsOpen(false)} />}
      {ui.copilotOpen && <CopilotPanel onClose={() => ui.setCopilotOpen(false)} />}
    </Providers>
  );
}
