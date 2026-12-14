/// <reference path="../pb_data/types.d.ts" />
function decisionInput(e) {
  if (!/^multipart\/form-data(?:;|$)/i.test(e.request.header.get("Content-Type") || "")) {
    return { body: e.requestInfo().body || {}, file: null };
  }
  const raw = e.requestInfo().body || {};
  const files = e.findUploadedFiles("voice_note") || [];
  if (files.length !== 1 || !/\.(?:mp4|m4a|webm|ogg)$/i.test(files[0].originalName || files[0].name)) {
    throw new BadRequestError("Attach one supported voice note.");
  }
  let comments, voiceAnchor;
  try {
    comments = JSON.parse(raw.comments || "[]");
    voiceAnchor = JSON.parse(raw.voice_anchor || "{}");
  } catch (_) { throw new BadRequestError("The feedback could not be read."); }
  return { body: { decision: raw.decision, comments: comments, voice_anchor: voiceAnchor }, file: files[0] };
}
module.exports = { decisionInput };
