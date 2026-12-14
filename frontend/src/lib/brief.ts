// Only remove the complete built-in, unfilled carousel skeleton. A single
// authored word, link, image, or other element keeps the saved brief intact.
const EMPTY_CAROUSEL = "Slide 1 (Cover) Heading: Body: Slide 2 Heading: Body: Slide 3 Heading: Body: Slide 4 Heading: Body: Slide 5 Heading: Body: Final CTA Slide Heading: CTA:";

export function briefForEditor(brief: string): string {
  const blocks = brief.replace(/<\/?(?:p|h[1-6]|strong|b|em|i|br|div|span)\s*\/?>/gi, " ");
  const plain = blocks.replace(/&nbsp;|&#160;|\u00a0/g, " ")
    .replace(/\*\*/g, "")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ").trim();
  return plain === EMPTY_CAROUSEL ? "" : brief;
}
