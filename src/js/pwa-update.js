// The one update routine in the app. Settings' Force Update button and the
// "a new build is available" offer both run this, so there is a single place
// where the service worker takeover, the cache purge, and the reload target are
// defined. A second copy would drift from the attempt marker the version check
// reads back, and a failed update would look like being up to date again.
//
// Phase names are reported through onPhase so the caller owns the wording (this
// app is bilingual; the routine is not).

// Bounded and fail-open on purpose: a slow network once bricked the button for
// 10+ dead seconds. Every wait has a deadline (4 s to find the
// registration, 30 s for a new worker to be found and take over, 2 s for the
// caches) and the page reloads anyway when one passes; the background worker
// checks pick the new version up afterwards.
export const UPDATE_TIMEOUT_MS = 4000;
export const CACHE_TIMEOUT_MS = 2000;
// A new worker found has to fetch every changed file before it takes over; on a slow link
// that is well past 4 s, and reloading earlier lands on the old worker, which opens its own
// copy of the old version (reproduced with the
// assets served slowly: every update ended in "update did not take effect"). So once one is installing it is
// given this long, with the applying phase on screen.
export const INSTALL_TIMEOUT_MS = 30000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function forceAppUpdate({ onPhase = () => {} } = {}) {
  onPhase('checking');
  // A newer worker still not in charge when the reload comes: the old one would open the
  // old version from its copy, so that copy is dropped too and the page comes from the server.
  let stillOld = false;
  try {
    // Keep the registration (and therefore the PushSubscription) intact while
    // asking the browser for the newest worker, then wait for its takeover
    // (controllerchange) so one tap really lands on the new version. The hard
    // deadline wraps the sw.js fetch, which has no timeout of its own.
    if ('serviceWorker' in navigator) {
      const registration = await Promise.race([navigator.serviceWorker.getRegistration().catch(() => null), sleep(UPDATE_TIMEOUT_MS)]);
      if (registration) {
        let swappedNow = false;
        const swapped = new Promise((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => { swappedNow = true; resolve(); }, { once: true });
        });
        // Asking the server for sw.js can itself pass 4 s on mobile data; reloading then, with
        // no new worker seen yet, opened the old version again. A late answer is still waited
        // for, inside the same 30 s the install gets, and only a new worker found after it counts.
        const deadline = Date.now() + INSTALL_TIMEOUT_MS;
        const asked = registration.update().then(() => true, () => true);
        const answered = await Promise.race([asked, sleep(UPDATE_TIMEOUT_MS).then(() => false)]);
        if (!answered) await Promise.race([asked, swapped, sleep(deadline - Date.now())]);
        if (!swappedNow && (registration.installing || registration.waiting)) {
          onPhase('applying');
          await Promise.race([swapped, sleep(Math.max(0, deadline - Date.now()))]);
          stillOld = !swappedNow && !!(registration.installing || registration.waiting);
        }
      }
    }
    onPhase('reloading');
    // The worker's own copy of the app (workbox-precache-*) stays: it is what opens the
    // app when the network is bad, and the worker never fills it again until the next
    // version installs. Emptying it here left every later start fetching the page from
    // the network, black then white on a weak mobile network. A new
    // worker brings its own copy and drops the old one (cleanupOutdatedCaches); only
    // other caches are cleared.
    if (window.caches && caches.keys) {
      await Promise.race([
        (async () => {
          const keys = (await caches.keys()).filter((k) => stillOld || !k.startsWith('workbox-precache'));
          await Promise.all(keys.map((k) => caches.delete(k)));
        })(),
        sleep(CACHE_TIMEOUT_MS),
      ]);
    }
  } catch (e) {
    /* ignore: reload regardless */
  }
  // Reload to the app root: reloading in place can trap the user on a
  // deep-linked page (e.g. a push-opened detail page).
  // The query parameter is how the freshly loaded app knows it is here because
  // the user asked to update: if it comes up still behind, the waits above
  // failed open and the user is told that instead of being offered the same
  // update again. Keep it in sync with UPDATE_ATTEMPT_PARAM in versionCheck.js.
  window.location.replace(`/?force_update=${Date.now()}`);
}
