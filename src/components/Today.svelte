<!-- Everything inside #app: the date, the count, the backup banner, the list and the + button.
     Static markup only for now; the list's behaviour is still in js/features/today-view.js. See the contract in App.svelte. -->
<header class="head">
  <h1 id="date">
    <span id="dayNum" class="num" aria-hidden="true"></span>
    <span class="when" aria-hidden="true"><span id="weekday" class="wk"></span><span id="monthYear" class="mo"></span></span>
  </h1>
  <p id="count" class="secondary"></p>
  <div id="progress" class="progress" role="progressbar" aria-label="Done today" hidden><span></span></div>
  <button type="button" id="moreBtn" class="more-btn" aria-label="Options" aria-haspopup="dialog">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>
  </button>
</header>

<div id="banner" class="banner" hidden>
  <span id="bannerText"></span>
  <button type="button" id="bannerBtn" class="text-btn">Back up</button>
</div>

<main id="list" aria-label="Today"></main>

<button type="button" id="addBtn" class="add-btn" aria-label="Add todo">
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
</button>
