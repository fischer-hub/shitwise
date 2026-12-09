import React, {ReactNode, useState} from 'react';

const dismissedKey = 'shitwise.installGuideDismissed';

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

export default function IphoneInstall({children}: {children: ReactNode}) {
  const [showGuide, setShowGuide] = useState(showInstallGuide);

  if (!showGuide) {
    return <>{children}</>;
  }

  const joining = new URLSearchParams(window.location.hash.slice(1)).has(
    'invite',
  );

  return (
    <main className="trip-app">
      <header className="trip-app-header">
        <h1>Shitwise</h1>
      </header>
      <h2>Add Shitwise to your iPhone</h2>
      <ol className="install-steps">
        <li>
          <strong>Tap Share in Safari</strong>
          <div className="install-diagram install-toolbar" aria-hidden="true">
            <span className="install-toolbar-mark">‹</span>
            <span className="install-toolbar-mark">›</span>
            <span className="install-callout">
              <span className="install-arrow">→</span>
              <span className="install-target">
                <span className="install-share-icon" />
              </span>
            </span>
            <span className="install-toolbar-mark">⋯</span>
          </div>
          <p>
            Look for the square with an up arrow. If you see the page menu
            instead, tap it and choose <strong>Share</strong>.
          </p>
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
            Scroll down in the Share menu, then tap{' '}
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
            Turn on <strong>Open as Web App</strong> if shown, then tap{' '}
            <strong>Add</strong> in the top-right corner.
          </p>
        </li>
      </ol>
      <button
        className="trip-primary"
        type="button"
        onClick={() => {
          sessionStorageAvailable()?.setItem(dismissedKey, 'true');
          setShowGuide(false);
        }}>
        {joining ? 'Continue to invite' : 'Continue in browser'}
      </button>
    </main>
  );
}
