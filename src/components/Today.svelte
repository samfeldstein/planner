<!--
  Everything you see inside #app: the date, the count, the backup banner, the Today list and the + button. (App.svelte
  puts one more thing there, the status band's tint bar, which paints nothing.)

  The list: todos due today plus overdue, as one list with groups inside. Tap a task to complete it; it stays struck
  through until the app is left, and tapping it again undoes it. Swipe it right (or right-click, or tab to them) to show
  Tomorrow, Skip (recurring only), and Edit in the row; the swipe lives in js/ui/row-swipe.js.
  Leaving the app (hidden or pagehide), or launching it, puts the todos checked off so far away: they leave the list for
  good, though the header still counts them as done today. Importing a backup forgets the day's check-offs altogether.
  Below the list, a collapsed Upcoming list shows later todos by day; tapping one opens the edit sheet. Options, List,
  Show Upcoming (on unless turned off, per device) leaves it out.

  The notice line (#notice), a bar across the bottom of the screen: after a delete in the edit sheet it reads
  "Deleted Buy milk." with an Undo button; with Upcoming off, a todo saved for a later day gets "Saved for Friday.",
  since it shows nowhere else. One notice at a time, the newest. It ends by itself, when the app is left, and when a
  backup is imported. Swiping Tomorrow or Skip gives none: the swipe is its own answer.

  Every render replaces every row ({#key drawn}): row-swipe.js writes on the rows, and a new row is always closed.
  js/ui/list-focus.js puts focus back afterwards.
-->
<script>
  import { flushSync, onMount } from 'svelte';
  import { effectiveDue, isOverdue } from '../js/core/recur.js';
  import { addDays } from '../js/core/date.js';
  import { FINISHED_KEY, dropFinished, parseFinished, putAway, reconcile, reconcileAll, serializeFinished, splitFinished } from '../js/core/finished.js';
  import { buildToday, listTodos } from '../js/core/today.js';
  import { buildUpcoming } from '../js/core/upcoming.js';
  import { dateParts, deletedText, longDate, recurSummary, savedFor, shortDate } from '../js/ui/format.js';
  import { createListFocus } from '../js/ui/list-focus.js';
  import * as rowSwipe from '../js/ui/row-swipe.js';

  const { store, clock } = $props();

  // Checked-off todos leave the store's due list (or move on), so today's finished ones are kept
  // here as pre-completion snapshots until the day rolls over or a backup is imported: struck
  // through in place, or, once put away (see core/finished.js), hidden but still counted.
  let finished = new Map();
  let away = new Set();
  let finishedDay = null;
  function loadFinished(today) {
    if (finishedDay === today) return;
    const boot = finishedDay === null;
    finishedDay = today;
    let saved = null;
    try { saved = localStorage.getItem(FINISHED_KEY); } catch { /* storage unavailable: finished rows restart */ }
    ({ todos: finished, away } = parseFinished(saved, today));
    // On launch everything saved is put away: iOS may have killed the app without a hide event.
    if (boot && putAway(finished, away)) saveFinished();
  }
  function saveFinished() {
    try {
      localStorage.setItem(FINISHED_KEY, serializeFinished(finishedDay, finished, away));
    } catch { /* storage unavailable */ }
  }
  // Bring each snapshot up to date with the live todo; drop the ones that can no longer be undone.
  function reconcileFinished() {
    if (reconcileAll(finished, away, (id) => store.todo(id), finishedDay)) saveFinished();
  }

  // Whether Upcoming is open, remembered on this device only. Starts collapsed.
  const OPEN_KEY = 'planner:upcomingOpen';
  let upcomingOpen = false;
  try { upcomingOpen = localStorage.getItem(OPEN_KEY) === '1'; } catch { /* storage unavailable */ }

  // Whether Upcoming is drawn at all, remembered on this device only. Shown unless turned off. Options saves it.
  let upcomingShown = true;
  try { upcomingShown = localStorage.getItem('planner:showUpcoming') !== '0'; } catch { /* storage unavailable */ }

  // What to draw. These return plain strings and numbers for the markup below, never records.

  // A task button's accessible name, which replaces its content for screen readers: "Complete: Title, top priority,
  // Due Nov 25, Weekdays", each part only when present (commas, not the visible middle dot).
  const label = (verb, todo, meta) =>
    `${verb}: ${todo.title}${todo.priority ? ', top priority' : ''}${meta ? `, ${meta.replaceAll(' · ', ', ')}` : ''}`;

  // The row's actions wait off the left edge, shown by a swipe right (or keyboard focus); see ui/row-swipe.js.
  const ACTIONS = [['tomorrow', 'Tomorrow'], ['skip', 'Skip'], ['edit', 'Edit']];

  function todayRow(todo, today) {
    const isDone = finished.has(todo.id);
    // A struck row keeps its due line (from the snapshot), greyed, so checking off doesn't change its height.
    const overdue = isOverdue(todo, today);
    const repeat = todo.recur ? recurSummary(todo.recur) : '';
    const meta = overdue ? `Due ${shortDate(effectiveDue(todo, today))}${repeat && ` · ${repeat}`}` : repeat;
    return {
      id: todo.id,
      className: `row${todo.priority ? ' top' : ''}${isDone ? ' done' : ''}`,
      act: isDone ? 'uncomplete' : 'complete',
      // The label replaces the button's content for screen readers, so it carries the priority and the due line too.
      label: label(isDone ? 'Undo complete' : 'Complete', todo, meta),
      title: todo.title,
      meta,
      metaClass: overdue && !isDone ? 'meta overdue' : 'meta',
      actions: isDone ? [] : ACTIONS.filter(([act]) => act !== 'skip' || todo.recur),
    };
  }

  // An upcoming row: tapping it opens the edit sheet.
  function upcomingRow(todo) {
    const repeat = todo.recur ? recurSummary(todo.recur) : '';
    return {
      id: todo.id,
      className: `row${todo.priority ? ' top' : ''}`,
      act: 'edit',
      label: label('Edit', todo, repeat),
      title: todo.title,
      meta: repeat,
      metaClass: 'meta',
      actions: [],
    };
  }

  function buildUpcomingView(today) {
    const days = buildUpcoming(store.todos(), today);
    const tomorrow = addDays(today, 1);
    return {
      open: upcomingOpen,
      count: days.reduce((sum, d) => sum + d.todos.length, 0),
      days: days.map((day) => ({
        name: day.date === tomorrow ? 'Tomorrow' : shortDate(day.date),
        rows: day.todos.map(upcomingRow),
      })),
    };
  }

  function buildView(today) {
    loadFinished(today);
    reconcileFinished();
    const live = store.todos().filter((t) => !finished.has(t.id));
    const split = splitFinished(finished, away);
    // Counted with every finished todo (put away ones are still done today), drawn without the
    // put away ones.
    const all = listTodos(buildToday([...live, ...finished.values()], store.groups(), today));
    const shown = buildToday([...live, ...split.inPlace], store.groups(), today);
    const total = all.length;
    const rows = (todos) => todos.map((todo) => todayRow(todo, today));
    return {
      date: dateParts(today),
      longDate: longDate(today),
      total,
      done: all.filter((t) => finished.has(t.id)).length,
      // With nothing in the list: no todos due today, or all of them checked off and put away. (A todo moved to
      // Tomorrow isn't counted.)
      empty: listTodos(shown).length ? '' : total ? 'All done for today.' : 'Nothing due today.',
      priority: rows(shown.priority),
      groups: shown.groups.map((g) => ({ name: g.group.name, rows: rows(g.todos) })),
      ungrouped: rows(shown.ungrouped),
      upcoming: upcomingShown ? buildUpcomingView(today) : null,
    };
  }

  // Built here, not in onMount, so the first paint has everything in it.
  let view = $state.raw(buildView(clock.today()));
  let drawn = $state(0); // counts renders; a new number makes new rows

  // What the notice line shows: { text, deleted }, or null for nothing. `deleted` is the deleted todo's record when
  // the notice offers Undo. Always a new object, so the same words twice are written, and announced, twice.
  let notice = $state.raw(null);
  const UNDO_MS = 8000; // Sam: "for a few seconds"; long enough to reach Undo
  const SAVED_MS = 5000;
  // The edit sheet is still open when the store says what happened, and the page behind a modal is inert: a screen
  // reader announces a change made there, or during the focus move as the sheet closes, unreliably or not at all.
  const AFTER_SHEET_MS = 150;

  onMount(() => {
    const list = document.getElementById('list');
    const focus = createListFocus({ list, addBtn: document.getElementById('addBtn') });
    const { checks, refocus, tryFocus } = focus;

    // Finishes before it returns, focus included. mode: null, or 'leave', 'resume' or 'day' (the clock's day change).
    function render(mode = null) {
      const today = clock.today();
      const { key: focusKey, quiet, tapped } = focus.focusKeyForRender(mode);
      // A new day drops the struck rows and moves Upcoming todos into today, so a focus key may have nowhere to go back
      // to; so may the key saved on leaving, on a return (the clock's day-change render runs first, so the return's
      // render no longer sees the new day). Both fall back at the end of render.
      const fallBack = finishedDay !== today || mode === 'resume';

      const next = buildView(today);
      flushSync(() => {
        view = next;
        drawn += 1;
      });

      if (focusKey) focus.restoreFocus(focusKey, quiet);
      // Its row gone, without scrolling: from today's list, the nearest check-off where its row was (on a return, where
      // it was on leaving), else Upcoming, else +; from Upcoming (its todo may now be due today), the Upcoming summary
      // first, never the row.
      if (focusKey && !tapped && fallBack && document.activeElement === document.body) { // a tap's key: nothing had focus
        const opts = { preventScroll: true };
        if (focusKey.section !== 'upcoming' || !tryFocus(list.querySelector('.upcoming summary'), opts)) refocus(Math.max(focusKey.index ?? 0, 0), opts);
      }
    }

    // One timer for the notice line: first the short wait for the sheet to close, then the notice's time on screen.
    let noticeTimer;
    const undoBtn = () => document.getElementById('noticeUndo');
    function clearNotice() {
      clearTimeout(noticeTimer);
      notice = null;
    }
    function showNotice(n) {
      clearTimeout(noticeTimer);
      notice = n;
      noticeTimer = setTimeout(endNotice, n.deleted ? UNDO_MS : SAVED_MS);
    }
    // Not while Undo has keyboard focus: the button would vanish under the user.
    function endNotice() {
      if (undoBtn() && document.activeElement === undoBtn()) noticeTimer = setTimeout(endNotice, UNDO_MS);
      else notice = null;
    }
    // The newest notice wins. The one showing goes at once, so a stale Undo can't be tapped during the wait.
    function announce(n) {
      clearNotice();
      noticeTimer = setTimeout(() => showNotice(n), AFTER_SHEET_MS);
    }

    // Undo puts the deleted todo back. The button stays while that saves, so focus has somewhere to be and the
    // store's own render (which finds focus outside the list) moves nothing. A second tap meanwhile does nothing:
    // two saves could end differently, and the line would then say the wrong one.
    let undoing = false;
    document.getElementById('notice').addEventListener('click', async (e) => {
      const n = notice;
      if (!e.target.closest('#noticeUndo') || !n?.deleted || undoing) return;
      undoing = true;
      try {
        await store.restoreTodo(n.deleted);
      } catch (err) {
        console.error(err);
        showNotice({ ...n, text: "Couldn't undo." });
        return;
      } finally {
        undoing = false;
      }
      // From the keyboard, on to the todo that came back (scrolling to it), or as near as focus can get: its row may
      // be inside a closed Upcoming.
      if (undoBtn() && document.activeElement === undoBtn()) {
        const back = list.querySelector(`.row:not(.done)[data-id="${CSS.escape(n.deleted.id)}"] .task`);
        if (!tryFocus(back) && !tryFocus(list.querySelector('.upcoming summary'))) refocus(0);
      }
      if (notice === n) clearNotice();
    });

    function leave() {
      // The notice line empties when the app is left; a delete stands. (A delete still saving as the app is left
      // gives its notice on the way back; it is true, and its Undo works.) First of all here: focus on Undo moves to
      // the list, and the lines below then see to it like any other focus in the list.
      if (undoBtn() && document.activeElement === undoBtn()) refocus(0, { preventScroll: true });
      clearNotice();
      if (putAway(finished, away)) saveFinished(); // now: the page may not get another chance
      focus.leaveStruckRow();
      render('leave');
      focus.saveKey();
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') leave();
      else render('resume');
    });
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', (e) => { if (e.persisted) render('resume'); });

    list.addEventListener('toggle', (e) => {
      if (!e.target.matches('.upcoming details')) return;
      upcomingOpen = e.target.open; // for the next render; the details element has already opened or closed itself
      try { localStorage.setItem(OPEN_KEY, upcomingOpen ? '1' : '0'); } catch { /* storage unavailable */ }
    }, true); // toggle doesn't bubble

    document.addEventListener('planner:upcoming', (e) => {
      upcomingShown = e.detail.shown;
      render();
    });

    // Rows with an action in flight ignore further taps, so a double-tap can't complete twice.
    const busy = new Set();

    async function act(kind, li) {
      const id = li.dataset.id;
      if (busy.has(id)) return;
      busy.add(id);
      const index = checks().indexOf(li.querySelector('[data-act]'));
      try {
        if (kind === 'uncomplete') {
          // Put the todo back as it was before it was completed, keeping any edit made since,
          // then draw it unstruck. If it was deleted or rescheduled since, only the mark goes.
          const snap = finished.get(id) && reconcile(finished.get(id), store.todo(id), finishedDay);
          if (snap) {
            try {
              await store.restoreTodo(snap);
            } catch (err) {
              render(); // the row stays struck; keep focus in the list
              if (!list.contains(document.activeElement)) refocus(index);
              throw err;
            }
          }
          dropFinished(finished, away, id);
          saveFinished();
          render();
          if (!list.contains(document.activeElement)) refocus(index);
          return;
        }
        const before = kind === 'complete' ? store.todo(id) : null;
        if (before) {
          // Strike the row first: the store's change event re-renders before this call returns.
          finished.set(id, before);
          saveFinished();
          try { render(); } catch (err) { console.error(err); } // never skip the save below
        }
        try {
          await store[kind](id);
        } catch (err) {
          if (before) {
            dropFinished(finished, away, id);
            saveFinished();
            render();
          }
          throw err;
        }
        if (!before) refocus(index);
      } catch (err) {
        console.error(err);
      } finally {
        busy.delete(id);
      }
    }

    // Where keyboard focus goes after the edit sheet closes, if a save or delete redrew the list under it. Only one
    // unstruck row has a given id (a struck row is a finished snapshot; Upcoming rows are never struck), so that row
    // is the todo wherever a save moved it. Gone (deleted) or hidden (in a collapsed Upcoming): the Upcoming summary
    // if the Edit came from there, else the nearest check-off, as after Tomorrow or Skip. Only an Edit from a focused
    // row is recorded: on touch nothing had focus, and focus left on a far row would scroll the list on the next render.
    let edited = null; // { id, index }: the index among check-off buttons, -1 from Upcoming
    const sheetEl = document.getElementById('sheet');
    sheetEl?.addEventListener('close', () => {
      // The close event comes a moment after close(): one from a sheet already reopened is stale.
      if (sheetEl.open) return;
      const was = edited;
      edited = null;
      // Focus is lost (body) or left on a button inside the closed sheet.
      const lost = document.activeElement === document.body || sheetEl.contains(document.activeElement);
      if (!was || !lost) return;
      const opts = { preventScroll: true };
      if (tryFocus(list.querySelector(`.row:not(.done)[data-id="${CSS.escape(was.id)}"] .task`), opts)) return;
      if (was.index < 0 && tryFocus(list.querySelector('.upcoming summary'), opts)) return;
      refocus(Math.max(was.index, 0), opts);
    });

    // One native listener, not onclick on the rows: row-swipe.js swallows the click after a swipe in the capture phase.
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const li = btn.closest('.row');
      const kind = btn.dataset.act;
      if (kind === 'complete' || kind === 'uncomplete') focus.tapped(btn);
      // Focus on an action button moves to the todo itself before the row closes, so it has somewhere to be.
      const own = li.querySelector('.task');
      const focused = li.contains(document.activeElement);
      if (own && btn !== own && focused) own.focus({ preventScroll: true });
      li.classList.remove('swiped'); // any row action closes the row (Edit's sheet must not see an open row)
      if (kind === 'edit') {
        edited = focused ? { id: li.dataset.id, index: own ? checks().indexOf(own) : -1 } : null;
        document.dispatchEvent(new CustomEvent('planner:edit', { detail: { id: li.dataset.id } }));
      } else act(kind, li);
    });

    rowSwipe.init({ list });
    store.on((e) => {
      // An import replaces every todo, so today's check-offs go with the old ones: a struck row left behind could put
      // back a todo the backup doesn't have, and one the backup has would be drawn as done.
      // The notice goes too: its Undo would put an old todo into the imported data.
      if (e.type === 'import') { finished.clear(); away.clear(); saveFinished(); clearNotice(); }
      if (e.type === 'delete' && e.todo) announce({ text: deletedText(e.todo.title), deleted: e.todo });
      // Only the edit sheet adds and edits. With Upcoming off, a todo saved for a later day shows nowhere.
      if ((e.type === 'add' || e.type === 'edit') && !upcomingShown) {
        const today = clock.today();
        const saved = store.todo(e.ids[0]);
        const due = saved && effectiveDue(saved, today);
        if (due > today) announce({ text: `Saved for ${savedFor(due, today)}.` });
      }
      if (e.type !== 'backup') render();
    });
    // A day change is never the user's doing, so its render doesn't scroll. On a return across midnight it runs
    // before the return's own render (the clock listens first), with focus perhaps still on a row.
    clock.on(() => render('day'));
  });
</script>

<!-- --n sizes the strip and how far the task slides. -->
{#snippet row(r)}
  <li class={r.className} data-id={r.id} style:--n={r.actions.length || null}>
    <button type="button" class="task" data-act={r.act} aria-label={r.label}
      ><span class="title">{r.title}</span>{#if r.meta}<span class={r.metaClass}>{r.meta}</span>{/if}</button>
    {#if r.actions.length}
      <div class="actions">
        {#each r.actions as [act, name]}
          <button type="button" class="action" data-act={act} aria-label="{name}: {r.title}">{name}</button>
        {/each}
      </div>
    {/if}
  </li>
{/snippet}

{#snippet rows(items)}
  <ul>{#each items as r}{@render row(r)}{/each}</ul>
{/snippet}

{#snippet group(id, name, items)}
  <div class="group" role="group" aria-labelledby={id}>
    <h2 {id}>{name}</h2>
    {@render rows(items)}
  </div>
{/snippet}

<header class="head">
  <h1 id="date" aria-label={view.longDate}>
    <span id="dayNum" class="num" aria-hidden="true">{view.date.day}</span>
    <span class="when" aria-hidden="true"><span id="weekday" class="wk">{view.date.weekday}</span><span id="monthYear" class="mo">{view.date.monthYear}</span></span>
  </h1>
  <p id="count" class="secondary">{view.total ? `${view.done} of ${view.total}` : ''}</p>
  <div id="progress" class="progress" role="progressbar" aria-label="Done today" aria-valuenow={view.done} aria-valuemax={view.total} hidden={!view.total}
    ><span style:width={view.total ? `${(view.done / view.total) * 100}%` : '0'}></span></div>
  <button type="button" id="moreBtn" class="more-btn" aria-label="Options" aria-haspopup="dialog">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>
  </button>
</header>

<div id="banner" class="banner" hidden>
  <span id="bannerText"></span>
  <button type="button" id="bannerBtn" class="text-btn">Back up</button>
</div>

<main id="list" aria-label="Today">
  {#key drawn}
    <!-- One list: priority todos, then each group under its heading, then ungrouped todos. The section is always drawn,
         so the space above Upcoming (when shown) stays. -->
    <section class="today">
      {#if view.empty}<p class="empty">{view.empty}</p>{/if}
      {#if view.priority.length}{@render rows(view.priority)}{/if}
      {#each view.groups as g, i}{@render group(`group-${i}`, g.name, g.rows)}{/each}
      {#if view.ungrouped.length}{@render rows(view.ungrouped)}{/if}
    </section>
    {#if view.upcoming}
      {@const { open, count, days } = view.upcoming}
      <section class="upcoming">
        <details {open}>
          <summary aria-label={count ? `Upcoming, ${count} ${count === 1 ? 'todo' : 'todos'}` : null}>Upcoming{#if count}<span class="count">{count}</span>{/if}</summary>
          {#if !days.length}<p class="empty">Nothing coming up.</p>{/if}
          {#each days as day, i}{@render group(`upcoming-d${i}`, day.name, day.rows)}{/each}
        </details>
      </section>
    {/if}
  {/key}
</main>

<!-- The status region is always in the page and never hidden, or a screen reader may not announce what is put in it;
     only its words change. Undo sits outside it: a live region is read as plain text. -->
<div id="notice" class="notice" class:shown={notice}>
  <p id="noticeText" role="status">{#key notice}{notice?.text ?? ''}{/key}</p>
  {#if notice?.deleted}<button type="button" id="noticeUndo" class="text-btn" aria-label="Undo delete: {notice.deleted.title}">Undo</button>{/if}
</div>

<button type="button" id="addBtn" class="add-btn" aria-label="Add todo">
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
</button>
