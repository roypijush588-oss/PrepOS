import {createRoot} from 'react-dom/client';
import SimpleRoot from './simple/SimpleRoot.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<SimpleRoot />);
