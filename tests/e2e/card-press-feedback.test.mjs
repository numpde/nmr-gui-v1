import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";
import { assertStableLayout } from "./layout-stability.mjs";

const COLUMN_WORKSPACE_URL = "http://127.0.0.1:8080/v1b";

test("semantic and keyboard-focusable controls use application-owned tap feedback", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 }
    });
    await seedRecentlySeenWelcome(page);
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "load" });
    const controls = await page.evaluate(() => {
      const fixtures = [
        Object.assign(document.createElement("a"), { href: "#fixture" }),
        document.createElement("button"),
        document.createElement("input"),
        document.createElement("select"),
        document.createElement("summary"),
        document.createElement("textarea"),
        Object.assign(document.createElement("span"), { tabIndex: 0 })
      ];
      document.body.append(...fixtures);
      return fixtures.map((control) => ({
        element: control.outerHTML,
        tapHighlightColor: getComputedStyle(control)
          .getPropertyValue("-webkit-tap-highlight-color")
      }));
    });

    for (const control of controls) {
      assert.equal(
        control.tapHighlightColor,
        "rgba(0, 0, 0, 0)",
        `${control.element} retained browser-default tap feedback`
      );
    }
  } finally {
    await browser.close();
  }
});

test("clickable cards share immediate press feedback without moving layout", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 }
    });
    const page = await context.newPage();
    await seedRecentlySeenWelcome(page);
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "load" });
    await installCardFixtures(page);

    const rest = await cardPresentation(page, "interactive");
    const actionRest = await interactiveCardActionPresentation(page);
    assert.ok(actionRest.activation.width > 0);
    assert.ok(actionRest.activation.height > 0);
    assert.ok(actionRest.activation.left <= actionRest.content.left);
    assert.ok(actionRest.activation.right >= actionRest.content.right);
    assert.ok(actionRest.activation.right >= actionRest.actions.right);
    assert.ok(actionRest.activation.top <= actionRest.content.top);
    assert.notEqual(actionRest.actionTapHighlightColor, "rgba(0, 0, 0, 0)");
    assert.ok(actionRest.activation.bottom >= actionRest.content.bottom);
    assert.ok(actionRest.activation.bottom <= actionRest.card.bottom);
    assert.ok(actionRest.activation.left >= actionRest.card.left);
    assert.ok(actionRest.activation.top >= actionRest.card.top);
    const card = page.locator("[data-test-card=interactive]");
    await assertStableLayout({
      action: card.locator("[data-test-card-action]"),
      toolbar: card.locator("[data-card-actions]"),
      card
    }, () => card.locator("[data-test-card-action]").evaluate((action) => {
      action.classList.add("armed-destructive-action");
    }), "Arming a card action");
    const actionArmed = await interactiveCardActionPresentation(page);
    assert.notEqual(actionArmed.backgroundColor, actionRest.backgroundColor);
    await page.locator("[data-test-card=interactive]").evaluate((card) => {
      card.dataset.pressed = "true";
    });
    const pressed = await cardPresentation(page, "interactive");
    const selectedBorderChannels = colorChannels(rest.borderColor);

    assert.ok(!rest.boxShadow.includes("inset"));
    assert.ok(pressed.boxShadow.includes("inset"));
    assert.equal(selectedBorderChannels.length, 1);
    assert.ok(!colorChannels(pressed.boxShadow)
      .includes(selectedBorderChannels[0]));
    assert.equal(rest.tapHighlightColor, "rgba(0, 0, 0, 0)");
    assert.equal(
      (await cardPresentation(page, "result")).tapHighlightColor,
      "rgba(0, 0, 0, 0)"
    );
    assert.equal(pressed.boxShadowTransitionDuration, "0s");
    assert.equal(pressed.borderTransitionDuration, "0.1s");
    assert.deepEqual(pressed.layout, rest.layout);
    assert.equal(pressed.backgroundColor, rest.backgroundColor);
    assert.equal(pressed.borderColor, rest.borderColor);
    await page.locator(
      "[data-test-card=interactive] > [data-card-activation]"
    ).evaluate((activation) => { activation.disabled = true; });
    const disabledAfterActivation = await cardPresentation(page, "interactive");
    assert.ok(disabledAfterActivation.boxShadow.includes("inset"));
    await page.locator(
      "[data-test-card=interactive] > [data-card-activation]"
    ).evaluate((activation) => { activation.disabled = false; });

    await page.locator("[data-test-card=interactive]").evaluate((card) => {
      delete card.dataset.pressed;
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedMotionRest = await cardPresentation(page, "interactive");
    assert.equal(reducedMotionRest.borderTransitionDuration, "0s");
    assert.equal(reducedMotionRest.boxShadowTransitionDuration, "0s");
    await page.locator("[data-test-card=interactive]").evaluate((card) => {
      card.dataset.pressed = "true";
    });
    const reducedMotion = await cardPresentation(page, "interactive");
    assert.ok(reducedMotion.boxShadow.includes("inset"));
    assert.equal(reducedMotion.borderTransitionDuration, "0s");
    await page.locator("[data-test-card=interactive]").evaluate((card) => {
      delete card.dataset.pressed;
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const desktopContext = await browser.newContext({
      viewport: { width: 900, height: 700 }
    });
    const desktopPage = await desktopContext.newPage();
    await seedRecentlySeenWelcome(desktopPage);
    await desktopPage.goto(COLUMN_WORKSPACE_URL, { waitUntil: "load" });
    await installCardFixtures(desktopPage);
    const desktopRest = await cardPresentation(desktopPage, "interactive");
    const resultLink = desktopPage.locator("[data-test-card=result] a");
    const linkBox = await resultLink.boundingBox();
    assert.notEqual(linkBox, null);
    await desktopPage.mouse.move(
      linkBox.x + linkBox.width / 2,
      linkBox.y + linkBox.height / 2
    );
    await waitForInsetShadow(
      desktopPage,
      "result",
      true,
      "Result card before press"
    );
    await waitForCardAnimations(desktopPage, "result");
    const resultHovered = await cardPresentation(desktopPage, "result");
    await desktopPage.mouse.down();
    const resultPressed = await cardPresentation(desktopPage, "result");
    assert.notEqual(resultPressed.boxShadow, resultHovered.boxShadow);
    assert.deepEqual(resultPressed.layout, desktopRest.resultLayout);
    assert.equal(
      resultPressed.backgroundColor,
      desktopRest.resultBackgroundColor
    );
    await desktopPage.mouse.up();
    await desktopPage.mouse.move(850, 650);
    await waitForInsetShadow(desktopPage, "result", false, "Result release");

    await desktopPage.locator(
      "[data-test-card=interactive] .column-workspace__card-content"
    ).hover();
    await waitForInsetShadow(
      desktopPage,
      "interactive",
      true,
      "Interactive card hover"
    );
    await waitForCardAnimations(desktopPage, "interactive");
    const hovered = await cardPresentation(desktopPage, "interactive");
    assert.deepEqual(hovered.layout, desktopRest.layout);
    assert.equal(hovered.backgroundColor, desktopRest.backgroundColor);
    assert.equal(hovered.borderColor, desktopRest.borderColor);
    await desktopPage.locator("[data-test-card=interactive]").evaluate(
      (card) => { card.dataset.pressed = "true"; }
    );
    const interactivePressed = await cardPresentation(
      desktopPage,
      "interactive"
    );
    assert.notEqual(interactivePressed.boxShadow, hovered.boxShadow);
    await desktopPage.locator("[data-test-card=interactive]").evaluate(
      (card) => { delete card.dataset.pressed; }
    );

    await resultLink.hover();
    await waitForInsetShadow(
      desktopPage,
      "result",
      true,
      "Result card hover"
    );
    await desktopPage.locator("[data-test-card=result] button").hover();
    await waitForInsetShadow(
      desktopPage,
      "result",
      false,
      "Nested Result control hover"
    );

    await desktopPage.locator(
      "[data-test-card=interactive] .column-workspace__card-content"
    ).hover();
    await waitForInsetShadow(
      desktopPage,
      "interactive",
      true,
      "Interactive card before panning"
    );
    await desktopPage.locator(".column-workspace-viewport").evaluate(
      (viewport) => { viewport.dataset.panning = "true"; }
    );
    await waitForInsetShadow(
      desktopPage,
      "interactive",
      false,
      "Workspace panning"
    );

    const activation = desktopPage.locator(
      "[data-test-card=interactive] > [data-card-activation]"
    );
    await desktopPage.locator("body").evaluate((body) => {
      body.tabIndex = -1;
      body.focus();
    });
    await desktopPage.keyboard.press("Tab");
    assert.equal(await activation.evaluate((owner) => (
      document.activeElement === owner
    )), true);
    const focus = await desktopPage.locator(
      "[data-test-card=interactive]"
    ).evaluate((card) => {
      const owner = card.querySelector(":scope > [data-card-activation]");
      return {
        ownerOutline: getComputedStyle(owner).outlineStyle,
        surfaceOutline: getComputedStyle(card).outlineStyle
      };
    });
    assert.equal(focus.ownerOutline, "none");
    assert.equal(focus.surfaceOutline, "solid");
    await desktopPage.keyboard.press("Tab");
    const nestedActionFocus = await desktopPage.locator(
      "[data-test-card=interactive]"
    ).evaluate((card) => {
      const action = card.querySelector("[data-test-card-action]");
      if (!(action instanceof HTMLElement)) {
        throw new Error("Interactive card action fixture is incomplete.");
      }
      const cardBounds = card.getBoundingClientRect();
      const actionBounds = action.getBoundingClientRect();
      const style = getComputedStyle(action);
      const focusOutset = parseFloat(style.outlineWidth) +
        parseFloat(style.outlineOffset);
      return {
        active: document.activeElement === action,
        insideCard:
          actionBounds.left - focusOutset >= cardBounds.left &&
          actionBounds.right + focusOutset <= cardBounds.right &&
          actionBounds.top - focusOutset >= cardBounds.top &&
          actionBounds.bottom + focusOutset <= cardBounds.bottom,
        outlineStyle: style.outlineStyle
      };
    });
    assert.equal(nestedActionFocus.active, true);
    assert.equal(nestedActionFocus.insideCard, true);
    assert.equal(nestedActionFocus.outlineStyle, "solid");
    await desktopContext.close();
  } finally {
    await browser.close();
  }
});

async function installCardFixtures(page) {
  await page.evaluate(() => {
    const root = document.createElement("div");
    root.className = "column-workspace-root";
    document.body.replaceChildren(root);
    const viewport = document.createElement("div");
    viewport.className = "column-workspace-viewport";
    const workspace = document.createElement("div");
    workspace.className = "column-workspace";
    const host = document.createElement("section");
    host.className = "column-workspace__content";
    host.style.cssText = "position:fixed;inset:0 auto auto 0;width:20rem;padding:1rem";

    const interactive = document.createElement("article");
    interactive.className =
      "detail-card column-workspace__interactive-card";
    interactive.dataset.testCard = "interactive";
    interactive.style.backgroundColor = "oklch(97.5% 0.035 120deg)";
    const activation = document.createElement("button");
    activation.className = "column-workspace__card-activation";
    activation.dataset.cardActivation = "";
    const content = document.createElement("div");
    content.className =
      "detail-card-content column-workspace__card-content";
    const header = document.createElement("div");
    header.className = "detail-card-header";
    const primary = document.createElement("div");
    primary.className = "detail-card-header__primary";
    primary.textContent = "Interactive card";
    const accessories = document.createElement("div");
    accessories.className = "detail-card-header__accessories";
    const actions = document.createElement("div");
    actions.className = "detail-card-actions";
    actions.dataset.cardActions = "";
    const action = document.createElement("button");
    action.className =
      "secondary-button destructive-action symbol-button";
    action.dataset.testCardAction = "";
    action.textContent = "×";
    actions.append(action);
    accessories.append(actions);
    header.append(primary, accessories);
    content.append(header);
    interactive.append(activation, content);

    const result = document.createElement("article");
    result.className = "detail-card";
    result.dataset.testCard = "result";
    result.style.backgroundColor = "oklch(97.5% 0.035 240deg)";
    const link = document.createElement("a");
    link.dataset.cardActivation = "";
    link.href = "#pressed-result";
    link.target = "_blank";
    link.textContent = "Linked Result card";
    link.addEventListener("click", (event) => event.preventDefault());
    const copy = document.createElement("button");
    copy.className = "copy-value-button";
    copy.textContent = "Copy";
    result.append(link, copy);

    const sentinel = document.createElement("div");
    sentinel.dataset.testSentinel = "";
    host.append(interactive, result, sentinel);
    workspace.append(host);
    viewport.append(workspace);
    root.replaceChildren(viewport);
  });
  await page.waitForFunction(() => {
    const card = document.querySelector("[data-test-card=interactive]");
    return card !== null &&
      getComputedStyle(card).boxShadow !== "none";
  }, undefined, { timeout: 2_000 });
  await page.locator("[data-test-card=interactive]").evaluate((card) => {
    card.setAttribute("aria-current", "true");
  });
  await waitForCardAnimations(page, "interactive");
}

async function interactiveCardActionPresentation(page) {
  return page.locator("[data-test-card=interactive]").evaluate((card) => {
    const activation = card.querySelector(":scope > [data-card-activation]");
    const actions = card.querySelector("[data-card-actions]");
    const content = card.querySelector(":scope > .column-workspace__card-content");
    const action = actions?.querySelector("[data-test-card-action]");
    if (
      !(activation instanceof HTMLElement) ||
      !(actions instanceof HTMLElement) ||
      !(content instanceof HTMLElement) ||
      !(action instanceof HTMLElement)
    ) {
      throw new Error("Interactive card action fixture is incomplete.");
    }
    const rect = (element) => {
      const bounds = element.getBoundingClientRect();
      return {
        bottom: bounds.bottom,
        height: bounds.height,
        left: bounds.left,
        right: bounds.right,
        top: bounds.top,
        width: bounds.width
      };
    };
    return {
      activation: rect(activation),
      actions: rect(actions),
      actionTapHighlightColor: getComputedStyle(action).webkitTapHighlightColor,
      backgroundColor: getComputedStyle(action).backgroundColor,
      card: rect(card),
      content: rect(content)
    };
  });
}

async function cardPresentation(page, cardName) {
  return page.locator(`[data-test-card=${cardName}]`).evaluate((card) => {
    function layout(element, sentinel) {
      return {
        height: element.offsetHeight,
        left: element.offsetLeft,
        sentinelTop: sentinel.offsetTop,
        top: element.offsetTop,
        width: element.offsetWidth
      };
    }
    const result = document.querySelector("[data-test-card=result]");
    const sentinel = document.querySelector("[data-test-sentinel]");
    if (!(result instanceof HTMLElement) || !(sentinel instanceof HTMLElement)) {
      throw new Error("Card feedback fixtures are incomplete.");
    }
    const style = getComputedStyle(card);
    const activation = card.querySelector("[data-card-activation]");
    const transitionProperties = style.transitionProperty.split(", ");
    const transitionDurations = style.transitionDuration.split(", ");
    const transitionDuration = (property) => {
      const index = transitionProperties.indexOf(property);
      return index === -1
        ? undefined
        : transitionDurations[index % transitionDurations.length];
    };
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderTransitionDuration: transitionDuration("border-color"),
      boxShadow: style.boxShadow,
      boxShadowTransitionDuration: transitionDuration("box-shadow"),
      layout: layout(card, sentinel),
      resultBackgroundColor: getComputedStyle(result).backgroundColor,
      resultLayout: layout(result, sentinel),
      tapHighlightColor: activation === null
        ? null
        : getComputedStyle(activation).webkitTapHighlightColor
    };
  });
}

function colorChannels(value) {
  return [...value.matchAll(/rgba?\(([^)]+)\)/gu)].map((match) =>
    match[1].split(",").slice(0, 3).map((channel) => channel.trim()).join(",")
  );
}

async function waitForInsetShadow(page, cardName, expected, phase) {
  try {
    await page.waitForFunction(({ cardName, expected }) => {
      const card = document.querySelector(`[data-test-card=${cardName}]`);
      return card !== null &&
        getComputedStyle(card).boxShadow.includes("inset") === expected;
    }, { cardName, expected }, { timeout: 2_000 });
  } catch (error) {
    throw new Error(`${phase} did not reach its expected card feedback state.`, {
      cause: error
    });
  }
}

async function waitForCardAnimations(page, cardName) {
  await page.locator(`[data-test-card=${cardName}]`).evaluate(async (card) => {
    await Promise.all(card.getAnimations().map((animation) => (
      animation.finished
    )));
  });
}
