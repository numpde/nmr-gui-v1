import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";

const COLUMN_WORKSPACE_URL = "http://127.0.0.1:8080/v1b";

test("column workspace keeps stable column and action layout", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });

    const columns = page.getByRole("region");
    assert.equal(await columns.count(), 8);
    const narrowWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.ok(narrowWidths[0] > 0);
    assert.ok(narrowWidths.every((width) => width === narrowWidths[0]));

    const symbolActionBounds = await page
      .locator("button.column-workspace__symbol-action")
      .evaluateAll((buttons) => buttons.map((button) => {
        const { width, height } = button.getBoundingClientRect();
        return { width, height };
      }));
    assert.ok(symbolActionBounds.length > 1);
    const [firstSymbolAction, ...otherSymbolActions] = symbolActionBounds;
    assert.ok(firstSymbolAction.width > 0);
    assert.equal(firstSymbolAction.width, firstSymbolAction.height);
    assert.ok(otherSymbolActions.every(({ width, height }) =>
      width === firstSymbolAction.width &&
      height === firstSymbolAction.height
    ));

    const initialResultLayout = await columns.last().evaluate((column) => {
      const body = column.querySelector(".column-workspace__body");
      const content = column.querySelector(".column-workspace__content");
      if (!(body instanceof HTMLElement) || !(content instanceof HTMLElement)) {
        throw new Error("Results column layout is incomplete.");
      }
      return {
        rightInset: column.getBoundingClientRect().right -
          body.getBoundingClientRect().right,
        contentWidth: content.getBoundingClientRect().width,
        overflowY: getComputedStyle(body).overflowY,
        scrollbarGutter: getComputedStyle(body).scrollbarGutter
      };
    });
    assert.ok(initialResultLayout.rightInset >= 0);
    assert.ok(initialResultLayout.rightInset <= 1);
    assert.equal(initialResultLayout.overflowY, "scroll");
    assert.equal(initialResultLayout.scrollbarGutter, "stable both-edges");

    const semanticLayoutShifts = await page.evaluate(() => {
      const rail = document.createElement("div");
      rail.className = "column-job-lifecycle-actions";
      const siblingGroups = ["first", "second"].map((name) => {
        const group = document.createElement("div");
        group.className = "column-workspace__actions";
        const button = document.createElement("button");
        button.textContent = name;
        group.append(button);
        rail.append(group);
        return { group, button };
      });
      const message = document.createElement("span");
      message.textContent = "Operational context";
      siblingGroups[1].group.append(message);
      const root = document.querySelector(".column-workspace-root");
      if (!(root instanceof HTMLElement)) throw new Error("Workspace missing");
      root.append(rail);
      const bounds = () => siblingGroups.map(({ button }) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x, y, width, height };
      });
      const messageMetrics = () => {
        const box = message.getBoundingClientRect();
        const style = getComputedStyle(message);
        return {
          width: box.width,
          height: box.height,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight
        };
      };
      const before = { buttons: bounds(), message: messageMetrics() };
      const shifts = ["status", "alert"].map((role) => {
        message.setAttribute("role", role);
        return {
          role,
          before,
          after: { buttons: bounds(), message: messageMetrics() }
        };
      });
      rail.remove();
      return shifts;
    });
    for (const { role, before, after } of semanticLayoutShifts) {
      assert.deepEqual(after, before,
        `${role} semantics must not change presentation`);
    }

    const draftCardStyles = await page.evaluate(() => {
      const root = document.querySelector(".column-workspace-root");
      if (!(root instanceof HTMLElement)) {
        throw new Error("Column workspace root is missing.");
      }
      const submission = document.createElement("article");
      submission.className =
        "column-workspace__item column-workspace__interactive-card " +
        "column-job-card--submission";
      submission.style.backgroundColor = "oklch(97.5% 0.035 120deg)";
      submission.style.transition = "none";
      const activation = document.createElement("button");
      activation.dataset.cardActivation = "";
      submission.append(activation);
      const details = document.createElement("article");
      details.className =
        "column-workspace__item column-job-details__summary-card";
      details.dataset.jobLifecycle = "draft";
      details.style.backgroundColor = submission.style.backgroundColor;
      details.style.transition = "none";
      const input = document.createElement("textarea");
      details.append(input);
      const analysisInput = document.createElement("article");
      analysisInput.className =
        "column-workspace__item column-job-details__analysis-input-card";
      analysisInput.dataset.jobLifecycle = "draft";
      const neutralDraft = document.createElement("article");
      neutralDraft.className = "column-workspace__item column-job-card--submission";
      const neutralCard = document.createElement("article");
      neutralCard.className = "column-workspace__item";
      root.append(submission, details, analysisInput, neutralDraft, neutralCard);
      const initial = {
        submissionBackground: getComputedStyle(submission).backgroundColor,
        detailsBackground: getComputedStyle(details).backgroundColor,
        submissionBorder: getComputedStyle(submission).borderColor,
        submissionBorderWidth: getComputedStyle(submission).borderWidth,
        submissionHeight: submission.getBoundingClientRect().height,
        detailsBorderWidth: getComputedStyle(details).borderWidth,
        detailsHeight: details.getBoundingClientRect().height,
        analysisInputBorderWidth: getComputedStyle(analysisInput).borderWidth
      };
      submission.setAttribute("aria-current", "true");
      input.setAttribute("aria-invalid", "true");
      const active = {
        submissionBackground: getComputedStyle(submission).backgroundColor,
        detailsBackground: getComputedStyle(details).backgroundColor,
        submissionBorder: getComputedStyle(submission).borderColor,
        submissionBorderWidth: getComputedStyle(submission).borderWidth,
        submissionHeight: submission.getBoundingClientRect().height,
        detailsBorder: getComputedStyle(details).borderColor,
        detailsBorderWidth: getComputedStyle(details).borderWidth,
        detailsHeight: details.getBoundingClientRect().height
      };
      const neutral = {
        draft: getComputedStyle(neutralDraft).backgroundColor,
        ordinary: getComputedStyle(neutralCard).backgroundColor
      };
      submission.remove();
      details.remove();
      analysisInput.remove();
      neutralDraft.remove();
      neutralCard.remove();
      return { initial, active, neutral };
    });
    assert.equal(draftCardStyles.initial.submissionBackground,
      draftCardStyles.active.submissionBackground);
    assert.equal(draftCardStyles.initial.detailsBackground,
      draftCardStyles.active.detailsBackground);
    assert.equal(draftCardStyles.neutral.draft,
      draftCardStyles.neutral.ordinary);
    assert.equal(draftCardStyles.initial.submissionBorder, "rgb(183, 121, 31)");
    assert.equal(draftCardStyles.active.submissionBorder, "rgb(102, 85, 217)");
    assert.equal(draftCardStyles.active.detailsBorder, "rgb(180, 35, 24)");
    assert.equal(draftCardStyles.initial.submissionBorderWidth, "2px");
    assert.equal(draftCardStyles.initial.detailsBorderWidth, "2px");
    assert.equal(draftCardStyles.initial.analysisInputBorderWidth, "2px");
    assert.equal(draftCardStyles.active.submissionBorderWidth, "2px");
    assert.equal(draftCardStyles.active.detailsBorderWidth, "2px");
    assert.equal(draftCardStyles.initial.submissionHeight,
      draftCardStyles.active.submissionHeight);
    assert.equal(draftCardStyles.initial.detailsHeight,
      draftCardStyles.active.detailsHeight);

    const disclosureLayout = await page.evaluate(() => {
      const content = document.querySelector(".column-workspace__content");
      if (!(content instanceof HTMLElement)) {
        throw new Error("Column workspace content is missing.");
      }
      const card = document.createElement("article");
      card.className =
        "column-workspace__item column-job-details__summary-card";
      card.dataset.jobLifecycle = "persisted";
      const primaryFacts = document.createElement("dl");
      primaryFacts.className =
        "column-workspace__facts column-job-details__facts " +
        "column-job-details__selected-facts";
      const primaryLabel = document.createElement("dt");
      primaryLabel.textContent = "State";
      const primaryValue = document.createElement("dd");
      primaryValue.textContent = "Open";
      primaryFacts.append(primaryLabel, primaryValue);
      const disclosure = document.createElement("div");
      disclosure.className = "column-inline-disclosure";
      const secondary = document.createElement("section");
      secondary.className =
        "column-inline-disclosure__content column-job-details__secondary-facts";
      secondary.hidden = true;
      const secondaryFacts = document.createElement("dl");
      secondaryFacts.className =
        "column-workspace__facts column-job-details__facts " +
        "column-job-details__selected-facts";
      const secondaryLabel = document.createElement("dt");
      secondaryLabel.textContent = "Request fingerprint";
      const secondaryValue = document.createElement("dd");
      secondaryValue.textContent = "sha256:example";
      secondaryFacts.append(secondaryLabel, secondaryValue);
      secondary.append(secondaryFacts);
      const toggle = document.createElement("button");
      toggle.className = "column-inline-disclosure__toggle";
      toggle.textContent = "More";
      disclosure.append(toggle, secondary);
      card.append(primaryFacts, disclosure);
      content.append(card);
      const initial = {
        cardLeft: card.getBoundingClientRect().left,
        cardWidth: card.getBoundingClientRect().width,
        cardHeight: card.getBoundingClientRect().height,
        borderWidth: getComputedStyle(card).borderWidth,
        primaryValueLeft: primaryValue.getBoundingClientRect().left
      };
      secondary.hidden = false;
      const expanded = {
        cardLeft: card.getBoundingClientRect().left,
        cardWidth: card.getBoundingClientRect().width,
        cardHeight: card.getBoundingClientRect().height,
        borderWidth: getComputedStyle(card).borderWidth,
        primaryValueLeft: primaryValue.getBoundingClientRect().left
      };
      card.remove();
      return { initial, expanded };
    });
    assert.equal(disclosureLayout.initial.cardLeft,
      disclosureLayout.expanded.cardLeft);
    assert.equal(disclosureLayout.initial.cardWidth,
      disclosureLayout.expanded.cardWidth);
    assert.equal(disclosureLayout.initial.borderWidth,
      disclosureLayout.expanded.borderWidth);
    assert.equal(disclosureLayout.initial.primaryValueLeft,
      disclosureLayout.expanded.primaryValueLeft);
    assert.ok(disclosureLayout.expanded.cardHeight >
      disclosureLayout.initial.cardHeight);

    const optionalSlotLayout = await page.evaluate(() => {
      const content = document.querySelector(".column-workspace__content");
      if (!(content instanceof HTMLElement)) {
        throw new Error("Column workspace content is missing.");
      }

      const cases = [
        ["provider", "article", "column-workspace__item column-provider-card",
          "div", "column-provider-card__body", "span",
          "column-provider-card__selection", false],
        ["interactive", "article",
          "column-workspace__item column-workspace__interactive-card",
          "div", "column-workspace__card-content", "div",
          "column-workspace__actions", true],
        ["header", "header", "column-workspace__header", "h2", "",
          "div", "column-workspace__actions", true]
      ];
      return Object.fromEntries(cases.map(([
        name, cardTag, cardClass, bodyTag, bodyClass, slotTag, slotClass,
        collapsesEmpty
      ]) => {
        const card = document.createElement(cardTag);
        card.className = cardClass;
        const body = document.createElement(bodyTag);
        body.className = bodyClass;
        body.textContent = "Content";
        card.append(body);
        content.append(card);
        const omitted = body.getBoundingClientRect().width;
        const slot = document.createElement(slotTag);
        slot.className = slotClass;
        const action = document.createElement("button");
        if (collapsesEmpty) card.append(slot);
        const empty = collapsesEmpty ? {
          bodyWidth: body.getBoundingClientRect().width,
          display: getComputedStyle(slot).display
        } : null;
        slot.append(action);
        if (!collapsesEmpty) card.append(slot);
        const populated = {
          bodyWidth: body.getBoundingClientRect().width,
          slotWidth: slot.getBoundingClientRect().width
        };
        card.remove();
        return [name, { omitted, empty, populated }];
      }));
    });
    assert.ok(optionalSlotLayout.provider.populated.bodyWidth <
      optionalSlotLayout.provider.omitted);
    assert.ok(optionalSlotLayout.provider.populated.slotWidth > 0);
    for (const layout of [
      optionalSlotLayout.interactive,
      optionalSlotLayout.header
    ]) {
      assert.notEqual(layout.empty, null);
      assert.equal(layout.empty.display, "none");
      assert.equal(layout.empty.bodyWidth, layout.omitted);
      assert.ok(layout.populated.bodyWidth < layout.omitted);
      assert.ok(layout.populated.slotWidth > 0);
    }

    const longCardLayout = await columns.last().evaluate((column) => {
      const body = column.querySelector(".column-workspace__body");
      const content = column.querySelector(".column-workspace__content");
      if (!(body instanceof HTMLElement) || !(content instanceof HTMLElement)) {
        throw new Error("Results column layout is incomplete.");
      }
      const card = document.createElement("article");
      card.className = "column-workspace__item";
      card.textContent = `analysis_result:sha256:${"a".repeat(128)}`;
      card.style.minHeight = "900px";
      content.append(card);
      const bodyBounds = body.getBoundingClientRect();
      const cardBounds = card.getBoundingClientRect();
      return {
        cardWidth: cardBounds.width,
        contentWidth: content.getBoundingClientRect().width,
        startInset: cardBounds.left - bodyBounds.left,
        endInset: bodyBounds.right - cardBounds.right
      };
    });
    assert.ok(longCardLayout.cardWidth <= longCardLayout.contentWidth);
    assert.ok(longCardLayout.startInset >= 0);
    assert.ok(longCardLayout.endInset >= 0);
    assert.ok(Math.abs(
      longCardLayout.startInset - longCardLayout.endInset
    ) <= 1);
    assert.equal(longCardLayout.contentWidth, initialResultLayout.contentWidth);
    const populatedWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.deepEqual(populatedWidths, narrowWidths);

    const narrowLayout = await page.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      if (!(viewport instanceof HTMLElement)) return null;
      viewport.scrollLeft = 100;
      return {
        overflowX: getComputedStyle(viewport).overflowX,
        overflowY: getComputedStyle(viewport).overflowY,
        overscrollBehaviorY: getComputedStyle(viewport).overscrollBehaviorY,
        documentOverflowY: getComputedStyle(document.scrollingElement).overflowY,
        documentOverscrollBehaviorY:
          getComputedStyle(document.scrollingElement).overscrollBehaviorY,
        touchAction: getComputedStyle(viewport).touchAction,
        clientWidth: viewport.clientWidth,
        scrollWidth: viewport.scrollWidth,
        scrollLeft: viewport.scrollLeft,
        hasFalseVerticalOverflow: viewport.scrollHeight > viewport.clientHeight
      };
    });
    assert.notEqual(narrowLayout, null);
    assert.equal(narrowLayout.overflowX, "scroll");
    assert.ok(!["hidden", "clip"].includes(narrowLayout.overflowY));
    assert.ok(!["hidden", "clip"].includes(narrowLayout.documentOverflowY));
    assert.equal(narrowLayout.overscrollBehaviorY, "auto");
    assert.equal(narrowLayout.documentOverscrollBehaviorY, "auto");
    assert.equal(narrowLayout.touchAction, "auto");
    assert.ok(narrowLayout.scrollWidth > narrowLayout.clientWidth);
    assert.ok(narrowLayout.scrollLeft > 0);
    assert.equal(narrowLayout.hasFalseVerticalOverflow, false);

    const resultColumnScroll = await columns.last()
      .locator(".column-workspace__body")
      .evaluate((body) => {
        body.scrollTop = 100;
        return {
          overflowY: getComputedStyle(body).overflowY,
          clientHeight: body.clientHeight,
          scrollHeight: body.scrollHeight,
          scrollTop: body.scrollTop
        };
      });
    assert.equal(resultColumnScroll.overflowY, "scroll");
    assert.ok(resultColumnScroll.scrollHeight > resultColumnScroll.clientHeight);
    assert.ok(resultColumnScroll.scrollTop > 0);

    await page.setViewportSize({ width: 1000, height: 700 });
    const wideWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.deepEqual(wideWidths, narrowWidths);

    const widthPreferenceLayout = await page.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      const workspace = document.querySelector(".column-workspace");
      const columns = Array.from(document.querySelectorAll(
        ".column-workspace__column"
      ));
      if (!(viewport instanceof HTMLElement) ||
          !(workspace instanceof HTMLElement)) {
        throw new Error("Column workspace layout is incomplete.");
      }
      const initial = {
        workspaceWidth: workspace.getBoundingClientRect().width,
        columnHeights: columns.map((column) =>
          column.getBoundingClientRect().height
        )
      };
      const widths = [16, 20, 36].map((width) => {
        viewport.style.setProperty(
          "--column-workspace-column-width",
          `${width}rem`
        );
        return {
          preference: width,
          workspaceWidth: workspace.getBoundingClientRect().width,
          columnWidths: columns.map((column) =>
            column.getBoundingClientRect().width
          ),
          columnHeights: columns.map((column) =>
            column.getBoundingClientRect().height
          ),
          horizontalOverflow: viewport.scrollWidth > viewport.clientWidth,
          informationAlignments: Array.from(document.querySelectorAll(
            ".column-information__trigger"
          )).map((trigger) => {
            const label = trigger.previousElementSibling;
            if (!(label instanceof HTMLElement)) {
              return {
                name: trigger.getAttribute("aria-label"),
                centerDifference: null
              };
            }
            const labelContents = document.createRange();
            labelContents.selectNodeContents(label);
            const finalLine = Array.from(labelContents.getClientRects()).at(-1);
            if (finalLine === undefined) {
              return {
                name: trigger.getAttribute("aria-label"),
                centerDifference: null
              };
            }
            const triggerBounds = trigger.getBoundingClientRect();
            return {
              name: trigger.getAttribute("aria-label"),
              centerDifference: Math.abs(
                triggerBounds.top + triggerBounds.bottom -
                finalLine.top - finalLine.bottom
              ) / 2
            };
          })
        };
      });
      viewport.style.removeProperty("--column-workspace-column-width");
      return { initial, widths };
    });
    for (const width of widthPreferenceLayout.widths) {
      assert.ok(width.columnWidths.every((columnWidth) =>
        columnWidth === width.columnWidths[0]
      ));
      assert.deepEqual(width.columnHeights,
        widthPreferenceLayout.initial.columnHeights);
      assert.equal(width.horizontalOverflow, true);
      assert.ok(width.informationAlignments.length >= narrowWidths.length);
      for (const alignment of width.informationAlignments) {
        assert.notEqual(alignment.centerDifference, null,
          `${alignment.name} must immediately follow its visible label`);
        assert.ok(alignment.centerDifference <= 1,
          `${alignment.name} is not vertically aligned with its label`);
      }
    }
    assert.ok(widthPreferenceLayout.widths[0].workspaceWidth <
      widthPreferenceLayout.widths[1].workspaceWidth);
    assert.ok(widthPreferenceLayout.widths[1].workspaceWidth <
      widthPreferenceLayout.widths[2].workspaceWidth);
    assert.equal(widthPreferenceLayout.widths[1].columnWidths[0], wideWidths[0]);
  } finally {
    await browser.close();
  }
});
