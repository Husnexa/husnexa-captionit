import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {UpdateNotice} from './components/UpdateNotice';
import './index.css';

// A file dropped outside the drop areas would otherwise replace the whole app with that file
for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (type === 'dragover' && e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <UpdateNotice />
  </>,
);
