import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { openRenderedPage, seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import { assertReadableFeedback } from "./readable-feedback.mjs";

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: readback feedback survives projection without changing intent or issuing writes`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => {
        window.feedbackFixture = await import("/tests/e2e/fixtures/description-editor.tsx");
      });
      for (const kind of ["Job", "Upload", "Providers"]) {
        for (const outcome of ["same", "different"]) {
          await page.evaluate(() => window.feedbackFixture.resetRecovery());
          const show = phase => page.evaluate(({ kind, phase }) =>
            window.feedbackFixture.showRecovery(kind, phase), { kind, phase });
          const initial = await show("idle");
          const field = page.getByRole("textbox", { name: `${kind} description`, exact: true });
          if (kind !== "Providers") await field.fill(initial.attempted);
          await show("unconfirmed");
          const status = kind === "Providers"
            ? page.getByRole("region", { name: "Job providers", exact: true }).getByRole("status")
            : kind === "Job" ? page.locator(`#${await field.getAttribute("aria-describedby")}`)
              : page.locator(".description-editor > p").first();
          const unknownFeedback = kind === "Providers" ? page.getByRole("alert").first() : status;
          await assertReadableFeedback(unknownFeedback);
          if (kind !== "Providers") assert.equal(await page.getByRole("button", { name: "Save description", exact: true }).isEnabled(), false);
          if (kind === "Providers") {
            // Exercise the workflow's failed-read transition, retaining uncertainty.
            await show("failed");
            await assertReadableFeedback(unknownFeedback);
            assert.equal(await page.getByRole("button", { name: "Load provider selection", exact: true }).isEnabled(), true);
          }
          const observed = await show(outcome);
          await assertReadableFeedback(status);
          if (kind !== "Upload") assert.equal(await status.getAttribute("role"), "status");
          if (observed.feedback !== null) {
            assert.equal(await status.innerText(), observed.feedback);
            assert.doesNotMatch(observed.feedback, /['‘’;]/u);
            // Guard the uncertainty claim without freezing the full sentence.
            // Reader review remains necessary to assess comprehension.
            assert.match(observed.feedback, /\b(?:unknown|unconfirmed|do not know|cannot confirm)\b/i,
              "A readback must keep the earlier save uncertainty explicit");
          }
          for (const dark of [false, true]) {
            await page.evaluate(dark => document.documentElement.classList.toggle("dark-mode", dark), dark);
            await assertReadableFeedback(status);
          }
          if (kind === "Providers") {
            const providers = page.getByRole("region", { name: "Job providers", exact: true });
            assert.deepEqual(await providers.getByRole("list", { name: "Selected providers", exact: true })
              .locator("li").evaluateAll(items => items.map(item => item.getAttribute("title"))), observed.providerRefs);
            assert.equal(await providers.getByRole("button", { name: "Edit provider selection", exact: true }).isEnabled(), true);
          } else {
            assert.equal(await field.inputValue(), observed.attempted, "A read must preserve unsent intent");
            assert.equal(await page.getByRole("button", { name: "Save description", exact: true }).isEnabled(), outcome !== "same");
            if (outcome !== "same") {
              await page.getByRole("button", { name: "Reset to saved description", exact: true }).click();
              assert.equal(await field.inputValue(), observed.current, "Reset must use the current observation");
              await page.getByRole("button", { name: "Restore attempted text to editor", exact: true }).click();
              assert.equal(await field.inputValue(), observed.attempted);
            }
          }
          assert.deepEqual(await page.evaluate(() => window.feedbackFixture.submittedWrites()), [], "Read, reset and restore must never resubmit a mutation");
          // Calibrate the general guard against the original false proof:
          // text exists and isVisible succeeds, but CSS clips all of it.
          await status.evaluate(element => element.classList.add("column-workspace__state-label"));
          try {
            await assert.rejects(assertReadableFeedback(status), /readable and accessible/);
          } finally {
            await status.evaluate(element => element.classList.remove("column-workspace__state-label"));
          }
          await show("idle");
          if (kind !== "Upload") assert.equal(await status.innerText(), "", "Completed feedback must clear with its owning state");
        }
      }
    } finally {
      await browser.close();
    }
  });
}
