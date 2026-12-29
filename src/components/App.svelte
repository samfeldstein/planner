<!--
  The app: opens storage, then draws the whole page at once and starts the plain feature modules.

  Contract for Today, TodoSheet and GroupsBlock
  - Props: `store` (js/data/store.js) and `clock` (js/core/clock.js), both plain objects, set once, already loaded and
    running. No others.
  - App draws all of them in its first render, inside one flushSync, and never removes or recreates them. That render is
    the first thing anyone sees, so work out what to draw from the store in the component's script, not in onMount.
  - In the script the elements aren't in the page yet. Find elements and add listeners in onMount: every element on the
    page exists by then, and onMounts run in the order Today, TodoSheet, GroupsBlock, before any feature module's init().
    Don't call flushSync from the script or from onMount; call it from events (a tap, store.on, clock.on).
  - clock.start() has already run, so on a return to the app the clock's day change comes before a listener added here.
  - Records from the store stay plain objects: hold them in $state.raw or a plain variable, never deep $state.
  - Components and features talk through the store, the clock, and these document events, not by importing each
    other. The one import is Options drawing GroupsBlock inside itself.
      planner:new       detail { title, focus }   opens the sheet for a new todo (TodoSheet listens)
      planner:edit      detail { id }             opens the sheet for that todo (Today sends, TodoSheet listens)
      planner:upcoming  detail { shown }          Show Upcoming was switched (Options sends, having saved it; Today
                                                  listens and redraws before it returns). At launch Today reads
                                                  localStorage 'planner:showUpcoming' itself: shown unless '0'.
  - #addBtn is in Today's markup, but its click belongs to TodoSheet.
  - The notice line (#notice, #noticeText, #noticeUndo) is Today's; nothing else writes there. Today learns of a save
    or a delete from the store's change events; a delete's event carries the deleted record as `todo`.
  - Ids, classes, data-*, ARIA strings and nesting are what the CSS and the browser tests read: add no wrapper elements.
    No style="…" attributes (the CSP blocks them); use style: directives.

  What each must not touch, because a kept module or App writes it. Keep these static: no bindings, and never inside a
  block that can toggle.
  - Today: #banner, #bannerText and #bannerBtn (stale-banner.js), #moreBtn's click (more.js, storage.js, badge.js), #app
    and its overflow (scroll-lock.js). row-swipe.js writes .swiped, .dragging and the swipe variable on the rows, which is
    safe only if every render makes new row elements.
  - TodoSheet: the #sheet element itself must stay the same node (scroll-lock.js looks for dialogs once).
  - GroupsBlock: anything outside its own section. Delete asks through ui/confirm.js, which owns #confirm.
-->
<script>
  import { flushSync } from 'svelte';
  import { createClock } from '../js/core/clock.js';
  import { createIdbAdapter } from '../js/data/db.js';
  import { createStore } from '../js/data/store.js';
  import { pageMode } from '../js/env.js';
  import * as badge from '../js/features/badge.js';
  import * as more from '../js/features/more.js';
  import * as staleBanner from '../js/features/stale-banner.js';
  import * as storage from '../js/features/storage.js';
  import * as scrollLock from '../js/ui/scroll-lock.js';
  import Options from './Options.svelte';
  import Today from './Today.svelte';
  import TodoSheet from './TodoSheet.svelte';

  const FONT_WAIT = 3000;

  let ready = $state.raw(null); // { store, clock } once storage is open
  let failure = $state('');

  function draw(change) {
    flushSync(change);
    document.getElementById('bootError').hidden = true;
  }
  const fail = (message) => draw(() => { failure = message; });

  // The handwriting font. Drawn without it, the app shows no words until it comes, then the rows move (issue 35: a slow
  // first open, when the wait was 300 ms). So the screen stays plain until the font is in. A font that fails to load
  // ends the wait at once; one that never answers ends it after FONT_WAIT, since the list matters more than its looks.
  const fontLoaded = () => Promise.race([
    document.fonts.load('1em Kalam').catch(() => {}),
    new Promise((resolve) => { setTimeout(resolve, FONT_WAIT); }),
  ]);

  async function boot() {
    if (pageMode() !== 'run') return; // boot.js shows the install guide or goes to https
    const clock = createClock();
    const adapter = createIdbAdapter({
      // The only reload in the app. It needs a second window of it that has started a release with a newer database:
      // either this window is in its first session, with no worker, or the other one was reloaded past its worker.
      // db.js has already closed this window's connection so the other can finish. The reload gets this window working
      // again in the first case; in the second it comes back on its old release, which can't open the newer database
      // until every window is closed (issue 20).
      onVersionChange: () => location.reload(),
      onBlocked: () => fail('Close other Planner windows to finish updating.'),
    });
    // Actions read the day when they run, so check the clock first.
    const store = createStore({ adapter, today: () => { clock.check(); return clock.today(); } });
    const font = fontLoaded();
    try {
      await store.init();
    } catch {
      fail("Planner can't save on this device. Storage is blocked.");
      return;
    }
    await font;

    clock.start();
    draw(() => { ready = { store, clock }; });
    // Same task as the draw, so the first paint has the backup banner in it. scrollLock last: it looks for dialogs once.
    for (const feature of [more, staleBanner, storage, badge, scrollLock]) feature.init({ store, clock });
  }

  boot();
</script>

{#if ready}
  <div id="app"><div class="status-tint"></div><Today {...ready} /></div>
  <TodoSheet {...ready} />
  <Options {...ready} />

  <dialog id="confirm" aria-labelledby="confirmTitle" aria-describedby="confirmMsg">
    <div class="sheet-body">
      <h2 id="confirmTitle" class="confirm-title"></h2>
      <p id="confirmMsg"></p>
      <div class="btn-row">
        <button type="button" id="confirmYes" class="primary"></button>
        <button type="button" id="confirmNo" class="action">Cancel</button>
      </div>
    </div>
  </dialog>
{:else if failure}
  <div id="app">
    <main id="list" aria-label="Today"><p class="empty" role="alert">{failure}</p></main>
  </div>
{/if}
