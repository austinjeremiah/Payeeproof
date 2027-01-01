import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProductPreview } from '@/components/landing/ProductPreview';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push() {}, replace() {}, prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
}));

// The home page shows these three screens filled with sample data. If one of
// them throws, the whole home page goes down with it.
describe('home page preview', () => {
  it.each(['overview', 'invoice', 'supplier'] as const)('renders the %s screen from the sample data', (screen) => {
    expect(renderToString(<ProductPreview screen={screen} />)).toContain('Northwind Components Ltd');
  });
});
