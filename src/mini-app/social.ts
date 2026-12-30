import { element, button } from './dom.js';
import { editionCover } from './book-art.js';
import type { ReaderProfile } from './contracts';

export function socialProfile(reader: ReaderProfile, id: number, open: (id:number)=>void, edit?: ()=>void) {
  const view = element('section','social');
  const cover = element('div','reader-cover');
  cover.dataset['cover'] = reader.cover;
  const avatar = element('span','reader-avatar',Array.from(reader.name)[0]?.toUpperCase());
  if (reader.avatar) {
    const photo = element('img');
    photo.alt = '';
    photo.referrerPolicy = 'no-referrer';
    photo.onerror = () => photo.remove();
    photo.src = reader.avatar;
    avatar.append(photo);
  }
  cover.append(avatar);
  view.append(cover,element('h2',undefined,reader.name));
  if (reader.username) view.append(element('span','detail-state','@'+reader.username));
  if (reader.bio) view.append(element('p','description',reader.bio));
  const actions = element('div','reader-actions');
  if (edit) actions.append(button('Edit profile',edit,'secondary-button'));
  view.append(actions);
  if (reader.botUsername) {
    const url = 'https://t.me/'+reader.botUsername+'?startapp=profile_'+id;
    const share = element('a','secondary-button','Share');
    share.href = 'https://t.me/share/url?'+new URLSearchParams({url,text:reader.name+' on Lanbeb'});
    const copy = button('Copy link',async ()=>{
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent = 'Copied!';
      } catch {
        const input = element('input');
        input.readOnly = true;
        input.value = url;
        copy.replaceWith(input);
        input.select();
      }
    },'secondary-button');
    actions.append(share,copy);
  }
  const stats = element('div','reader-totals');
  for (const [name,value] of Object.entries({'Books finished':reader.finished,Pages:reader.pages,'Day streak':reader.streak})) {
    const stat = element('div');
    stat.append(element('strong',undefined,value.toLocaleString()),name);
    stats.append(stat);
  }
  view.append(stats);
  function shelf(label:string, finished:boolean) {
    const books = reader.books.filter(b=>(b.position>=b.totalPages)===finished);
    if (!books.length) return;
    view.append(element('h3',undefined,label));
    for (const book of books) {
      const row = element('article','reader-book');
      const info = element('div');
      info.append(element('strong',undefined,book.title),element('div','detail-state',
        [book.author,book.position+' / '+book.totalPages+' pages'].filter(Boolean).join(' · ')));
      const progress = element('progress');
      progress.max = book.totalPages;
      progress.value = book.position;
      progress.setAttribute('aria-label',book.title);
      info.append(progress);
      row.append(editionCover(book.title),info);
      view.append(row);
    }
  }
  shelf('Currently reading',false);
  view.append(element('h3',undefined,'Achievements'));
  if (!reader.badges.length) view.append(element('p','detail-state','The first badge starts with one page.'));
  for (const badge of reader.badges) view.append(element('span','reader-badge',badge));
  if (reader.days.length) {
    view.append(element('h3',undefined,'Reading activity · 12 weeks'));
    const grid = element('div','reader-grid');
    const caption = element('p','detail-state','Tap a day to see pages read');
    const today = new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Addis_Ababa'});
    for (let i=83;i>=0;i--) {
      const date = new Date(Date.parse(today)-86400000*i).toISOString().slice(0,10);
      const pages = reader.days.find(d=>d.date===date)?.pages ?? 0;
      const label = date+' · '+pages+' pages';
      const cell = button('',()=>{caption.textContent=label});
      cell.title = label;
      cell.setAttribute('aria-label',label);
      if (pages) {
        cell.style.background = 'var(--accent)';
        cell.style.opacity = String(Math.min(1,.4+pages/40));
      }
      grid.append(cell);
    }
    view.append(grid,caption);
  }
  shelf('Bookshelf · Finished',true);
  for (const done of [0,1]) {
    const groups = reader.challenges.filter(c=>c.done===done);
    if (groups.length) view.append(element('h3',undefined,done?'Completed challenges':'Active challenges'));
    for (const c of groups) view.append(button(c.name,()=>open(c.id),'history-book-link'));
  }
  view.append(element('p','detail-state','Member since '+reader.joined));
  return view;
}
