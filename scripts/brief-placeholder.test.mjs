import assert from "node:assert/strict";
import { test } from "node:test";
import { briefForEditor } from "../frontend/src/lib/brief.ts";

const slides = ["Slide 1 (Cover)", "Slide 2", "Slide 3", "Slide 4", "Slide 5", "Final CTA Slide"];
const html = slides.map((title, i) =>
  `<h3>${title}</h3><p><strong>Heading:</strong> </p><p><strong>${i === 5 ? "CTA:" : "Body:"}</strong>&nbsp;</p>`
).join("");
const markdown = slides.map((title, i) => `### ${title}\n\n**Heading:**\n\n**${i === 5 ? "CTA" : "Body"}:**\n`).join("\n");
test("unstyled, HTML, and Markdown copies of the exact old carousel scaffold open blank", () => {
  assert.equal(briefForEditor(""), "");
  assert.equal(briefForEditor(html), "");
  assert.equal(briefForEditor(markdown), "");
});
test("preserves filled or abbreviated briefs and media", () => {
  for (const brief of [html.replace("Heading:</strong> ", "Heading:</strong> Real cover"), html + '<img src="/real.png">', html.replace("<p>", '<p class="intentional">'), "<h3>Slide 1 (Cover)</h3><p>Keep it simple.</p>"]) {
    assert.equal(briefForEditor(brief), brief);
  }
});
