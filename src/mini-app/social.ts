import { element, button } from './dom.js';
import { editionCover } from './book-art.js';
import type { ReaderProfile } from './contracts';

export function socialProfile(reader: ReaderProfile, id: number, open: (id:number)=>void, tools?: {edit:()=>void; stats:()=>void; balances:()=>void}) {
  const today = reader.today;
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
  if (tools) {
    const shortcuts = element('div','reader-shortcuts');
    function shortcut(label:string, path:string, action:()=>void) {
      const control = button('',action);
      control.title = label;
      control.setAttribute('aria-label',label);
      const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
      icon.setAttribute('viewBox','0 0 24 24');
      const stroke = document.createElementNS(icon.namespaceURI,'path');
      stroke.setAttribute('d',path);
      icon.append(stroke);
      control.append(icon);
      shortcuts.append(control);
    }
    shortcut('Statistics','M4 20V12 M12 20V4 M20 20V8',tools.stats);
    shortcut('My balances','M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7 M21 13h-6v3h6',tools.balances);
    cover.append(shortcuts);
  }
  view.append(cover,element('h2',undefined,reader.name));
  if (reader.username) view.append(element('span','detail-state','@'+reader.username));
  if (reader.bio) view.append(element('p','description',reader.bio));
  const actions = element('div','reader-actions');
  if (tools) actions.append(button('Edit profile',tools.edit,'secondary-button'));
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
  {
    view.append(element('h3',undefined,'Reading activity · 12 weeks'));
    const grid = element('div','reader-grid');
    const caption = element('p','detail-state','Tap a day to see pages read');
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
    if (!groups.length) continue;
    const heading = element('h3','club-heading',done?'Completed challenges':'Active challenges');
    heading.append(element('span','reader-badge',String(groups.length)));
    const list = element('div','challenge-list');
    for (const c of groups) {
      const card = button('',()=>open(c.id),'challenge-card reader-club');
      card.dataset['done'] = String(done);
      const mark = element('span','club-mark',done?'✓':Array.from(c.name)[0]?.toUpperCase());
      mark.setAttribute('aria-hidden','true');
      const info = element('span','club-info');
      const label = c.status==='paused' ? 'Paused' : c.startDate>today ? 'Upcoming' : '';
      info.append(element('strong',undefined,c.name),
        element('span','challenge-meta',[!done && label,c.pages.toLocaleString()+' pages',
          c.readingDays+' reading '+(c.readingDays===1?'day':'days')].filter(Boolean).join(' · ')));
      if (!done && c.endDate && c.startDate<=c.endDate) {
        const progress = element('progress');
        progress.max = 1+(Date.parse(c.endDate)-Date.parse(c.startDate))/86400000;
        progress.value = Math.max(0,1+(Date.parse(today)-Date.parse(c.startDate))/86400000);
        progress.setAttribute('aria-label','Challenge days elapsed');
        info.append(progress);
      }
      card.append(mark,info);
      list.append(card);
    }
    view.append(heading,list);
  }
  view.append(element('p','detail-state','Member since '+reader.joined));
  return view;
}
