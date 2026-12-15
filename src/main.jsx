import React from 'react';import ReactDOM from 'react-dom/client';import {BrowserRouter} from 'react-router-dom';
import App from './App.jsx';import {AuthProvider} from './contexts/AuthContext.jsx';import {ConfirmProvider} from './components/ConfirmDialog.jsx';import './styles/tokens.css';import './styles.css';
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><ConfirmProvider><App/></ConfirmProvider></AuthProvider></BrowserRouter></React.StrictMode>);
