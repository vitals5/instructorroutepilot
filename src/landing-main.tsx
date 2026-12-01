import React from 'react';
import ReactDOM from 'react-dom/client';
import './landing/landing.css';
import { LandingPage } from './landing/LandingPage';

ReactDOM.createRoot(document.getElementById('landing-root')!).render(
  <React.StrictMode>
    <LandingPage />
  </React.StrictMode>,
);
