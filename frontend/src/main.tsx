import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { installNumericScrollGuard } from './utils/numericScrollGuard';

installNumericScrollGuard();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
