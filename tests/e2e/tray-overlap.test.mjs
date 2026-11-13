import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

async function openSubmission(browser, viewport) {
  const page = await browser.newPage({ viewport });
  await seedRecentlySeenWelcome(page);
  await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    window.trayOverlap = await import("/tests/e2e/fixtures/tray-overlap.tsx");
    window.trayOverlap.show();
  });
  const button = page.getByRole("button", { name: "Create job", exact: true });
  await button.waitFor({ state: "attached" });
  const scroll = await page.evaluate(() => {
    const viewport = document.querySelector(".column-workspace-viewport");
    const column = document.querySelector('[data-workspace-column="job-details"]');
    viewport.scrollLeft = column.offsetLeft;
    const body = column.querySelector(".column-workspace__body");
    body.scrollTop = body.scrollHeight;
    return { horizontal: viewport.scrollLeft, vertical: body.scrollTop };
  });
  assert.ok(scroll.horizontal > 0 && scroll.vertical > 0,
    "Scenario must exercise both workspace panning and column scrolling");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bounds = await button.boundingBox();
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, "Submission control must have a visible footprint");
  assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width &&
    bounds.y + bounds.height <= viewport.height, "Submission control must be inside the viewport");
  return { page, button, bounds };
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: card surfaces keep the tray visible while nested actions remain protected`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 700, height: 390 } });
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        window.trayOverlap = await import("/tests/e2e/fixtures/tray-overlap.tsx");
        window.trayOverlap.showCardOverlap();
      });
      await page.locator(".column-workspace__interactive-card").evaluate(card => {
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        Object.assign(card.style, { position: "fixed", left: `${tray.left}px`,
          top: `${tray.top - 90}px`, width: "260px", height: "140px" });
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator(".preference-control-dock").getAttribute("data-overlapping"), "false",
        "A selectable card's corner must not hide the tray");
      assert.equal(await page.getByRole("button", { name: "Select result", exact: true }).evaluate(button => {
        const card = button.getBoundingClientRect();
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        return card.left < tray.right && card.right > tray.left && card.top < tray.bottom && card.bottom > tray.top;
      }), true, "The full-card activation footprint must overlap the tray");
      const point = await page.getByRole("button", { name: "Result action", exact: true }).evaluate(button => {
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        Object.assign(button.style, { position: "fixed", left: `${tray.left}px`, top: `${tray.top}px` });
        const bounds = button.getBoundingClientRect();
        return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      await page.mouse.click(point.x, point.y);
      assert.equal(await page.evaluate(() => window.trayOverlap.submissionCount()), 1,
        "Excluding card activation must still protect its nested action from interception");
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: focusable preview content does not hide the tray`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const { page } = await openSubmission(browser, { width: 700, height: 390 });
      await page.locator('[data-workspace-column="job-details"] .column-workspace__body').evaluate(body => { body.scrollTop = 0; });
      await page.waitForFunction(() => {
        const tray = document.querySelector(".preference-control-dock");
        return tray.dataset.overlapping === "false" && getComputedStyle(tray).opacity === "1";
      });
      await page.evaluate(() => {
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        const preview = document.createElement("pre");
        preview.tabIndex = 0;
        preview.textContent = "Scrollable result preview";
        Object.assign(preview.style, { position: "fixed", margin: "0", left: `${tray.left}px`,
          top: `${tray.top}px`, width: "260px", height: "120px", overflow: "auto" });
        document.querySelector("main").append(preview);
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator(".preference-control-dock").getAttribute("data-overlapping"), "false",
        "Keyboard scrolling support must not turn the whole preview into a protected action");
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: open About links fade with the tray and preserve workspace clicks`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const { page, bounds } = await openSubmission(browser, { width: 700, height: 390 });
      const body = page.locator('[data-workspace-column="job-details"] .column-workspace__body');
      const trigger = page.getByRole("button", { name: "About", exact: true });
      const links = page.getByRole("navigation", { name: "About links" });
      await body.evaluate(body => { body.scrollTop = 0; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");
      await trigger.click();
      await body.evaluate(body => { body.scrollTop = body.scrollHeight; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      assert.equal(await links.evaluate(menu => menu.checkVisibility({ checkOpacity: true })), false,
        "The open links must fade along with the tray");
      await page.mouse.click(bounds.x + bounds.width * 0.75, bounds.y + bounds.height / 2);
      assert.equal(await page.evaluate(() => window.trayOverlap.submissionCount()), 1);
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
      await body.evaluate(body => { body.scrollTop = 0; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");
      await trigger.click();
      await page.keyboard.press("Tab");
      const app = page.getByRole("link", { name: "About this app (opens in a new tab)", exact: true });
      assert.equal(await app.evaluate(link => document.activeElement === link), true);
      await body.evaluate(body => { body.scrollTop = body.scrollHeight; });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await links.evaluate(menu => menu.checkVisibility({ checkOpacity: true })), true,
        "Keyboard use must keep the disclosed links visible");
      await page.keyboard.press("Escape");
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
      assert.equal(await trigger.evaluate(button => document.activeElement === button), true);
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: new controls hide the tray without flickering at their edge`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const { page } = await openSubmission(browser, { width: 700, height: 390 });
      await page.locator('[data-workspace-column="job-details"] .column-workspace__body').evaluate(body => { body.scrollTop = 0; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");
      await page.evaluate(() => {
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        const control = document.createElement("button");
        control.textContent = "New workspace action";
        control.id = "new-workspace-action";
        Object.assign(control.style, {
          position: "fixed", left: `${tray.left}px`, top: `${tray.top}px`,
          width: "32px", height: "32px"
        });
        document.querySelector("main").append(control);
      });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      const stayedHidden = await page.evaluate(async () => {
        const tray = document.querySelector(".preference-control-dock");
        const control = document.querySelector("#new-workspace-action");
        const edge = tray.getBoundingClientRect().top;
        let hidden = true;
        for (let frame = 0; frame < 30; frame += 1) {
          control.style.top = `${edge - 32 + (frame % 2 ? 2 : -2)}px`;
          await new Promise(resolve => requestAnimationFrame(resolve));
          hidden &&= getComputedStyle(tray).opacity === "0";
        }
        return hidden;
      });
      assert.equal(stayedHidden, true, "Crossing the collision edge by two pixels must not flash the tray");
      await page.locator("#new-workspace-action").evaluate(control => { control.remove(); });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");

      await page.evaluate(() => {
        const tray = document.querySelector(".preference-control-dock").getBoundingClientRect();
        const clip = document.createElement("div");
        Object.assign(clip.style, { position: "fixed", top: "0", left: `${tray.left}px`,
          width: "100px", height: "20px", overflow: "hidden" });
        const control = document.createElement("button");
        control.textContent = "Clipped action";
        Object.assign(control.style, { position: "absolute", top: `${tray.top}px`,
          left: "0", width: "32px", height: "32px" });
        clip.append(control);
        document.querySelector("main").append(clip);
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator(".preference-control-dock").evaluate(tray => getComputedStyle(tray).opacity), "1",
        "A control clipped out of its scrollport must not hide the tray");
    } finally {
      await browser.close();
    }
  });

  test(`${browserType.name()}: tray fades on overlap, returns over text, and remains keyboard accessible`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const { page } = await openSubmission(browser, { width: 700, height: 390 });
      const tray = page.locator(".preference-control-dock");
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      assert.equal(await tray.evaluate(element => getComputedStyle(element).transitionProperty), "opacity");

      await page.keyboard.press("Tab");
      assert.equal(await page.getByRole("button", { name: "About", exact: true }).evaluate(button => document.activeElement === button), true);
      assert.equal(await tray.evaluate(element => getComputedStyle(element).opacity), "1",
        "Keyboard focus must reveal the tray immediately");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      assert.equal(await page.getByRole("button", { name: "Theme mode light. Activate dark." }).evaluate(button => document.activeElement === button), true);

      await page.locator("main").focus();
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      await page.locator('[data-workspace-column="job-details"] .column-workspace__body').evaluate(body => { body.scrollTop = 0; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");
      assert.equal(await page.getByText("Earlier job details").isVisible(), true,
        "Ordinary text under the tray must not keep it hidden");

      await page.getByRole("button", { name: "Theme mode light. Activate dark." }).click();
      await page.locator('[data-workspace-column="job-details"] .column-workspace__body').evaluate(body => { body.scrollTop = body.scrollHeight; });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      assert.equal(await page.getByRole("button", { name: "Theme mode dark. Activate system." }).evaluate(button => document.activeElement === button), true,
        "Pointer focus must not pin the tray over workspace controls");
      await page.setViewportSize({ width: 1200, height: 390 });
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "1");
    } finally {
      await browser.close();
    }
  });

  test(`${browserType.name()}: reduced motion disables the tray fade`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const { page } = await openSubmission(browser, { width: 700, height: 390 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const tray = page.locator(".preference-control-dock");
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".preference-control-dock")).opacity === "0");
      assert.equal(await tray.evaluate(element => getComputedStyle(element).transitionDuration), "0s");
      assert.equal(await tray.evaluate(element => getComputedStyle(element).pointerEvents), "none");
    } finally {
      await browser.close();
    }
  });

  for (const viewport of [{ width: 390, height: 700 }, { width: 700, height: 390 }]) {
    const scenario = `${browserType.name()} ${viewport.width}x${viewport.height}`;

    test(`${scenario}: tray does not visibly overlap job submission after scrolling`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const { page, button } = await openSubmission(browser, viewport);
        await page.locator(".preference-control-dock").evaluate(async tray => {
          await Promise.all(tray.getAnimations().map(animation => animation.finished));
        });
        const overlaps = await button.evaluate(button => {
          const action = button.getBoundingClientRect();
          return [...document.querySelectorAll('.preference-control-dock .preference-control')]
            .filter(control => control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
            .filter(control => {
              const tray = control.getBoundingClientRect();
              return action.left < tray.right && action.right > tray.left &&
                action.top < tray.bottom && action.bottom > tray.top;
            }).map(control => control.getAttribute("aria-label"));
        });
        assert.deepEqual(overlaps, [], `Tray controls cover Create job: ${overlaps.join(", ")}`);
      } finally {
        await browser.close();
      }
    });

    test(`${scenario}: tray does not intercept a job submission click`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const { page, bounds } = await openSubmission(browser, viewport);
        // Click the rendered control directly: locator.click() can scroll it away
        // from an obstruction, concealing the interception being tested.
        const point = { x: bounds.x + bounds.width * 0.75, y: bounds.y + bounds.height / 2 };
        const hit = await page.evaluate(({ x, y }) => {
          const target = document.elementFromPoint(x, y);
          return target?.closest("[aria-label]")?.getAttribute("aria-label") ?? target?.tagName;
        }, point);
        await page.mouse.click(point.x, point.y);
        assert.equal(await page.evaluate(() => window.trayOverlap.submissionCount()), 1,
          `Clicking the visible Create job footprint must submit exactly once; hit ${hit}`);
      } finally {
        await browser.close();
      }
    });

    test(`${scenario}: tray visibility does not oscillate during small column scrolls`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const { page } = await openSubmission(browser, viewport);
        const transitions = await page.evaluate(async () => {
          const body = document.querySelector('[data-workspace-column="job-details"] .column-workspace__body');
          const controls = [...document.querySelectorAll('.preference-control-dock .preference-control')];
          const visible = () => controls.some(control =>
            control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
          const bottom = body.scrollTop;
          let previous = visible();
          let changes = 0;
          // Small scrolls keep the submission row in the same viewport region.
          // Observe every rendered frame, including time after scrolling stops.
          for (let frame = 0; frame < 45; frame += 1) {
            if (frame < 20) body.scrollTop = bottom - (frame % 2 ? 2 : 0);
            await new Promise(resolve => requestAnimationFrame(resolve));
            const current = visible();
            if (current !== previous) changes += 1;
            previous = current;
          }
          return changes;
        });
        assert.ok(transitions <= 1, `Tray visibility toggled ${transitions} times during small column scrolls`);
      } finally {
        await browser.close();
      }
    });
  }
}
