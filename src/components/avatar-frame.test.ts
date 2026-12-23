import assert from "node:assert/strict";
import test from "node:test";
import { FRAME_ASSETS, frameOverscan, resolveFrameAsset } from "./avatar";
import { PREMIUM_FRAME_IDS } from "@/lib/premium-frames";

test("every Premium frame is an overlay matching the seasonal PNG frame geometry", () => {
  // Premium frames were normalized to the Christmas-frame geometry (hole
  // ~85.4%, outer edge at canvas), so they render with the same overscale
  // (1.12) as the seasonal PNG frames instead of the old 1:1 override.
  for (const id of PREMIUM_FRAME_IDS) {
    const frame = resolveFrameAsset(id);
    assert.ok(frame, `${id} should resolve to a frame asset`);
    assert.equal(frame.premium, true, `${id} should be marked Premium`);
    assert.equal(frame.overlay, true, `${id} should override the profile photo as an overlay`);
    assert.equal(frame.overscale, 1.12, `${id} should use the seasonal PNG overscale`);
    assert.ok(frame.imageUrl, `${id} should have an image URL`);
    assert.deepEqual(frameOverscan(84, frame), { size: 94, offset: 5 });
    assert.equal(FRAME_ASSETS[id]?.overlay, true, `${id} should be registered as an overlay frame`);
  }
});

test("regular store frames keep the behind-the-photo wrap behavior", () => {
  const frame = resolveFrameAsset("frame_fire");
  assert.ok(frame);
  assert.equal(frame.premium, undefined);
  assert.equal(frame.overlay, undefined);
  assert.ok((frame.overscale ?? 1) > 1);
  assert.ok(frameOverscan(84, frame).size > 84);
});

test("legacy premium-prefixed frame ids also use the overlay treatment", () => {
  const frame = resolveFrameAsset("frame_premium_sunset");
  assert.ok(frame);
  assert.equal(frame.premium, true);
  assert.equal(frame.overlay, true);
  assert.equal(frame.overscale, 1.12);
});
