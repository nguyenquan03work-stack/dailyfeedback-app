const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createLoader, nextServer } = require("./load-source.cjs");

const { normalizeDate, getVietnamDateParts } = createLoader()("app/lib/dateUtils.ts");

test("date parsing accepts ISO, Vietnamese dates, serial dates and leap days", () => {
  for (const [input, expected] of [
    ["2026-12-29", "29/12/2026"], ["2026-01-15", "15/01/2026"],
    [" 5/7/26 ", "05/07/2026"], ["29.02.2024", "29/02/2024"],
    [25569, "01/01/1970"], [25569.999999, "01/01/1970"],
  ]) assert.equal(normalizeDate(input), expected);
});

test("date parsing rejects invalid dates and partial matches", () => {
  for (const input of ["31/02/2026", "29/02/2025", "00/12/2026", "01/13/2026",
    "abc05/07/2026xyz", "2026-12-29extra", "1/1/123", null, {}, Infinity, 1e20]) {
    assert.equal(normalizeDate(input), null, String(input));
  }
});

test("weekday-prefixed teacher headers normalize without weakening date validation", () => {
  for (const [input, expected] of [
    ["Thứ 7 - 26/12/2026", "26/12/2026"],
    ["Chủ nhật - 27/12/2026", "27/12/2026"],
    ["Thứ Sáu - 01/01/2027", "01/01/2027"],
    ["Thứ Hai — 04/01/2027", "04/01/2027"],
    ["THỨ BA: 05/01/2027", "05/01/2027"],
    ["Thứ 7\n26/12/2026", "26/12/2026"],
    ["Thứ Bảy - 2026-12-26", "26/12/2026"],
  ]) assert.equal(normalizeDate(input), expected, input);
  for (const input of ["Thứ 7 - 31/02/2026", "Thứ 7 - abc26/12/2026xyz",
    "Báo cáo ngày 26/12/2026", "Thứ 7 - 26/12/2026 - 27/12/2026",
    "Thứ 726/12/2026", "Thứ 7 - 2026-12-29extra"]) {
    assert.equal(normalizeDate(input), null, input);
  }
});

test("Vietnam month and year roll over independently of server timezone", () => {
  assert.deepEqual(getVietnamDateParts(new Date("2026-12-31T17:00:00Z")), { month: 1, year: 2027 });
  assert.deepEqual(getVietnamDateParts(new Date("2026-12-31T16:59:59Z")), { month: 12, year: 2026 });
});

function setup({ values = [null, null, null], formula, extraStudent, headers } = {}) {
  const cells = new Map();
  const sheet = {
    rowCount: 5, columnCount: 10, saves: 0,
    getCell(row, col) {
      assert.ok(row >= 0 && row < this.rowCount && col >= 0 && col < this.columnCount);
      const key = `${row}:${col}`;
      if (!cells.has(key)) cells.set(key, { value: null, formula: null });
      return cells.get(key);
    },
    async loadCells() {},
    async saveUpdatedCells() { this.saves++; },
  };
  sheet.getCell(2, 2).value = "Student A";
  if (extraStudent) sheet.getCell(3, 2).value = "Student A";
  for (const [col, date] of headers ?? [[3, "29/12/2026"], [6, "30/12/2026"]]) sheet.getCell(0, col).value = date;
  values.forEach((value, i) => { sheet.getCell(2, 3 + i).value = value; });
  if (formula) sheet.getCell(2, 5).formula = formula;
  let reads = 0;
  const load = createLoader({
    "next/server": nextServer,
    "@/app/lib/googleSheet": { getSpreadsheet: async () => { reads++; return { sheetsByTitle: { Teacher: sheet } }; } },
  });
  const { POST } = load("app/api/update-sheet/route.ts");
  const send = async (entries, payload = {}) => {
    const res = await POST(new Request("http://localhost/api/update-sheet", {
      method: "POST", body: JSON.stringify({ teacher: "Teacher", student: "Student A", entries, ...payload }),
    }));
    return { status: res.status, body: await res.json() };
  };
  return { sheet, send, POST, reads: () => reads, values: () => [3, 4, 5].map((col) => sheet.getCell(2, col).value) };
}

const entry = (patch = {}) => ({ date: "29/12/2026", danh_gia_nhanh: "Đạt", phan_tram: "80%", noi_dung: "Objectives: Fractions", ...patch });

test("new day is written, and retrying the same payload is idempotent", async () => {
  const s = setup();
  assert.equal((await s.send([entry()])).body.results[0].ok, true);
  assert.deepEqual(s.values(), ["Đạt", "80%", "Objectives: Fractions"]);
  assert.equal(s.sheet.saves, 1);
  assert.equal((await s.send([entry()])).body.results[0].ok, true);
  assert.equal(s.sheet.saves, 1);
});

test("writes 26 December to the existing weekday-labelled Ms Tran header", async () => {
  const s = setup({ headers: [[3, "Thứ 7 - 26/12/2026"], [6, "Chủ nhật - 27/12/2026"]] });
  const result = await s.send([entry({ date: "26/12/2026" })]);
  assert.equal(result.body.results[0].ok, true);
  assert.deepEqual(s.values(), ["Đạt", "80%", "Objectives: Fractions"]);
  assert.equal(s.sheet.saves, 1);
});

test("month status recognises filled weekday-labelled dates", async () => {
  const s = setup({ headers: [[3, "Thứ 7 - 26/12/2026"], [6, "Chủ nhật - 27/12/2026"]],
    values: ["Đạt", "80%", "Already saved"] });
  const { GET } = createLoader({
    "next/server": nextServer,
    "@/app/lib/googleSheet": { getSpreadsheet: async () => ({ sheetsByTitle: { Teacher: s.sheet } }) },
    "@/app/lib/dateUtils": { normalizeDate, getVietnamDateParts: () => ({ month: 12, year: 2026 }) },
  })("app/api/get-month-status/route.ts");
  const result = await GET(new Request("http://localhost/api/get-month-status?teacher=Teacher&student=Student%20A"));
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).filledDates, [{ date: "26/12/2026", day: 26 }]);
});

test("existing data is unchanged without explicit update consent", async () => {
  const s = setup({ values: ["Đạt", "70%", "Original notes"] });
  const result = await s.send([entry({ noi_dung: "" })]);
  assert.equal(result.body.results[0].conflict, true);
  assert.equal(result.body.results[0].ok, false);
  assert.deepEqual(s.values(), ["Đạt", "70%", "Original notes"]);
  assert.equal(s.sheet.saves, 0);
});

test("explicit update changes nonempty fields while preserving empty/omitted fields and formulas", async () => {
  const s = setup({ values: ["Đạt", "70%", "Original notes"], formula: '=CONCAT("Original notes")' });
  assert.equal((await s.send([{ date: "29/12/2026", phan_tram: "90%", noi_dung: "  ", overwrite: true }])).body.results[0].ok, true);
  assert.deepEqual(s.values(), ["Đạt", "90%", "Original notes"]);
  assert.equal(s.sheet.getCell(2, 5).formula, '=CONCAT("Original notes")');
});

test("consent for one day does not allow another day to be overwritten", async () => {
  const s = setup({ values: ["Đạt", "70%", "Original notes"] });
  s.sheet.getCell(2, 8).value = "Other day notes";
  const result = await s.send([entry({ overwrite: true }), entry({ date: "30/12/2026" })]);
  assert.equal(result.body.results[0].ok, true);
  assert.equal(result.body.results[1].conflict, true);
  assert.equal(s.sheet.getCell(2, 8).value, "Other day notes");
});

test("duplicate dates in different formats are rejected before reading Sheets", async () => {
  const s = setup();
  assert.equal((await s.send([entry(), entry({ date: "2026-12-29" })])).status, 400);
  assert.equal(s.reads(), 0);
});

test("empty OCR results, invalid dates and missing dates do not write", async () => {
  const s = setup();
  for (const e of [entry({ danh_gia_nhanh: "", phan_tram: "", noi_dung: " " }),
    entry({ date: "31/02/2026" }), entry({ date: "01/01/2027" })]) {
    assert.equal((await s.send([e])).body.results[0].ok, false);
  }
  assert.equal(s.sheet.saves, 0);
});

test("malformed JSON shapes are 400 responses, not server errors", async () => {
  const s = setup();
  for (const body of [null, [], { teacher: 5 }, { teacher: "Teacher", student: "Student A", entries: [null] },
    { teacher: "Teacher", student: "Student A", entries: [entry({ phan_tram: 80 })] }]) {
    const res = await s.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }));
    assert.equal(res.status, 400);
  }
  assert.equal(s.reads(), 0);
});

test("ambiguous student names fail without updating either student", async () => {
  const s = setup({ extraStudent: true });
  assert.equal((await s.send([entry()])).status, 409);
  assert.equal(s.sheet.saves, 0);
});

test("duplicate or overlapping headers and out-of-bounds blocks are not written", async () => {
  for (const headers of [[[3, "29/12/2026"], [6, "29/12/2026"]],
    [[3, "29/12/2026"], [4, "30/12/2026"]], [[9, "29/12/2026"]]]) {
    const s = setup({ headers });
    assert.equal((await s.send([entry()])).body.results[0].ok, false);
    assert.equal(s.sheet.saves, 0);
  }
});

test("mixed successful and missing dates report separate results", async () => {
  const s = setup();
  const result = await s.send([entry(), entry({ date: "31/12/2026" })]);
  assert.deepEqual(result.body.results.map((r) => r.ok), [true, false]);
  assert.equal(s.sheet.saves, 1);
});

test("image API validates payloads and model output before returning entries", async () => {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key-never-sent";
  try {
    let calls = 0;
    let output = { entries: [entry()] };
    const { POST } = createLoader({
      "next/server": nextServer,
      "@google/genai": {
        Type: { STRING: "STRING", ARRAY: "ARRAY", OBJECT: "OBJECT" },
        GoogleGenAI: class { models = { generateContent: async () => { calls++; return { text: JSON.stringify(output) }; } }; },
      },
    })("app/api/process-image/route.ts");
    const send = (body) => POST(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }));
    for (const body of [null, { image: 3 }, { image: "data:image/jpeg;base64,AA==" }, { image: "AA==", mimeType: "text/plain" }]) {
      assert.equal((await send(body)).status, 400);
    }
    assert.equal((await send({ image: "A".repeat(4 * 1024 * 1024 + 4) })).status, 413);
    assert.equal(calls, 0);
    assert.equal((await send({ image: "AA==" })).status, 200);
    output = { entries: [null] };
    assert.equal((await send({ image: "AA==" })).status, 502);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});
