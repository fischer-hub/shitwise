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
      <ol>
        <li>
          Open this page in Safari and tap <strong>Share</strong>.
        </li>
        <li>
          Tap <strong>Add to Home Screen</strong>.
        </li>
        <li>
          Turn on <strong>Open as Web App</strong> if shown, then tap{' '}
          <strong>Add</strong>.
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
