import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  CLOUDINARY_UPLOAD_FOLDER,
  cloudinarySignature,
} from "./cloudinary-sign";

describe("cloudinarySignature", () => {
  it("produces the SHA-1 of alphabetically-sorted params concatenated with the secret", () => {
    const params = { timestamp: "1700000000", folder: "energyos-uploads" };
    const secret = "test-secret";
    const expected = createHash("sha1")
      .update(`folder=energyos-uploads&timestamp=1700000000${secret}`)
      .digest("hex");
    assert.equal(cloudinarySignature(params, secret), expected);
  });

  it("is independent of parameter insertion order", () => {
    const a = cloudinarySignature({ folder: "f", timestamp: "1" }, "s");
    const b = cloudinarySignature({ timestamp: "1", folder: "f" }, "s");
    assert.equal(a, b);
  });

  it("changes when any signed param changes (client cannot alter folder)", () => {
    const base = cloudinarySignature({ folder: CLOUDINARY_UPLOAD_FOLDER, timestamp: "1" }, "s");
    const tampered = cloudinarySignature({ folder: "other-folder", timestamp: "1" }, "s");
    assert.notEqual(base, tampered);
  });
});
