import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

async function openSubmission(browser, viewport) {
  const page = await browser.newPage({ viewport });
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
  for (const viewport of [{ width: 390, height: 700 }, { width: 700, height: 390 }]) {
    const scenario = `${browserType.name()} ${viewport.width}x${viewport.height}`;

    test(`${scenario}: tray does not visibly overlap job submission after scrolling`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const { page, button } = await openSubmission(browser, viewport);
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
