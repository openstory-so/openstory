# Free sketches (#2390)

An organization with no funds gets three sequences free, as far as the
stitched dialogue cut. The aim: a newcomer watches a sketch of their film with
voices before they are asked for money.

## Who is free

`isUnfunded` (`src/billing/server/free-sketch.ts`): no available credit, no
usable fal key, no working auto top-up. It is the same test as the client's
`needsBillingSetup`. A funded organization has no free sketches left
(`freeSequencesLeft` answers 0), so topping up or adding a key ends free mode
for new sequences.

The count lives on `organization_billing_settings.free_sequences_used`, not on
the sequences, so a hard delete does not give a slot back. `claimFreeSequence`
is one guarded `UPDATE … WHERE free_sequences_used < 3`, so two racing creates
cannot both take the last slot. A create that throws before the sequence row is
written gives the slot back (`releaseFreeSequence`). A failed run does not.

## What a free sketch runs

Decided in `createSequences`, the one create path behind the composer, the
public API, MCP and the assistant:

- stop at dialogue at most, no start frames
  (`freeSketchRefusal` in `src/billing/free-sketch.ts`; a run outside these is
  refused with the reason as a 402, not trimmed). The script may be any
  length: the first 3,000-character cap refused about 40% of real scripts;
- our models: `FREE_ANALYSIS_MODEL` and `FREE_IMAGE_MODEL` (the Turbo
  defaults), one analysis model only;
- reference-only, so the stills stage is skipped and the shot image is the
  storyboard sketch (`SHOT_PREVIEW_IMAGE_MODEL`);
- voices as the request asks, under the usual voice rules;
- no credit hold. Each charge finds no balance, skips, and is reported as
  `billing_skipped_deduction`. Those events are the measure of what a free
  sketch costs us.

The run carries `freeSketch` on its payload, set by the trigger that skipped
the hold (`createSequences`, a free `executeSmartRetry` or `retryStoryboardFn`) and passed from
`StoryboardWorkflow` to `UpdateStaleShotsWorkflow`. There it lets two gates
through that would otherwise find no balance: `gate-references` (sheets and
voices) and `gate-dialogue-audio`. The video and lip-sync gates do not read
it. Without it every free sketch failed at the references wave (found
2026-12-30). New voices are Seed voices wherever Seed is configured
(`newVoiceProvider`), so a free sketch takes no ElevenLabs voice slot there.

`sequences.free_sketch` marks the sequence. Retrying a failed free sketch is
free up to dialogue: `executeSmartRetry` skips the hold for the full and image
retries (`isFreeSketchRetry`), so the scenes view and MCP `retry_failed_work`
agree. Continue and anything past dialogue go through the usual
credit gate: that is where the account is asked to pay.

## Uploaded images

A sketch with an uploaded character, location or element needs vision calls:
the real-person check (without its verdict the upload cannot be used) and the
description. An unfunded organization gets `FREE_VISION_LIMIT` (10) of them, on
stills only. A new character image takes two, so that is about five images.

`runBilledVision` (`src/billing/server/free-vision.ts`) is the one place that
decides who pays: the organization's own key, its credits, a free call, or a
refusal. It covers the real-person check, `describeUpload` and
`analyzeDraftElementFn`. A clip never uses a free call.

The count is `organization_billing_settings.free_vision_used`, claimed by the
same guarded `UPDATE` as a slot. A call that throws stays spent, retries
included: the model may have answered, and been paid, before the reply was
rejected, so a refund would let a crafted upload get round the limit. It is
given back only when the organization's own key paid. It is per
organization, not per sequence: an upload is checked as its bytes land, often
before a sequence exists, and characters and locations belong to the
organization. It does not depend on a free slot, so the third sketch can still
be added to, and an upload made elsewhere (Studio) spends the same ten.

A free call reports `billing_skipped_deduction` and never calls
`deductCredits`, which would take the balance below zero and leave the first
top-up paying it off.

## Downloads

`listSequenceAssets` refuses a free sketch with a 402 while the organization
is unfunded. The asset page, `GET /api/v1/sequences/$id/assets`, MCP
`list_sequence_assets` and `openstory pull` all read through it. It is a
nudge, not a lock: the media stays on its `/r2/…` urls, which the theatre and
the MCP `get_*` tools still hand out.

The composer asks `freeSketchRefusal` too, so a run off the free terms opens
the billing gate instead of failing on the server. The gate says the reason
in place of its stock line.

Users see them as "free animatics". `FreeAnimaticsDialog`
(`src/billing/ui/free-animatics-dialog.tsx`, mounted in `AppLayout`) says
what one includes, once per user (localStorage), while the organization has a
slot left. It reuses the gift header of the removed welcome-credits dialog.

## Not done

Sheet redraws and `ElementVisionWorkflow` (an element added to an existing
sequence) have no credit gate: they run for any unfunded organization, skip the
charge, and do not count towards the ten.

No farming defence (no card, device or platform cap). Revisit if free
accounts are made in bulk.
