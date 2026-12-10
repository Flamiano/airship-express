/**
 * Inactivity settings for the workforce dashboard only.
 * The shared HR layout uses these on /workforce-management-dashboard paths; every other
 * HR dashboard keeps the shared defaults (lib/hr-dashboard/constants/session.ts).
 */
export const WORKFORCE_PATH_PREFIX = '/workforce-management-dashboard';

/** Minutes without mouse/keyboard activity before sign-out (shared default: 5). */
export const WORKFORCE_INACTIVITY_MINUTES = 30;

/** Length of the "about to sign out" countdown before sign-out (shared default: 30). */
export const WORKFORCE_WARNING_SECONDS = 60;
