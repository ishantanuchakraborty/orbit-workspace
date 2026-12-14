# Client review voice notes

In **Change needed**, clients can type a note, record up to one minute of
audio, or send both. Recording starts only after tapping **Record voice note**
and allowing microphone access. The client can listen to or remove the recording
before sending. Closing the dialog stops the microphone and discards an
unsent recording. Text feedback still works without microphone permission.

The recording belongs to the exact review version and current slide or Reel
timestamp. Only staff authorized to view that version can fetch the recording
from **Review history**. Client/public review links and read-only archive links
do not include audio playback or audio URLs. WhatsApp contains the decision and
the internal link only, never the audio.

## Install and verify

Deploy the existing notification/dialog change first, then apply the voice
file-field migration. No new provider credentials or external storage setup is
needed: small audio files use PocketBase’s existing protected file storage.
The server caps the recording at 2 MiB; retention of the review also governs
its recording. Test a disposable Reel on an iPhone and on desktop with an
authorized editor before using the feature with a client.
