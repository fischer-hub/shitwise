import React from 'react';
import ReactDOM from 'react-dom/client';
import IphoneInstall from './trips/IphoneInstall';
import TripApp from './trips/TripApp';
import './trips/iphone-install.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root not found');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <IphoneInstall>
      <TripApp />
    </IphoneInstall>
  </React.StrictMode>,
);
