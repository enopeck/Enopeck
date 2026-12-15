import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const canRunReact19 =
  typeof Symbol === 'function' &&
  typeof Map === 'function' &&
  typeof Set === 'function' &&
  typeof Promise === 'function' &&
  typeof fetch === 'function' &&
  typeof Object.assign === 'function';

if (canRunReact19) {
  try {
    const rootEl = document.getElementById('root');
    if (rootEl) {
      createRoot(rootEl).render(<App />);
      (window as unknown as {__ENOPECK_REACT_MOUNTED__?: boolean}).__ENOPECK_REACT_MOUNTED__ = true;
    }
  } catch {
    // Keep pre-rendered ES5 HTML fallback in #root for legacy Android browsers
  }
}
