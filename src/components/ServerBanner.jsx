import { WAKING_MESSAGE } from '../lib/serverWake.js';

/** Shown under the header while the free host wakes up, or if it never answers. */
export default function ServerBanner({ state }) {
  if (state === 'waking') {
    return (
      <p className="server-banner" role="status">
        <span className="spinner" aria-hidden /> {WAKING_MESSAGE}
      </p>
    );
  }
  if (state === 'down') {
    return (
      <p className="server-banner warn" role="status">
        The server isn&rsquo;t responding right now. The demo still works &mdash; try a live upload
        again in a few minutes.
      </p>
    );
  }
  return null;
}
