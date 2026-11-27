import './tokens/index.css';
import './styles.css';
import { mountDecode } from './decode/view';
import { mountEncode } from './encode/view';
import { mountShell } from './ui/shell';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app element');

const shell = mountShell(root);
mountEncode(shell.encode);
const decode = mountDecode(shell.decode);
shell.onView((view) => decode.setVisible(view === 'decode'));
