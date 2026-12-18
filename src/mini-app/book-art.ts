import { element } from './dom.js';

export function editionCover(title: string): HTMLElement {
  const cover = element('span', 'edition-cover');
  cover.setAttribute('aria-hidden', 'true');
  const first = /[\p{Letter}\p{Number}]/u.exec(title)?.[0] ?? 'L';
  cover.dataset['initial'] = first.toLocaleUpperCase();
  cover.dataset['tone'] = String(Array.from(title).reduce((sum, char) => (sum + (char.codePointAt(0) ?? 0)) % 4, 0));
  return cover;
}
