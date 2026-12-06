import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {UpdateNotice} from './components/UpdateNotice';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <UpdateNotice />
  </>,
);
