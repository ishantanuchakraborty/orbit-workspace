/// <reference path="../pb_data/types.d.ts" />
// No network happens if the feature's explicit deployment opt-in is absent.
cronAdd("orbitReviewWubbleOutbox", "*/5 * * * *", () => {
  try {
    require(__hooks + "/orbit_review_wubble.js").flushReviewWhatsApp($app);
  } catch (_) {
    console.log("[orbit] review WhatsApp queue check failed");
  }
});
