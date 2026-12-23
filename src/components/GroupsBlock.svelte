<!-- The Groups block on the Options screen.
     Static markup only for now; the behaviour is still in js/features/groups.js. See the contract in App.svelte. -->
<section aria-labelledby="groupsHead" class="block">
  <h3 id="groupsHead">Groups</h3>
  <p id="groupsEmpty" class="secondary">No groups yet. Create one from the Add sheet.</p>
  <ul id="groupsList" class="groups"></ul>
  <p id="groupsError" class="error" role="alert" hidden></p>
</section>
