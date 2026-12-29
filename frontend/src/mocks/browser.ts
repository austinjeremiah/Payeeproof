import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';

let started: Promise<unknown> | null = null;
/** Answer API calls from /data inside the browser. Anything that is not an API call goes to the network as usual. */
export const startMocks = () => (started ??= setupWorker(...handlers).start({ onUnhandledFrame: 'bypass', quiet: true }));
