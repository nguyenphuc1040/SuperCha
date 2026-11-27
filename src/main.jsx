import React from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from './lib/i18n.jsx';
import App from './App.jsx';
import './styles.css';
import { applyCachedTheme } from './lib/theme.js';

applyCachedTheme();

createRoot(document.getElementById('root')).render(<LanguageProvider><App /></LanguageProvider>);
