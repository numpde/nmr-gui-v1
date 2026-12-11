import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";

for (const browserType of workspaceBrowsers) {
  for (const kind of ["references", "collection-feedback", "action-feedback"]) {
    test(`${browserType.name()}: column descendants keep vertical scrolling local (${kind})`, {
      timeout: 60_000
    }, async () => {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1076, height: 841 } });
        await seedRecentlySeenWelcome(page);
        await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
        await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
        await page.evaluate(async kind => {
          const fixture = await import("/tests/e2e/fixtures/layout-containment.tsx");
          fixture.showColumnContainment(kind);
        }, kind);

        const violations = [];
        for (const fontSize of [16, 24]) {
          await page.evaluate(size => {
            document.documentElement.style.fontSize = `${size}px`;
          }, fontSize);
          for (const viewport of [
            { width: 1076, height: 841 },
            { width: 1076, height: 500 },
            { width: 700, height: 500 },
            { width: 1076, height: 841 }
          ]) {
            await page.setViewportSize(viewport);
            for (const position of ["top", "middle", "bottom", "focus-last", "top"]) {
              const layout = await page.evaluate(async position => {
                const outer = document.querySelector(".column-workspace-viewport");
                const bodies = [...document.querySelectorAll(".column-workspace__body")];
                for (const body of bodies) {
                  if (position === "focus-last") {
                    body.querySelector("article:last-child button")?.focus();
                  } else {
                    const fraction = position === "bottom" ? 1 : position === "middle" ? 0.5 : 0;
                    body.scrollTop = fraction * (body.scrollHeight - body.clientHeight);
                  }
                }
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const documentScroller = document.scrollingElement;
                return {
                  outer: { height: outer.clientHeight, scrollHeight: outer.scrollHeight, top: outer.scrollTop },
                  document: { height: documentScroller.clientHeight, scrollHeight: documentScroller.scrollHeight, top: documentScroller.scrollTop },
                  horizontalPanning: outer.scrollWidth > outer.clientWidth,
                  columns: bodies.map(body => ({ height: body.clientHeight, scrollHeight: body.scrollHeight, top: body.scrollTop }))
                };
              }, position);
              const context = { kind, fontSize, viewport, position, layout };
              assert.ok(layout.horizontalPanning, `The fixture must exercise horizontal panning: ${JSON.stringify(context)}`);
              assert.ok(layout.columns.every(column => column.scrollHeight > column.height),
                `The fixture must contain overflowing columns: ${JSON.stringify(context)}`);
              if (position === "middle" || position === "bottom") {
                assert.ok(layout.columns.every(column => column.top > 0),
                  `Column scrolling must remain usable: ${JSON.stringify(context)}`);
              }
              if ([layout.outer, layout.document].some(owner =>
                owner.scrollHeight > owner.height + 1 || Math.abs(owner.top) > 1
              )) violations.push(context);
            }
          }
        }
        assert.equal(violations.length, 0,
          `Column descendants must not enlarge or vertically displace outer scroll owners. ${JSON.stringify({ count: violations.length, examples: violations.slice(0, 4) })}`);
      } finally {
        await browser.close();
      }
    });
  }
}
