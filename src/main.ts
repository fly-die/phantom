import { inject } from '@vercel/analytics';
import './tokens/index.css';
import './styles.css';
import { mountDecode } from './decode/view';
import { mountEncode } from './encode/view';
import { loadPersistedSettings } from './state/settings';
import { mountShell } from './ui/shell';
import { mountTheme } from './ui/theme';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app element');

const settings = loadPersistedSettings();
mountTheme(settings);
const shell = mountShell(root, settings);
mountEncode(shell.encode);
const decode = mountDecode(shell.decode);
shell.onView((view) => decode.setVisible(view === 'decode'));

// Cookie-free page views. Only reports on the deployed site, never during development.
inject({ mode: import.meta.env.PROD ? 'production' : 'development', debug: false });
