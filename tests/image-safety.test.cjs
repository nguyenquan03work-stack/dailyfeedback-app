const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./load-source.cjs");

const { prepareImage } = createLoader()("app/lib/compressImage.ts");
const { MAX_IMAGE_BYTES } = createLoader()("app/lib/imageLimits.ts");

function browser({ decodeError = false, canvasBase64 = "AA==", noCanvas = false } = {}) {
  const old = { Image: global.Image, FileReader: global.FileReader, document: global.document };
  let originalReads = 0;
  global.Image = class {
    naturalWidth = 4000; naturalHeight = 3000;
    set src(_value) { queueMicrotask(() => decodeError ? this.onerror() : this.onload()); }
  };
  global.FileReader = class {
    readAsDataURL(file) {
      originalReads++;
      this.result = `data:${file.type};base64,AA==`;
      queueMicrotask(() => this.onload());
    }
  };
  global.document = { createElement: () => ({
    getContext: () => noCanvas ? null : { fillRect() {}, drawImage() {} },
    toDataURL: () => `data:image/jpeg;base64,${canvasBase64}`,
  }) };
  return { reads: () => originalReads, close() {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete global[key]; else global[key] = value;
    }
  } };
}

test("large decoded photo is compressed into a bounded JPEG", async () => {
  const b = browser();
  try {
    const result = await prepareImage(new File([Buffer.alloc(MAX_IMAGE_BYTES + 1)], "photo.png", { type: "image/png" }));
    assert.deepEqual(result, { base64: "AA==", mimeType: "image/jpeg" });
    assert.equal(b.reads(), 0);
  } finally { b.close(); }
});

test("decode/canvas failures never send an oversized original", async () => {
  for (const settings of [{ decodeError: true }, { noCanvas: true }, { canvasBase64: "A".repeat(4 * 1024 * 1024 + 4) }]) {
    const b = browser(settings);
    try {
      await assert.rejects(prepareImage(new File([Buffer.alloc(MAX_IMAGE_BYTES + 1)], "photo.jpg", { type: "image/jpeg" })), /3 MB/);
      assert.equal(b.reads(), 0);
    } finally { b.close(); }
  }
});

test("small original remains available when the browser cannot decode it", async () => {
  const b = browser({ decodeError: true });
  try {
    const result = await prepareImage(new File(["small"], "photo.heic", { type: "image/heic" }));
    assert.equal(result.mimeType, "image/heic");
    assert.equal(b.reads(), 1);
  } finally { b.close(); }
});
