import React from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';
import App from './App';
import { ThemeProvider } from "./contexts/ThemeContext";
import { IntelligenceProvider } from "./contexts/IntelligenceContext";
import './styles/design-tokens.css';
import './styles/animations.css';
import './styles/accessibility.css';


// Global error handler for all arbitrary axios calls in the project
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      console.warn("Global Axios: Session expired. Automatically logging out.");
      localStorage.removeItem("auth_token");
      localStorage.removeItem("auth_role");
      localStorage.removeItem("auth_username");
      localStorage.removeItem("auth_displayName");
      window.dispatchEvent(new Event('auth_changed'));
    }
    return Promise.reject(error);
  }
);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ThemeProvider>
      <IntelligenceProvider>
        <App />
      </IntelligenceProvider>
    </ThemeProvider>
  </React.StrictMode>
);
