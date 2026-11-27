import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Diag from './Diag.jsx';
import './styles.css';

const isDiag = new URLSearchParams(window.location.search).has('diag');

createRoot(document.getElementById('root')).render(isDiag ? <Diag /> : <App />);
