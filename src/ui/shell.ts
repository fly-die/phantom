import type { Settings } from '../state/settings';
import { el } from './dom';
import { themeToggle } from './theme';

export type View = 'encode' | 'decode';

export interface Shell {
  encode: HTMLElement;
  decode: HTMLElement;
  bar: HTMLElement;
  /** Called with the view that is now showing, once at start and on every switch. */
  onView: (listener: (view: View) => void) => void;
}

function viewFromHash(): View {
  return location.hash === '#decode' ? 'decode' : 'encode';
}

/** Page frame: the name, the switch between the two directions, the links and theme switch, then the views. */
export function mountShell(root: HTMLElement, settings: Settings): Shell {
  const encode = el('section', { class: 'view', id: 'encode', 'aria-label': 'Picture to sound' });
  const decode = el('section', { class: 'view', id: 'decode', 'aria-label': 'Sound to picture' });
  const tabs = {
    encode: el('a', { class: 'tabs__tab', href: '#encode' }, ['Picture to sound']),
    decode: el('a', { class: 'tabs__tab', href: '#decode' }, ['Sound to picture']),
  };
  const bar = el('header', { class: 'page__bar' }, [
    el('h1', { class: 'wordmark' }, ['phantom']),
    el('nav', { class: 'tabs', 'aria-label': 'Direction' }, [tabs.encode, tabs.decode]),
    el('div', { class: 'page__links' }, [
      el('a', { href: 'https://flynndiener.ch' }, ['flynndiener.ch']),
      el('a', { href: 'https://github.com/fly-die/phantom' }, ['Source']),
      themeToggle(settings),
    ]),
  ]);
  root.append(
    bar,
    el('main', { class: 'page__main' }, [encode, decode]),
    el('footer', { class: 'page__footer' }, ['Nothing is uploaded. Pictures and sounds stay on this device.']),
  );

  const listeners: ((view: View) => void)[] = [];
  const show = (): void => {
    const view = viewFromHash();
    encode.hidden = view !== 'encode';
    decode.hidden = view !== 'decode';
    tabs.encode.toggleAttribute('aria-current', view === 'encode');
    tabs.decode.toggleAttribute('aria-current', view === 'decode');
    if (view === 'encode') tabs.encode.setAttribute('aria-current', 'page');
    else tabs.decode.setAttribute('aria-current', 'page');
    for (const listener of listeners) listener(view);
  };
  window.addEventListener('hashchange', show);
  show();

  return {
    encode,
    decode,
    bar,
    onView: (listener) => {
      listeners.push(listener);
      listener(viewFromHash());
    },
  };
}
