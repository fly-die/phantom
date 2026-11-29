import './theme.css';
import type { Settings, Theme } from '../state/settings';
import { el } from './dom';

export type ResolvedTheme = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const SWEEP_MS = 620;

/** The theme to show: the visitor's own choice, or what their system asks for. */
export function resolveTheme(theme: Theme, systemPrefersDark: boolean): ResolvedTheme {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

function currentTheme(settings: Settings): ResolvedTheme {
  return resolveTheme(settings.value.theme, window.matchMedia(DARK_QUERY).matches);
}

/**
 * Keeps the page in the chosen theme. Canvases that paint with tokens watch
 * the `data-theme` attribute and repaint when it changes.
 */
export function mountTheme(settings: Settings): void {
  const root = document.documentElement;
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const apply = (): void => {
    const theme = currentTheme(settings);
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
    if (themeColor) themeColor.content = getComputedStyle(root).getPropertyValue('--color-ground').trim();
  };
  settings.subscribe(apply);
  window.matchMedia(DARK_QUERY).addEventListener('change', apply);
  apply();
}

/**
 * Runs `change` and lets the new look sweep in from the right edge, the way
 * new frames enter the waterfall.
 */
function sweep(change: () => void): void {
  if (!('startViewTransition' in document) || window.matchMedia(REDUCED_MOTION_QUERY).matches) {
    change();
    return;
  }
  const transition = document.startViewTransition(change);
  transition.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: ['inset(0 0 0 100%)', 'inset(0 0 0 0)'] },
        { duration: SWEEP_MS, easing: 'cubic-bezier(0.55, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => undefined);
}

/** The theme switch: three spectrum bars in the header, lit up in the dark theme. */
export function themeToggle(settings: Settings): HTMLElement {
  const bars = el('span', { class: 'band-toggle__bars', 'aria-hidden': 'true' }, [
    el('span', { class: 'band-toggle__bar' }),
    el('span', { class: 'band-toggle__bar' }),
    el('span', { class: 'band-toggle__bar' }),
  ]);
  const button = el('button', { class: 'band-toggle', type: 'button', 'aria-label': 'Dark mode', title: 'Dark mode' }, [bars]);
  const update = (): void => {
    button.setAttribute('aria-pressed', String(currentTheme(settings) === 'dark'));
  };
  button.addEventListener('click', () => {
    const next = currentTheme(settings) === 'dark' ? 'light' : 'dark';
    sweep(() => settings.update({ theme: next }));
  });
  settings.subscribe(update);
  update();
  return button;
}
