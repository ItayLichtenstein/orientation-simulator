// Windows: any element with data-dialog="id" opens that <dialog>. The settings stay beside the camera, the rest cover the page

const $ = (id) => document.getElementById(id);
const opened = new Map(); // id -> what to do when it opens

export const onOpen = (id, action) => opened.set(id, action);
// The game keys rest while a window covers the page
export const isCovered = () => !!document.querySelector('dialog:modal');

// The text page (info.html) inside a window, at the part the link asks for (#privacy), without leaving the simulator
async function openPage(href, part) {
  const dialog = $('page');
  const article = dialog.querySelector('article');
  const title = dialog.querySelector('header span');
  title.replaceChildren();
  article.textContent = 'טוען…';
  if (!dialog.open) dialog.showModal();
  try {
    const response = await fetch(href);
    if (!response.ok) throw new Error(response.status);
    const main = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('main');
    main.querySelector('a[href="/"]')?.remove();
    // The page's title goes up beside the close button, so the window has no empty row above the text
    const h1 = main.querySelector('h1');
    if (h1) title.append(h1);
    article.replaceChildren(...main.childNodes);
    dialog.querySelector('.scroll').scrollTop = 0;
    if (part) article.querySelector(`[id="${CSS.escape(part)}"]`)?.scrollIntoView();
  } catch {
    article.textContent = 'הדף לא נטען. בדקו את החיבור ונסו שוב.';
  }
}

export function setupDialogs() {
  // A window opens without a frame around its first button. The frame comes with the Tab key, for whoever uses the keyboard
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.tabIndex = -1;
    // Everything under the title goes into one part that scrolls (style.css, .scroll). Buttons marked .foot stay under it, always seen
    const foot = dialog.querySelector(':scope > .foot');
    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.append(...[...dialog.childNodes].filter((node) => !(node.nodeName === 'HEADER' && node.parentNode === dialog) && node !== foot));
    dialog.append(scroll, ...(foot ? [foot] : []));
    const show = dialog.showModal;
    dialog.showModal = () => { show.call(dialog); dialog.focus({ preventScroll: true }); };
  }
  // The guide: one of its two parts at a time, and in it the keys of one device at a time
  for (const tabs of document.querySelectorAll('.guideTabs')) {
    for (const tab of tabs.children) tab.tabIndex = tab.classList.contains('active') ? 0 : -1;
    tabs.addEventListener('keydown', (e) => { // arrows move between the tabs, as on the start page
      const step = { ArrowLeft: 1, ArrowRight: -1 }[e.key], list = [...tabs.children];
      if (!step) return;
      e.preventDefault();
      const next = list[list.indexOf(e.target) + step];
      if (next) { next.focus(); next.click(); }
    });
    tabs.addEventListener('click', (e) => {
      const tab = e.target.closest('[role=tab]');
      if (!tab) return;
      for (const b of tabs.children) { b.classList.toggle('active', b === tab); b.setAttribute('aria-selected', b === tab); b.tabIndex = b === tab ? 0 : -1; }
      if (tab.dataset.guide) {
        for (const part of tabs.parentNode.querySelectorAll('section.guide')) part.hidden = part.dataset.guide !== tab.dataset.guide;
        tabs.closest('.scroll').scrollTop = 0;
      } else for (const b of tabs.children) $(b.getAttribute('aria-controls')).inert = b !== tab; // the keys: style.css hides the others and keeps the height
    });
  }
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (link && !link.target && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      const url = new URL(link.href);
      if (url.origin === location.origin && url.pathname === location.pathname && url.hash && $('page').open) { e.preventDefault(); $('page').querySelector(`[id="${CSS.escape(url.hash.slice(1))}"]`)?.scrollIntoView(); return; }
      if (url.origin === location.origin && url.pathname.endsWith('.html')) { e.preventDefault(); openPage(url.pathname, url.hash.slice(1)); return; }
      if (url.origin === location.origin && url.searchParams.has('report')) { e.preventDefault(); $('page').close(); $('report').showModal(); return; }
      if (url.origin !== location.origin) { link.target = '_blank'; link.rel = 'noopener'; }
    }
    const opener = e.target.closest('[data-dialog]');
    if (opener) {
      const dialog = $(opener.dataset.dialog);
      const wasOpen = dialog.open;
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      if (wasOpen) return;
      if (dialog.id === 'settings') dialog.show(); else dialog.showModal();
      opened.get(dialog.id)?.(dialog);
      return;
    }
    if (e.target.closest('dialog .x')) e.target.closest('dialog').close();
    if (e.target.matches('dialog:modal')) { // the dark area around a window
      const r = e.target.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
    }
    // After a mouse click the keys go back to the game, and Space does not press the same button again
    if (e.detail && !isCovered()) e.target.closest('button, a')?.blur(); // a: the map's + and -
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('settings').open) { $('settings').close(); e.preventDefault(); } });
}
