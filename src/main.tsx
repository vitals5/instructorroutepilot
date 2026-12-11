import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { initPwa } from './services/pwa';
import { AuthProvider } from './store/AuthContext';
import { I18nProvider } from './store/I18nContext';
import { ToastProvider } from './store/ToastContext';
import './index.css';

initPwa();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </AuthProvider>
    </ToastProvider>
  </React.StrictMode>,
);
