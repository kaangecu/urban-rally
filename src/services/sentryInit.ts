// Sentry's init, in its own chunk that monitoring.ts loads only when a DSN is
// set. A named import keeps tree-shaking: import('@sentry/react') directly
// would pull the whole SDK into that chunk.
export { captureException, init } from '@sentry/react';
