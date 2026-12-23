<!-- The edit sheet: the whole form for one todo.
     Static markup only for now; the behaviour is still in js/features/sheet.js. See the contract in App.svelte. -->
<dialog id="sheet" aria-labelledby="sheetTitle" tabindex="-1" autofocus>
  <form id="sheetForm" class="sheet-body" novalidate>
    <header class="sheet-head">
      <h2 id="sheetTitle">Edit todo</h2>
      <button type="button" id="sheetDone" class="text-btn">Done</button>
    </header>

    <section>
      <div id="todoText" class="todo-text" contenteditable="plaintext-only" role="textbox" aria-label="Todo"
           data-placeholder="What needs doing?" spellcheck="false" autocorrect="off"
           autocapitalize="sentences" enterkeyhint="done"></div>
    </section>

    <section>
      <fieldset class="chips">
        <legend class="vh">Due</legend>
        <label class="chip"><input type="radio" name="due" value="today" checked><span>Today</span></label>
        <label class="chip"><input type="radio" name="due" value="tomorrow"><span>Tomorrow</span></label>
        <label class="chip"><input type="radio" name="due" value="weekend"><span>This weekend</span></label>
        <label class="chip chip-date"><input type="radio" name="due" value="date"><span id="dateLabel">Date…</span>
          <input type="date" id="dateInput" aria-label="Choose due date"></label>
      </fieldset>
    </section>

    <section>
      <fieldset class="field">
        <legend>Repeat</legend>
        <div class="seg seg-4">
          <label><input type="radio" name="repeat" value="never" checked><span>Never</span></label>
          <label><input type="radio" name="repeat" value="daily"><span>Daily</span></label>
          <label><input type="radio" name="repeat" value="weekdays"><span>Weekdays</span></label>
          <label><input type="radio" name="repeat" value="weekends"><span>Weekends</span></label>
          <label><input type="radio" name="repeat" value="weekly"><span>Weekly</span></label>
          <label><input type="radio" name="repeat" value="monthly"><span>Monthly</span></label>
          <label><input type="radio" name="repeat" value="yearly"><span>Yearly</span></label>
          <label><input type="radio" name="repeat" value="interval"><span>Every…</span></label>
        </div>
      </fieldset>
    </section>

    <section>
      <fieldset id="weekdays" class="chips" hidden><legend class="vh">Repeat on</legend></fieldset>
    </section>

    <section>
      <div id="intervalFields" hidden>
        <div class="interval">
          <label class="vh" for="intervalN">Number</label>
          <input id="intervalN" type="number" inputmode="numeric" min="1" max="365" step="1" value="2">
          <label class="vh" for="intervalUnit">Unit</label>
          <select id="intervalUnit"><option value="days">days</option><option value="weeks">weeks</option></select>
        </div>
        <p class="note">Counted from the day you finish it.</p>
      </div>
    </section>

    <section>
      <label class="select-wrap"><span class="vh">Group</span><select id="group" name="group"></select></label>
      <input id="newGroup" type="text" aria-label="New group name" placeholder="Group name" autocomplete="off" maxlength="40" enterkeyhint="done" hidden>
    </section>

    <section>
      <label class="chip"><input type="checkbox" id="priority" name="priority"><span>Top priority</span></label>
    </section>

    <p id="formError" class="error" role="alert" hidden></p>

    <div class="sheet-actions">
      <button type="submit" id="submitBtn" class="primary">Save</button>
      <button type="button" id="deleteBtn" class="text-btn danger">Delete</button>
      <button type="button" id="cancelBtn" class="text-btn" hidden>Cancel</button>
    </div>
  </form>
</dialog>
