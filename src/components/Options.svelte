<!-- The Options screen. The Backup and Badge blocks and the dialog itself are run by js/features (more, storage, badge), so
     their markup is static here. Show Upcoming and the App block are this component's own. -->
<script>
  import { updater } from '../js/app-updater.js';
  import GroupsBlock from './GroupsBlock.svelte';

  const { store, clock } = $props();

  const version = document.querySelector('meta[name="planner-version"]')?.content || 'dev';

  // Whether the list shows Upcoming, remembered on this device only. Shown unless turned off. Today redraws on the event.
  const SHOW_KEY = 'planner:showUpcoming';
  let shownAtLaunch = true;
  try { shownAtLaunch = localStorage.getItem(SHOW_KEY) !== '0'; } catch { /* storage unavailable */ }

  function switchUpcoming(e) {
    const shown = e.currentTarget.checked;
    try { localStorage.setItem(SHOW_KEY, shown ? '1' : '0'); } catch { /* storage unavailable */ }
    document.dispatchEvent(new CustomEvent('planner:upcoming', { detail: { shown } }));
  }

  // Check for updates only reports. When a version is ready the button becomes Update now, which closes this screen
  // first: the updater switches nothing under an open dialog, this one included. An answer that comes after the screen
  // was closed is dropped, and closing clears the last one.
  const ANSWERS = {
    checking: 'Checking…',
    ready: 'A new version is ready.',
    latest: 'You have the latest version.',
    failed: "Couldn't check. Try again when you're online.",
  };
  let dialog;
  let answer = $state('');
  let asked = 0;

  async function pressUpdate() {
    if (answer === 'ready') {
      dialog.close();
      updater.apply();
      return;
    }
    const mine = ++asked;
    answer = 'checking';
    const got = await updater.checkNow();
    if (mine === asked) answer = got;
  }

  function closed() {
    asked += 1;
    answer = '';
  }
</script>

<dialog bind:this={dialog} onclose={closed} id="more" class="screen" aria-labelledby="moreTitle">
  <div class="sheet-body">
    <header class="sheet-head">
      <h2 id="moreTitle">Options</h2>
      <button type="button" id="moreDone" class="text-btn">Done</button>
    </header>

    <GroupsBlock {store} {clock} />

    <section aria-labelledby="listHead" class="block">
      <h3 id="listHead">List</h3>
      <label class="chip"><input type="checkbox" id="showUpcoming" checked={shownAtLaunch} onchange={switchUpcoming}><span>Show Upcoming</span></label>
    </section>

    <section id="badgeBlock" aria-labelledby="badgeHead" class="block" hidden>
      <h3 id="badgeHead">Badge</h3>
      <p id="badgeStatus" class="secondary" role="status"></p>
      <div class="btn-row">
        <button type="button" id="badgeBtn" class="action">Turn on</button>
      </div>
      <p id="badgeError" class="error" role="alert" hidden></p>
      <p id="badgeSilent" class="error" role="status" hidden></p>
    </section>

    <section aria-labelledby="backupHead" class="block">
      <h3 id="backupHead">Backup</h3>
      <p id="backupStatus" class="secondary"></p>
      <div class="btn-row">
        <button type="button" id="exportBtn" class="primary">Back up</button>
        <button type="button" id="importBtn" class="action">Import backup</button>
      </div>
      <input type="file" id="importFile" accept=".json,application/json" hidden>
      <p id="importNote" class="secondary" role="status"></p>
      <p id="importError" class="error" role="alert" hidden></p>
      <p id="storageStatus" class="secondary"></p>
    </section>

    <section aria-labelledby="appHead" class="block">
      <h3 id="appHead">App</h3>
      <p id="versionLine" class="secondary">Version {version}</p>
      <div class="btn-row">
        <button type="button" id="updateBtn" class="action" hidden={!updater.supported} onclick={pressUpdate}>{answer === 'ready' ? 'Update now' : 'Check for updates'}</button>
      </div>
      <p id="updateNote" class="secondary" role="status">{ANSWERS[answer] ?? ''}</p>
    </section>
  </div>
</dialog>
