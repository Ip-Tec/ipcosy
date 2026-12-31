// Remembers, per person and per browser, that the first-run tour was seen.
// Kept in localStorage so no database change is needed. Bump the version to show
// a new tour to everyone once.
const TOUR_VERSION = "v1";

export function tourKey(userId: string) {
  return `ipcosy-tour-${TOUR_VERSION}:${userId}`;
}

export function hasSeenTour(userId: string): boolean {
  try {
    return localStorage.getItem(tourKey(userId)) === "seen";
  } catch {
    // Private mode or storage blocked: don't keep showing the tour.
    return true;
  }
}

export function markTourSeen(userId: string) {
  try {
    localStorage.setItem(tourKey(userId), "seen");
  } catch {
    // Nothing to do if storage is blocked.
  }
}

/** Link that opens the home page with the tour showing. */
export const TOUR_LINK = "/?tour=1";
