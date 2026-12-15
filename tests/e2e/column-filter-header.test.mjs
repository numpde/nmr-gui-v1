import assert from "node:assert/strict";
import test from "node:test";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: column filters expand inside a stable header and release it on blur`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      page.setDefaultTimeout(5000);
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      for (const id of ["uploads", "jobs"]) {
        const column = page.locator(`[data-workspace-column="${id}"]`);
        const input = column.getByRole("combobox");
        for (const width of [256, 320, 520]) {
          await page.locator(".column-workspace").evaluate((element, value) => {
            element.style.setProperty("--column-workspace-column-width", `${value}px`);
          }, width);
          await input.blur();
          const before = await geometry(column);
          assert(before.filter.left >= before.heading.right, `filter follows the column heading: ${JSON.stringify(before)}`);
          assert(before.filter.right <= before.actions.left, `filter precedes the control buttons: ${JSON.stringify(before)}`);
          assert(before.filter.scrollWidth <= before.filter.width + 1, "the compact filter fits its header track");
          await input.focus();
          const focused = await geometry(column);
          assert(Math.abs(focused.filter.left - focused.header.left - focused.padding) < 1, "focused filter starts at the header content edge");
          assert(Math.abs(focused.filter.right - focused.header.right + focused.padding) < 1, "focused filter fills the header content width");
          assert.equal(focused.header.height, before.header.height, "focus does not resize the header");
          assert.equal(focused.body.top, before.body.top, "focus does not move the collection");
          await input.fill("spectrum");
          await input.press("Escape");
          assert.equal(await input.evaluate(element => element === document.activeElement), false, "Escape exits a filter with no open list");
          assert.equal(await input.inputValue(), "spectrum", "Escape keeps the filter query");
          const populated = await geometry(column);
          assert(populated.filter.scrollWidth <= populated.filter.width + 1, "a populated compact filter fits with its clear action");
          await column.getByRole("button", { name: "Clear filter" }).click();
          assert.equal(await input.inputValue(), "");
          assert.equal(await input.evaluate(element => element === document.activeElement), false,
            "clearing a blurred filter must not focus it");
          assert.equal((await geometry(column)).filter.width, before.filter.width,
            "clearing a blurred filter keeps the header compact");
          await input.focus();
          await input.fill("spectrum");
          await column.getByRole("button", { name: "Clear filter" }).click();
          assert.equal(await input.evaluate(element => element === document.activeElement), true, "clearing retains the input's focus");
          assert.equal(await input.inputValue(), "", "the pointer clear action clears the query");
          assert.equal((await geometry(column)).filter.width, focused.filter.width, "clearing retains the expanded header");
          await input.blur();
          const restored = await geometry(column);
          assert.equal(restored.filter.width, before.filter.width, "blur restores the compact filter");
        }
      }
      const jobs = page.locator('[data-workspace-column="jobs"]');
      const input = jobs.getByRole("combobox");
      await input.fill("spectrum");
      await input.press("Tab");
      assert.equal(await jobs.getByRole("button", { name: "Add job" }).evaluate(element => element === document.activeElement), true,
        "Tab reaches the next action and collapses the filter before that action receives visible focus");
      const action = await jobs.getByRole("button", { name: "Add job" }).boundingBox();
      const filter = await jobs.locator(".column-workspace__filter").boundingBox();
      assert(filter.x + filter.width <= action.x, "the focused action is not covered by the filter");
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/opaque-identifier.tsx");
        fixture.showFilteredCollection(1, ["nmr", "other"]);
      });
      const suggestedInput = page.getByRole("combobox", { name: "Filter" });
      await suggestedInput.fill("nm");
      await page.getByRole("option", { name: "nmr" }).waitFor();
      await suggestedInput.press("Escape");
      await page.getByRole("listbox").waitFor({ state: "detached" });
      assert.equal(await suggestedInput.getAttribute("aria-expanded"), "false");
      assert.equal(await page.getByRole("listbox").count(), 0, "the first Escape removes the suggestions list");
      assert.equal(await suggestedInput.evaluate(element => element === document.activeElement), true,
        "the Escape that dismisses suggestions must not also blur the input");
      assert.equal(await suggestedInput.inputValue(), "nm");
      await suggestedInput.press("Escape");
      assert.equal(await suggestedInput.evaluate(element => element === document.activeElement), false);
      assert.equal(await suggestedInput.inputValue(), "nm");
      for (const method of ["pointer", "keyboard", "already typed"]) {
        await page.evaluate(async () => {
          const fixture = await import("/tests/e2e/fixtures/opaque-identifier.tsx");
          fixture.showFilteredCollection(1, ["nmr", "other"]);
        });
        const field = page.getByRole("combobox", { name: "Filter" });
        const trigger = page.locator('button[aria-label="Show suggestions"]');
        await field.fill(method === "already typed" ? "nmr" : "nm");
        await page.getByRole("option", { name: "nmr" }).waitFor();
        if (method === "keyboard") { await field.press("ArrowDown"); await field.press("Enter"); }
        else await page.getByRole("option", { name: "nmr" }).click();
        assert.equal(await field.inputValue(), "nmr");
        await trigger.waitFor({ state: "detached" });
        // Establish closure before checking whether refocus reopens the accepted choice.
        await page.getByRole("listbox").waitFor({ state: "detached" });
        assert.equal(await trigger.count(), 0, `${method}: a chosen suggestion hides the dropdown button`);
        await field.press("Escape");
        await field.focus();
        await field.press("ArrowDown");
        assert.equal(await page.getByRole("listbox").count(), 0, `${method}: refocusing does not reopen an unedited choice`);
        await field.press("End");
        await field.press("Backspace");
        assert.equal(await field.inputValue(), "nm", "the first edit changes the accepted text");
        await trigger.waitFor();
        assert.equal(await trigger.count(), 1, "editing restores available suggestions");
        await page.getByRole("option", { name: "nmr" }).waitFor();
        await field.fill("no-match");
        await trigger.waitFor({ state: "detached" });
        assert.equal(await trigger.count(), 0, "no matches hides the button instead of disabling it");
      }
    } finally {
      await browser.close();
    }
  });
}

async function geometry(column) {
  return column.evaluate(element => {
    const header = element.querySelector(".column-workspace__header");
    const filter = header.querySelector(".column-workspace__filter");
    const rect = node => node.getBoundingClientRect().toJSON();
    return { header: rect(header), heading: rect(header.querySelector(".column-workspace__heading")),
      filter: { ...rect(filter), scrollWidth: filter.scrollWidth }, actions: rect(header.querySelector(".column-workspace__actions")),
      body: rect(element.querySelector(".column-workspace__body")), padding: Number.parseFloat(getComputedStyle(header).paddingInlineStart) };
  });
}
