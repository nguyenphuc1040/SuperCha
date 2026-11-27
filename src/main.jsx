import React from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from './lib/i18n.jsx';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
