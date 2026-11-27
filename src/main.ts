const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app element');
root.textContent = 'phantom';
