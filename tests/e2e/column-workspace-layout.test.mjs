import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import { workspaceBrowsers } from "./workspace-browsers.mjs";

const COLUMN_WORKSPACE_URL = "http://127.0.0.1:8080/v1b";

for (const browserType of workspaceBrowsers) {
test(`${browserType.name()}: numeric preferences retain dragging across rendered changes`, {
  timeout: 30_000
}, async () => {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await seedRecentlySeenWelcome(page);
    page.setDefaultTimeout(5_000);
    await page.route("https://api.example.test:8443/**", route => route.abort());
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(JSON.stringify({
      schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
      principal_ref: "principal:user:preferences", credential_ref: "credential:user:key:v1:051ba2249e17fc7e9e1c2cd7ee4c4a1a9188352d504f45dac89b2938c28ee875",
      public_key_spki_der_b64: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      private_key_pkcs8_pem: privateKey.export({ format: "pem", type: "pkcs8" })
    }));
    await page.getByRole("button", { name: "Import", exact: true }).click();

    for (const { label, orientation, initial, coarseStep, pixelsPerStep, increment } of [
      { label: "Column width", orientation: "horizontal", initial: 20, coarseStep: 2, pixelsPerStep: 12, increment: 1 },
      { label: "Card color key", orientation: "vertical", initial: 100, coarseStep: 4, pixelsPerStep: 1, increment: 12 }
    ]) {
      const slider = page.getByRole("slider", { name: label });
      await slider.focus();
      await slider.press("Home");
      const minimum = Number(await slider.getAttribute("aria-valuemin"));
      for (let value = minimum; value < initial; value += coarseStep) {
        await slider.press("PageUp");
      }
      await waitForPreference(slider, initial);
      assert.equal(await slider.getAttribute("aria-orientation"), orientation);

      const bounds = await slider.boundingBox();
      const start = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (const steps of [increment, increment * 2, increment * 3, increment, 0]) {
        const distance = steps * pixelsPerStep;
        await page.mouse.move(
          start.x + (orientation === "horizontal" ? distance : 0),
          start.y - (orientation === "vertical" ? distance : 0)
        );
        await waitForPreference(slider, initial + steps);
      }
      await page.mouse.up();
      await page.mouse.move(start.x + 100, start.y - 100);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      assert.equal(await slider.getAttribute("aria-valuenow"), String(initial),
        `${label} must stop changing after releasing the pointer`);

      const maximum = Number(await slider.getAttribute("aria-valuemax"));
      await slider.press("End");
      await waitForPreference(slider, maximum);
      await slider.press("ArrowUp");
      await slider.press("PageUp");
      assert.equal(await slider.getAttribute("aria-valuenow"), String(maximum));
      await slider.press("Home");
      await waitForPreference(slider, minimum);
      await slider.press("ArrowDown");
      await slider.press("PageDown");
      assert.equal(await slider.getAttribute("aria-valuenow"), String(minimum));
    }
  } finally {
    await browser.close();
  }
});

test(`${browserType.name()}: column workspace keeps stable column and action layout`, {
  timeout: 30_000
}, async () => {
  const browser = await browserType.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 700 } });
    await seedRecentlySeenWelcome(page);
    await page.goto(COLUMN_WORKSPACE_URL, { waitUntil: "networkidle" });

    const columns = page.locator("[data-workspace-column]");
    assert.deepEqual(await columns.evaluateAll(elements => elements.map(element => element.dataset.workspaceColumn)), [
      "users", "projects", "analyses", "providers", "uploads", "upload-details", "jobs", "job-details", "attempts", "results"
    ]);
    const narrowWidths = await columns.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width)
    );
    assert.ok(narrowWidths[0] > 0);
    assert.ok(narrowWidths.every((width) => width === narrowWidths[0]));

    const symbolActionBounds = await page
      .locator("button.symbol-button")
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
        return group;
      });
      const message = document.createElement("span");
      message.textContent = "Operational context";
      message.style.position = "absolute";
      siblingGroups[1].append(message);
      const root = document.querySelector(".column-workspace-root");
      if (!(root instanceof HTMLElement)) throw new Error("Workspace missing");
      root.append(rail);
      const siblingBounds = () => siblingGroups.map((group) => {
        const { x, y, width, height } = group.getBoundingClientRect();
        return { x, y, width, height };
      });
      const before = siblingBounds();
      const shifts = ["status", "alert"].map((role) => {
        message.setAttribute("role", role);
        return {
          role,
          before,
          after: siblingBounds()
        };
      });
      rail.remove();
      return shifts;
    });
    for (const { role, before, after } of semanticLayoutShifts) {
      assert.deepEqual(after, before,
        `${role} semantics must not change sibling action geometry`);
    }

    const draftCardStyles = await page.evaluate(() => {
      const root = document.querySelector(".column-workspace-root");
      if (!(root instanceof HTMLElement)) {
        throw new Error("Column workspace root is missing.");
      }
      const submission = document.createElement("article");
      submission.className =
        "detail-card column-workspace__interactive-card " +
        "column-submission-card";
      submission.style.backgroundColor = "oklch(97.5% 0.035 120deg)";
      submission.style.transition = "none";
      const activation = document.createElement("button");
      activation.dataset.cardActivation = "";
      submission.append(activation);
      const details = document.createElement("article");
      details.className =
        "detail-card detail-summary";
      details.dataset.jobDetailsVariant = "draft";
      details.style.backgroundColor = submission.style.backgroundColor;
      details.style.transition = "none";
      const input = document.createElement("textarea");
      input.className = "description-field";
      details.append(input);
      const analysisInput = document.createElement("article");
      analysisInput.className =
        "detail-card job-details-cards__analysis-input";
      analysisInput.dataset.jobDetailsVariant = "draft";
      const neutralDraft = document.createElement("article");
      neutralDraft.className = "detail-card column-submission-card";
      const neutralCard = document.createElement("article");
      neutralCard.className = "detail-card";
      neutralCard.style.color = "var(--color-message-error)";
      root.append(submission, details, analysisInput, neutralDraft, neutralCard);
      const initial = {
        submissionBackground: getComputedStyle(submission).backgroundColor,
        detailsBackground: getComputedStyle(details).backgroundColor,
        detailsBorder: getComputedStyle(details).borderColor,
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
        inputOutlineColor: getComputedStyle(input).outlineColor,
        inputOutlineWidth: getComputedStyle(input).outlineWidth,
        inputOutlineStyle: getComputedStyle(input).outlineStyle,
        errorColor: getComputedStyle(neutralCard).color,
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
    assert.notEqual(draftCardStyles.initial.submissionBorder, draftCardStyles.active.submissionBorder);
    assert.equal(draftCardStyles.active.detailsBorder,
      draftCardStyles.initial.detailsBorder);
    assert.equal(draftCardStyles.active.inputOutlineColor,
      draftCardStyles.active.errorColor);
    assert.equal(draftCardStyles.active.inputOutlineWidth, "2px");
    assert.equal(draftCardStyles.active.inputOutlineStyle, "solid");
    assert.equal(draftCardStyles.initial.submissionBorderWidth, "2px");
    assert.equal(draftCardStyles.active.submissionBorderWidth, "2px");
    assert.equal(draftCardStyles.initial.detailsBorderWidth,
      draftCardStyles.initial.analysisInputBorderWidth);
    assert.equal(draftCardStyles.initial.detailsBorderWidth,
      draftCardStyles.active.detailsBorderWidth);
    assert.equal(draftCardStyles.initial.submissionHeight,
      draftCardStyles.active.submissionHeight);
    assert.equal(draftCardStyles.initial.detailsHeight,
      draftCardStyles.active.detailsHeight);

    const longCardLayout = await columns.last().evaluate((column) => {
      const body = column.querySelector(".column-workspace__body");
      const content = column.querySelector(".column-workspace__content");
      if (!(body instanceof HTMLElement) || !(content instanceof HTMLElement)) {
        throw new Error("Results column layout is incomplete.");
      }
      const card = document.createElement("article");
      card.className = "detail-card";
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

    const resultFactLayouts = await page.evaluate(() => {
      const viewport = document.querySelector(".column-workspace-viewport");
      const resultContent = document.querySelector(
        ".column-workspace__column:last-child .column-workspace__content"
      );
      if (!(viewport instanceof HTMLElement) ||
          !(resultContent instanceof HTMLElement)) {
        throw new Error("Results column layout is incomplete.");
      }

      const card = document.createElement("article");
      card.className = "detail-card result-details result-details--summary";
      const link = document.createElement("a");
      link.className = "detail-card-content result-details__link";
      link.dataset.cardActivation = "";
      link.href = "#result-layout-fixture";
      const header = document.createElement("div");
      header.className = "detail-card-header";
      const headerPrimary = document.createElement("div");
      headerPrimary.className = "detail-card-header__primary";
      const heading = document.createElement("strong");
      heading.textContent = "example.structure_candidates.result.v1";
      headerPrimary.append(heading);
      header.append(headerPrimary);
      link.append(header);

      function appendFacts(className, facts, parent = link) {
        const list = document.createElement("dl");
        list.className = `detail-facts ${className}`;
        for (const [label, value] of facts) {
          const term = document.createElement("dt");
          term.textContent = label;
          const definition = document.createElement("dd");
          const text = document.createElement("span");
          text.textContent = value;
          definition.append(text);
          list.append(term, definition);
        }
        parent.append(list);
        return list;
      }

      const referenceFacts = appendFacts("result-details__reference-fact", [[
        "",
        `analysis_result:sha256:${"a".repeat(64)}`
      ]], card);
      appendFacts("result-details__context-facts", [
        ["Provider", "provider:example"],
        ["Size", "7,617 bytes"],
        ["Future fact", "A value introduced after this layout was written"],
        ["Another fact", "Another independently sized value"]
      ]);
      const copy = document.createElement("button");
      copy.className = "copy-value-button";
      copy.setAttribute("aria-label", "Copy Result reference");
      const referenceDefinition = referenceFacts.querySelector("dd");
      referenceDefinition.setAttribute("aria-label", "Reference");
      referenceDefinition.style.display = "flex";
      referenceDefinition.querySelector("span").style.minWidth = "0";
      referenceDefinition.append(copy);
      const disclosure = document.createElement("div");
      disclosure.className = "disclosure-region";
      const disclosureToggle = document.createElement("button");
      disclosureToggle.className = "disclosure-button";
      disclosureToggle.textContent = "Details";
      disclosure.append(disclosureToggle);
      card.append(link, disclosure);
      resultContent.append(card);

      function rectangle(element) {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
      }

      const layouts = [16, 28].map((width) => {
        viewport.style.setProperty(
          "--column-workspace-column-width",
          `${width}rem`
        );
        const pairs = Array.from(card.querySelectorAll(
          ":is(.result-details__reference-fact, " +
          ".result-details__context-facts) > dt"
        )).map((term) => {
          const definition = term.nextElementSibling;
          if (!(definition instanceof HTMLElement) ||
              definition.tagName !== "DD") {
            throw new Error(`${term.textContent} has no definition.`);
          }
          const merged = definition.getAttribute("aria-label") === "Reference";
          const definitionBounds = rectangle(merged ? definition.querySelector("span") : definition);
          const termBounds = rectangle(term);
          const textRange = document.createRange();
          textRange.selectNodeContents(definition.querySelector("span"));
          const textRects = [...textRange.getClientRects()].map(rectangle => ({
            left: rectangle.left, top: rectangle.top, right: rectangle.right, bottom: rectangle.bottom
          }));
          return {
            label: merged ? "Reference" : term.textContent,
            merged,
            term: termBounds,
            definition: definitionBounds,
            textRects,
            union: merged ? definitionBounds : {
              left: Math.min(termBounds.left, definitionBounds.left),
              top: Math.min(termBounds.top, definitionBounds.top),
              right: Math.max(termBounds.right, definitionBounds.right),
              bottom: Math.max(termBounds.bottom, definitionBounds.bottom)
            }
          };
        });
        return {
          width,
          card: rectangle(card),
          header: rectangle(header),
          reference: rectangle(referenceDefinition),
          referenceList: rectangle(referenceFacts),
          copy: rectangle(copy),
          disclosure: rectangle(disclosure),
          overflow: [card, link, ...card.querySelectorAll("dl")].map(
            (element) => ({
              clientWidth: element.clientWidth,
              scrollWidth: element.scrollWidth
            })
          ),
          pairs
        };
      });
      viewport.style.removeProperty("--column-workspace-column-width");
      card.remove();
      return layouts;
    });

    function rectanglesOverlap(first, second) {
      return Math.min(first.right, second.right) -
          Math.max(first.left, second.left) > 0.5 &&
        Math.min(first.bottom, second.bottom) -
          Math.max(first.top, second.top) > 0.5;
    }

    for (const layout of resultFactLayouts) {
      assert.ok(layout.overflow.every(({ clientWidth, scrollWidth }) =>
        scrollWidth <= clientWidth + 1
      ), `${layout.width}rem: Result summary has horizontal overflow`);
      assert.ok(Math.abs(layout.reference.left - layout.referenceList.left) <= 1 &&
        Math.abs(layout.reference.right - layout.referenceList.right) <= 1,
        `${layout.width}rem: Reference must use the complete metadata row`);
      for (const pair of layout.pairs) {
        assert.equal(rectanglesOverlap(pair.term, pair.definition), false,
          `${layout.width}rem: ${pair.label} label overlaps its value`);
        assert.equal(rectanglesOverlap(layout.header, pair.union), false,
          `${layout.width}rem: Result heading overlaps ${pair.label}`);
        if (pair.merged) assert.ok(pair.term.left === pair.term.right && pair.term.top === pair.term.bottom,
          `${layout.width}rem: Reference caption must occupy no layout space`);
        const factRects = pair.merged ? pair.textRects : [pair.union];
        assert.ok(factRects.every(rect => !rectanglesOverlap(layout.copy, rect)),
          `${layout.width}rem: Result copy control overlaps ${pair.label}`);
      }
      for (let index = 1; index < layout.pairs.length; index += 1) {
        const previous = layout.pairs[index - 1];
        const current = layout.pairs[index];
        assert.equal(rectanglesOverlap(previous.union, current.union), false,
          `${layout.width}rem: ${previous.label} overlaps ${current.label}`);
      }
      const finalFact = layout.pairs.at(-1);
      assert.notEqual(finalFact, undefined);
      assert.equal(rectanglesOverlap(finalFact.union, layout.disclosure), false,
        `${layout.width}rem: Result facts overlap the disclosure`);
      assert.equal(rectanglesOverlap(layout.header, layout.disclosure), false,
        `${layout.width}rem: Result heading overlaps the disclosure`);
      assert.equal(rectanglesOverlap(layout.copy, layout.disclosure), false,
        `${layout.width}rem: Result copy control overlaps the disclosure`);
      assert.ok(layout.disclosure.bottom <= layout.card.bottom + 0.5);
    }
    assert.ok(resultFactLayouts[0].card.right -
      resultFactLayouts[0].card.left < resultFactLayouts[1].card.right -
      resultFactLayouts[1].card.left);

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
                centerDifference: null,
                tapHighlightColor: getComputedStyle(trigger)
                  .getPropertyValue("-webkit-tap-highlight-color")
              };
            }
            const labelContents = document.createRange();
            labelContents.selectNodeContents(label);
            const finalLine = Array.from(labelContents.getClientRects()).at(-1);
            if (finalLine === undefined) {
              return {
                name: trigger.getAttribute("aria-label"),
                centerDifference: null,
                tapHighlightColor: getComputedStyle(trigger)
                  .getPropertyValue("-webkit-tap-highlight-color")
              };
            }
            const triggerBounds = trigger.getBoundingClientRect();
            return {
              name: trigger.getAttribute("aria-label"),
              centerDifference: Math.abs(
                triggerBounds.top + triggerBounds.bottom -
                finalLine.top - finalLine.bottom
              ) / 2,
              tapHighlightColor: getComputedStyle(trigger)
                .getPropertyValue("-webkit-tap-highlight-color")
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
        assert.ok(
          alignment.tapHighlightColor === "" ||
            alignment.tapHighlightColor === "rgba(0, 0, 0, 0)",
          `${alignment.name} retained browser-default tap feedback: ` +
            alignment.tapHighlightColor
        );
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
}

async function waitForPreference(slider, expected) {
  await slider.page().waitForFunction(({ label, expected }) =>
    document.querySelector(`[role="slider"][aria-label="${label}"]`)
      ?.getAttribute("aria-valuenow") === String(expected),
  { label: await slider.getAttribute("aria-label"), expected });
}
