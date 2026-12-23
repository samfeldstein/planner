<!-- The Groups block on the Options screen: rename in place, reorder, delete with a confirm.
     Deleting a group leaves its todos ungrouped, in their sections. Groups are created from the Add sheet.
     See the contract in App.svelte. -->
<script>
  import { flushSync, onMount } from 'svelte';
  import { sortGroups } from '../js/core/model.js';
  import { confirmDialog } from '../js/ui/confirm.js';

  const { store } = $props();

  const saved = () => sortGroups(store.groups());
  let groups = $state.raw(saved());
  let error = $state('');
  let list;

  const showError = (text) => flushSync(() => { error = text; });

  // The fields' text is written by hand, not bound, so a redraw can't overwrite what is being typed.
  // A focused field keeps what is typed, but takes the saved name once it matches up to spaces (after a save).
  function writeNames() {
    groups.forEach((g, i) => {
      const input = list.children[i].querySelector('input');
      if (input !== document.activeElement || input.value.trim() === g.name) input.value = g.name;
    });
  }

  // Rows are keyed by id, so after a rename the field with focus, and the keyboard, stay put (the form bar's next
  // arrow fires change on the field it leaves).
  function render() {
    flushSync(() => { groups = saved(); });
    writeNames();
  }

  async function rename(e, id) {
    const input = e.currentTarget;
    showError('');
    try {
      await store.renameGroup(id, input.value);
    } catch (err) {
      showError(err.message);
      // Back to the saved name, even with focus still in the field (Return fires change without leaving it).
      const group = store.groups().find((g) => g.id === id);
      if (group) input.value = group.name;
      render();
    }
  }

  async function move(e, id, delta) {
    const btn = e.currentTarget;
    showError('');
    try {
      await store.moveGroup(id, delta);
    } catch {
      showError("Couldn't reorder. Try again.");
      return;
    }
    // Moving the row can drop focus; put it back on the arrow used, or on the other one at the end of the list.
    const arrow = btn.disabled ? btn.parentElement.querySelector('[data-act="up"]:not(:disabled), [data-act="down"]:not(:disabled)') : btn;
    arrow?.focus();
  }

  async function remove({ id, name }) {
    showError('');
    const ok = await confirmDialog({
      title: `Delete ${name}?`,
      message: 'Its todos stay in their sections, without a group.',
      action: 'Delete group',
      danger: true,
    });
    if (!ok) return;
    try {
      await store.deleteGroup(id);
    } catch {
      showError("Couldn't delete the group. Try again.");
    }
  }

  onMount(() => {
    writeNames();
    store.on((e) => { if (['group', 'undo', 'import'].includes(e.type)) render(); });
  });
</script>

<section aria-labelledby="groupsHead" class="block">
  <h3 id="groupsHead">Groups</h3>
  <p id="groupsEmpty" class="secondary" hidden={groups.length > 0}>No groups yet. Create one from the Add sheet.</p>
  <ul id="groupsList" class="groups" bind:this={list}>
    {#each groups as g, i (g.id)}
      <li data-id={g.id}>
        <input type="text" aria-label="Group name: {g.name}" autocomplete="off" maxlength="40" onchange={(e) => rename(e, g.id)}>
        <button type="button" class="text-btn" data-act="up" aria-label="Move up {g.name}" disabled={i === 0} onclick={(e) => move(e, g.id, -1)}>Up</button>
        <button type="button" class="text-btn" data-act="down" aria-label="Move down {g.name}" disabled={i === groups.length - 1} onclick={(e) => move(e, g.id, 1)}>Down</button>
        <button type="button" class="text-btn danger" data-act="delete" aria-label="Delete group {g.name}" onclick={() => remove(g)}>Delete</button>
      </li>
    {/each}
  </ul>
  <p id="groupsError" class="error" role="alert" hidden={!error}>{error}</p>
</section>
