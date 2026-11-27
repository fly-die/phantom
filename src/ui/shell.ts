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

/** Page frame: header with the way back to the portfolio and the theme switch, the two views, footer. */
export function mountShell(root: HTMLElement, settings: Settings): Shell {
  const encode = el('section', { class: 'view', id: 'encode', 'aria-label': 'Encode' });
  const decode = el('section', { class: 'view', id: 'decode', 'aria-label': 'Decode' });
  const tabs = {
    encode: el('a', { class: 'tabs__tab', href: '#encode' }, [el('span', { class: 'tabs__numeral' }, ['01']), 'Encode']),
    decode: el('a', { class: 'tabs__tab', href: '#decode' }, [el('span', { class: 'tabs__numeral' }, ['02']), 'Decode']),
  };
  const bar = el('div', { class: 'page__bar' }, [
    el('a', { class: 'page__home', href: 'https://flynndiener.ch' }, ['flynndiener.ch']),
    el('span', { class: 'page__meta' }, ['Image to sound to image']),
    themeToggle(settings),
  ]);

  root.append(
    el('header', { class: 'page__header' }, [
      bar,
      el('div', { class: 'page__title' }, [
        el('h1', { class: 'wordmark' }, ['phantom']),
        el('nav', { class: 'tabs', 'aria-label': 'Mode' }, [tabs.encode, tabs.decode]),
      ]),
      el('p', { class: 'page__intro' }, [
        'Paint a picture into sound. Play it, and a spectrogram shows the picture again.',
      ]),
    ]),
    el('main', { class: 'page__main' }, [encode, decode]),
    el('footer', { class: 'page__footer' }, [
      el('span', {}, ['Nothing is uploaded.']),
      el('a', { href: 'https://github.com/fly-die/phantom' }, ['Source on GitHub']),
    ]),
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
