import React, {ReactNode, useEffect, useState} from 'react';
import TripBrand from './TripBrand';

const dismissedKey = 'shitwise.installGuideDismissed.ios26';

function sessionStorageAvailable() {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function showInstallGuide() {
  const device = window.navigator as Navigator & {standalone?: boolean};
  return (
    /iPhone/i.test(device.userAgent) &&
    !device.standalone &&
    !window.matchMedia('(display-mode: standalone)').matches &&
    !sessionStorageAvailable()?.getItem(dismissedKey)
  );
}

function hasInvitation() {
  return (
    new URLSearchParams(window.location.hash.slice(1)).has('invite') ||
    new URLSearchParams(window.location.search).has('invite')
  );
}

export default function IphoneInstall({children}: {children: ReactNode}) {
  const [showGuide, setShowGuide] = useState(showInstallGuide);
  const [joining, setJoining] = useState(hasInvitation);

  useEffect(() => {
    if (!showGuide) {
      return;
    }
    function updateInvitation() {
      setJoining(hasInvitation());
    }
    window.addEventListener?.('hashchange', updateInvitation);
    window.addEventListener?.('popstate', updateInvitation);
    return () => {
      window.removeEventListener?.('hashchange', updateInvitation);
      window.removeEventListener?.('popstate', updateInvitation);
    };
  }, [showGuide]);

  if (!showGuide) {
    return <>{children}</>;
  }

  function continueInBrowser() {
    sessionStorageAvailable()?.setItem(dismissedKey, 'true');
    setShowGuide(false);
  }

  return (
    <main className="trip-app install-guide">
      <header className="trip-app-header">
        <TripBrand />
      </header>
      {joining ? (
        <button
          className="trip-primary install-invite"
          type="button"
          onClick={continueInBrowser}>
          Join trip
        </button>
      ) : null}
      <h2>Add Shitwise to your iPhone</h2>
      <ol className="install-steps">
        <li>
          <strong>Open Share in Safari</strong>
          <div className="install-diagram" aria-hidden="true">
            <div className="install-compact-menu">
              <span className="install-arrow">→</span>
              <span className="install-target">
                <span className="install-share-icon" /> Share
              </span>
            </div>
            <div className="install-compact-toolbar">
              <span className="install-toolbar-mark">‹</span>
              <span className="install-address">fischer-hub.github.io</span>
              <span className="install-callout">
                <span className="install-arrow">→</span>
                <span className="install-target install-more">⋯</span>
              </span>
            </div>
          </div>
          <p>
            Tap <strong>More (⋯)</strong> to the right of the address bar at the
            bottom, then tap <strong>Share</strong>. If the toolbar has shrunk,
            scroll up a little.
          </p>
          <details className="install-other-layouts">
            <summary>Using Bottom or Top tabs?</summary>
            <div
              className="install-diagram install-expanded-toolbar"
              aria-hidden="true">
              <span className="install-toolbar-mark">‹</span>
              <span className="install-toolbar-mark">›</span>
              <span className="install-callout">
                <span className="install-arrow">→</span>
                <span className="install-target">
                  <span className="install-share-icon" />
                </span>
              </span>
              <span className="install-toolbar-mark">▱</span>
              <span className="install-toolbar-mark">▢</span>
            </div>
            <p>
              Tap the square with an up arrow in the bottom toolbar. It’s there
              even if your address bar is at the top.
            </p>
          </details>
        </li>
        <li>
          <strong>Choose Add to Home Screen</strong>
          <div className="install-diagram" aria-hidden="true">
            <span className="install-sheet-handle" />
            <span className="install-callout install-sheet-row">
              <span className="install-arrow">→</span>
              <span className="install-target">
                Add to Home Screen <span>＋</span>
              </span>
            </span>
          </div>
          <p>
            Scroll down the Share sheet and tap{' '}
            <strong>Add to Home Screen</strong>.
          </p>
        </li>
        <li>
          <strong>Confirm with Add</strong>
          <div className="install-diagram" aria-hidden="true">
            <div className="install-confirm-row">
              <span>Home Screen</span>
              <span className="install-callout">
                <span className="install-arrow">→</span>
                <span className="install-target">Add</span>
              </span>
            </div>
            <div className="install-toggle-row">
              <span>Open as Web App</span>
              <span className="install-toggle" />
            </div>
          </div>
          <p>
            Leave <strong>Open as Web App</strong> on, then tap{' '}
            <strong>Add</strong> in the top-right corner.
          </p>
        </li>
      </ol>
      {!joining ? (
        <button
          className="trip-primary"
          type="button"
          onClick={continueInBrowser}>
          Continue in browser
        </button>
      ) : null}
    </main>
  );
}
