import React from 'react';
import { GlobalAudioProvider } from './context/GlobalAudioContext';
import App from './App';

export default function AuthenticatedAppShell() {
  return (
    <GlobalAudioProvider>
      <App />
    </GlobalAudioProvider>
  );
}
