const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader } = require("./load-source.cjs");

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
const response = (body) => new Response(JSON.stringify(body));
const extracted = { entries: [{ date: "2026-12-29", danh_gia_nhanh: "Đạt", phan_tram: "80%", noi_dung: "Notes for A" }] };

// A deterministic hook renderer: deliberately allows aborted requests to resolve,
// so tests verify stale-result guards as well as AbortController usage.
function formHarness(fetchImpl) {
  const slots = [];
  let cursor = 0;
  let pending = [];
  let tree;
  const same = (a, b) => a && b && a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => { slots[i].value = typeof next === "function" ? next(slots[i].value) : next; }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(callback, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: callback };
      return slots[i].value;
    },
    useEffect(callback, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) {
        const old = slots[i];
        slots[i] = { deps };
        pending.push(() => { old?.cleanup?.(); slots[i].cleanup = callback(); });
      }
    },
  };
  const element = (type, props) => ({ type, props: props || {} });
  const load = createLoader({
    react,
    "react/jsx-runtime": { jsx: element, jsxs: element },
    "@/app/lib/compressImage": { prepareImage: async () => ({ base64: "AA==", mimeType: "image/jpeg" }) },
  });
  const Form = load("components/FeedbackForm.tsx").default;
  const oldFetch = global.fetch;
  global.fetch = fetchImpl;
  function render() {
    cursor = 0;
    tree = Form();
    const effects = pending;
    pending = [];
    effects.forEach((effect) => effect());
  }
  async function settle() {
    for (let i = 0; i < 5; i++) { await new Promise(setImmediate); render(); }
  }
  function nodes(type) {
    const result = [];
    function visit(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(visit);
      if (node.type === type) result.push(node);
      visit(node.props?.children);
    }
    visit(tree);
    return result;
  }
  const text = (node) => typeof node === "string" || typeof node === "number" ? String(node) :
    Array.isArray(node) ? node.map(text).join("") : node?.props ? text(node.props.children) : "";
  const button = (label) => nodes("button").find((node) => text(node).includes(label));
  async function select(index, value) { nodes("select")[index].props.onChange({ target: { value } }); await settle(); }
  async function chooseA() { await settle(); await select(0, "Teacher"); await select(1, "Student A"); }
  function addFiles(files, gallery = true) {
    nodes("input").find((node) => node.props.type === "file" && Boolean(node.props.multiple) === gallery).props.onChange({
      target: { files, value: "diary.jpg" },
    });
  }
  function process() {
    return nodes("button").find((node) => /^Đọc \d+ ảnh/.test(text(node))).props.onClick();
  }
  async function capture() {
    addFiles([new File(["image"], "diary.jpg", { type: "image/jpeg" })], false);
    await settle();
    return process();
  }
  render();
  return { render, settle, nodes, button, select, chooseA, capture, addFiles, process, tree: () => tree, text: () => text(tree),
    close() { slots.forEach((slot) => slot?.cleanup?.()); global.fetch = oldFetch; } };
}

function fetcher({ image, submit, month } = {}) {
  return async (url, init) => {
    if (url === "/api/get-teachers") return response({ teachers: ["Teacher"] });
    if (url.startsWith("/api/get-students")) return response({ students: ["Student A", "Student B"] });
    if (url.startsWith("/api/get-month-status")) return month ? month(url, init) : response({ month: 12, year: 2026, filledDates: [] });
    if (url === "/api/process-image") return image ? image(url, init) : response(extracted);
    if (url === "/api/update-sheet") return submit ? submit(url, init) : response({ results: [] });
    throw new Error(`Unexpected URL: ${url}`);
  };
}

test("changing student clears a completed image draft", async () => {
  const h = formHarness(fetcher());
  try {
    await h.chooseA(); await h.capture(); await h.settle();
    assert.ok(h.button("Gửi tất cả"));
    await h.select(1, "Student B");
    assert.equal(h.button("Gửi tất cả"), undefined);
    assert.equal(h.nodes("img").length, 0);
  } finally { h.close(); }
});

test("late OCR response cannot restore a deleted photo or its entries", async () => {
  const read = deferred();
  let signal;
  const h = formHarness(fetcher({ image: (_url, init) => { signal = init.signal; return read.promise; } }));
  try {
    await h.chooseA(); const capture = h.capture(); await h.settle();
    h.button("Xóa").props.onClick(); await h.settle();
    assert.equal(signal.aborted, true);
    read.resolve(response(extracted)); await capture; await h.settle();
    assert.equal(h.button("Gửi tất cả"), undefined);
    assert.equal(h.nodes("img").length, 0);
    assert.equal(h.text().includes("AI tìm thấy"), false);
  } finally { read.resolve(response(extracted)); h.close(); }
});

test("changing student aborts OCR and ignores a late response", async () => {
  const read = deferred();
  const h = formHarness(fetcher({ image: () => read.promise }));
  try {
    await h.chooseA(); const capture = h.capture(); await h.settle();
    await h.select(1, "Student B");
    read.resolve(response(extracted)); await capture; await h.settle();
    assert.equal(h.nodes("select")[1].props.value, "Student B");
    assert.equal(h.button("Gửi tất cả"), undefined);
  } finally { read.resolve(response(extracted)); h.close(); }
});

test("submission locks selection and edits and prevents double submit", async () => {
  const save = deferred();
  const sent = [];
  const h = formHarness(fetcher({ submit: (_url, init) => { sent.push(JSON.parse(init.body)); return save.promise; } }));
  try {
    await h.chooseA(); await h.capture(); await h.settle();
    const submit = h.button("Gửi tất cả").props.onClick;
    const sending = submit(); await h.settle();
    assert.equal(h.tree().props.disabled, true);
    await h.select(1, "Student B"); await submit();
    assert.equal(h.nodes("select")[1].props.value, "Student A");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].student, "Student A");
    assert.equal(sent[0].entries[0].date, "29/12/2026");
    save.resolve(response({ results: [{ date: "29/12/2026", ok: true }] }));
    await sending; await h.settle();
    assert.equal(h.tree().props.disabled, false);
  } finally { save.resolve(response({ results: [] })); h.close(); }
});

test("late manual month refresh for A cannot replace B's status", async () => {
  const refreshA = deferred();
  let aCalls = 0;
  const h = formHarness(fetcher({ month: (url) => {
    if (url.includes("Student%20A") && ++aCalls === 2) return refreshA.promise;
    return response({ month: 12, year: 2026, filledDates: url.includes("Student%20B") ? [{ date: "02/12/2026", day: 2 }] : [] });
  } }));
  try {
    await h.chooseA(); const refreshing = h.button("Làm mới").props.onClick(); await h.settle();
    await h.select(1, "Student B");
    refreshA.resolve(response({ month: 12, year: 2026, filledDates: [{ date: "01/12/2026", day: 1 }] }));
    await refreshing; await h.settle();
    assert.deepEqual(h.nodes("span").filter((node) => node.props.title).map((node) => node.props.title), ["02/12/2026"]);
  } finally { refreshA.resolve(response({})); h.close(); }
});

const photoFile = (name) => new File([name], name, { type: "image/jpeg" });
const extractedDay = (date, notes = date) => ({ entries: [{ ...extracted.entries[0], date, noi_dung: notes }] });

test("gallery supports multiple photos and camera shots append without starting AI", async () => {
  let calls = 0;
  const h = formHarness(fetcher({ image: () => { calls++; return response(extracted); } }));
  try {
    await h.chooseA();
    assert.equal(h.nodes("input").filter((node) => node.props.type === "file" && node.props.multiple).length, 1);
    h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    h.addFiles([photoFile("c.jpg")], false); await h.settle();
    assert.equal(h.nodes("img").length, 3);
    assert.ok(h.button("Đọc 3 ảnh"));
    assert.equal(calls, 0);
  } finally { h.close(); }
});

test("batch reads photos sequentially and submits the combined reviewed entries", async () => {
  const first = deferred();
  let calls = 0;
  let submitted;
  const h = formHarness(fetcher({
    image: () => ++calls === 1 ? first.promise : response(extractedDay("30/12/2026")),
    submit: (_url, init) => { submitted = JSON.parse(init.body); return response({ results: [] }); },
  }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    const reading = h.process(); await h.settle();
    assert.equal(calls, 1);
    assert.ok(h.text().includes("1/2"));
    first.resolve(response(extractedDay("29/12/2026"))); await reading; await h.settle();
    assert.equal(calls, 2);
    assert.equal(h.nodes("textarea").length, 2);
    assert.equal(h.button("Gửi tất cả").props.disabled, false);
    await h.button("Gửi tất cả").props.onClick(); await h.settle();
    assert.deepEqual(submitted.entries.map((entry) => entry.date), ["29/12/2026", "30/12/2026"]);
    assert.equal(submitted.student, "Student A");
  } finally { first.resolve(response(extracted)); h.close(); }
});

test("one failed photo does not stop the batch; retry preserves edits to successful photos", async () => {
  let calls = 0;
  const h = formHarness(fetcher({ image: () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ error: "Temporary error" }), { status: 503 });
    return response(extractedDay(calls === 2 ? "30/12/2026" : "29/12/2026"));
  } }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    await h.process(); await h.settle();
    assert.equal(calls, 2);
    assert.equal(h.nodes("textarea").length, 1);
    h.nodes("textarea")[0].props.onChange({ target: { value: "Teacher's edited notes" } }); await h.settle();
    await h.nodes("button").find((node) => node.props["aria-label"] === "Đọc lại ảnh 1").props.onClick();
    await h.settle();
    assert.equal(calls, 3);
    assert.deepEqual(h.nodes("textarea").map((node) => node.props.value), ["Teacher's edited notes", "29/12/2026"]);
  } finally { h.close(); }
});

test("re-reading a successful photo replaces its own draft without duplicating entries", async () => {
  let calls = 0;
  const h = formHarness(fetcher({ image: () => response(extractedDay("29/12/2026", `Read ${++calls}`)) }));
  try {
    await h.chooseA(); await h.capture(); await h.settle();
    await h.nodes("button").find((node) => node.props["aria-label"] === "Đọc lại ảnh 1").props.onClick();
    await h.settle();
    assert.equal(h.nodes("textarea").length, 1);
    assert.equal(h.nodes("textarea")[0].props.value, "Read 2");
  } finally { h.close(); }
});

test("duplicate dates across photos are highlighted and cannot be submitted until resolved", async () => {
  let writes = 0;
  const h = formHarness(fetcher({ submit: () => { writes++; return response({ results: [] }); } }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    await h.process(); await h.settle();
    assert.equal(h.button("Gửi tất cả").props.disabled, true);
    assert.ok(h.text().includes("Ngày bị trùng: 29/12/2026"));
    await h.button("Gửi tất cả").props.onClick(); await h.settle();
    assert.equal(writes, 0);
    h.nodes("input").filter((node) => node.props.type === "checkbox")[1].props.onChange({ target: { checked: false } });
    await h.settle();
    assert.equal(h.button("Gửi tất cả").props.disabled, false);
    await h.button("Gửi tất cả").props.onClick(); await h.settle();
    assert.equal(writes, 1);
  } finally { h.close(); }
});

test("removing a queued photo skips its AI request and keeps the other photo", async () => {
  const first = deferred();
  let calls = 0;
  const h = formHarness(fetcher({ image: () => { calls++; return first.promise; } }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    const reading = h.process(); await h.settle();
    h.nodes("button").find((node) => node.props["aria-label"] === "Xóa ảnh 2").props.onClick();
    await h.settle(); first.resolve(response(extracted)); await reading; await h.settle();
    assert.equal(calls, 1);
    assert.equal(h.nodes("img").length, 1);
    assert.equal(h.nodes("textarea").length, 1);
  } finally { first.resolve(response(extracted)); h.close(); }
});

test("clearing a batch and starting a new one ignores every late result from the old batch", async () => {
  const old = deferred();
  let calls = 0;
  const h = formHarness(fetcher({ image: () => ++calls === 1 ? old.promise : response(extractedDay("30/12/2026", "New batch")) }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    const oldReading = h.process(); await h.settle();
    h.button("Xóa tất cả ảnh").props.onClick(); await h.settle();
    h.addFiles([photoFile("new.jpg")]); await h.settle(); await h.process(); await h.settle();
    old.resolve(response(extracted)); await oldReading; await h.settle();
    assert.equal(calls, 2);
    assert.equal(h.nodes("img").length, 1);
    assert.deepEqual(h.nodes("textarea").map((node) => node.props.value), ["New batch"]);
  } finally { old.resolve(response(extracted)); h.close(); }
});

test("adding more photos keeps edited drafts but blocks submission until new photos are read or removed", async () => {
  const h = formHarness(fetcher());
  try {
    await h.chooseA(); await h.capture(); await h.settle();
    h.nodes("textarea")[0].props.onChange({ target: { value: "Edited" } }); await h.settle();
    h.addFiles([photoFile("extra.jpg")]); await h.settle();
    assert.equal(h.nodes("textarea")[0].props.value, "Edited");
    assert.equal(h.button("Gửi tất cả").props.disabled, true);
    h.nodes("button").find((node) => node.props["aria-label"] === "Xóa ảnh 2").props.onClick(); await h.settle();
    assert.equal(h.button("Gửi tất cả").props.disabled, false);
  } finally { h.close(); }
});

test("photo limit rejects an oversized selection without silently dropping files", async () => {
  const h = formHarness(fetcher());
  try {
    await h.chooseA(); h.addFiles(Array.from({ length: 21 }, (_, i) => photoFile(`${i}.jpg`))); await h.settle();
    assert.equal(h.nodes("img").length, 0);
    assert.ok(h.text().includes("tối đa 20 ảnh"));
  } finally { h.close(); }
});

test("deleting the actively processed photo ignores its late result and continues the batch", async () => {
  const first = deferred();
  let calls = 0;
  let firstSignal;
  const h = formHarness(fetcher({ image: (_url, init) => {
    if (++calls === 1) { firstSignal = init.signal; return first.promise; }
    return response(extractedDay("30/12/2026", "Second photo"));
  } }));
  try {
    await h.chooseA(); h.addFiles([photoFile("a.jpg"), photoFile("b.jpg")]); await h.settle();
    const reading = h.process(); await h.settle();
    h.nodes("button").find((node) => node.props["aria-label"] === "Xóa ảnh 1").props.onClick(); await h.settle();
    assert.equal(firstSignal.aborted, true);
    first.resolve(response(extracted)); await reading; await h.settle();
    assert.equal(calls, 2);
    assert.equal(h.nodes("img").length, 1);
    assert.deepEqual(h.nodes("textarea").map((node) => node.props.value), ["Second photo"]);
  } finally { first.resolve(response(extracted)); h.close(); }
});

test("failed re-read preserves that photo's previous edited draft", async () => {
  let calls = 0;
  const h = formHarness(fetcher({ image: () => ++calls === 1 ? response(extracted)
    : new Response(JSON.stringify({ error: "Retry failed" }), { status: 503 }) }));
  try {
    await h.chooseA(); await h.capture(); await h.settle();
    h.nodes("textarea")[0].props.onChange({ target: { value: "Keep these edits" } }); await h.settle();
    await h.nodes("button").find((node) => node.props["aria-label"] === "Đọc lại ảnh 1").props.onClick(); await h.settle();
    assert.deepEqual(h.nodes("textarea").map((node) => node.props.value), ["Keep these edits"]);
    assert.ok(h.text().includes("bản nháp trước vẫn được giữ"));
  } finally { h.close(); }
});
