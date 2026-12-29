const fs = require("node:fs");
const path = require("node:path");
const babel = require("next/dist/compiled/babel/core");
const bundle = require("next/dist/compiled/babel/bundle");

// Execute the real TypeScript modules, replacing only external services/browser APIs.
function createLoader(mocks = {}) {
  const cache = new Map();
  function load(file) {
    const filename = path.resolve(__dirname, "..", file);
    if (cache.has(filename)) return cache.get(filename).exports;
    const mod = { exports: {} };
    cache.set(filename, mod);
    const code = babel.transformSync(fs.readFileSync(filename, "utf8"), {
      filename, configFile: false, babelrc: false,
      presets: [[bundle.presetTypescript(), { allExtensions: true, isTSX: filename.endsWith(".tsx") }],
        [bundle.presetReact(), { runtime: "automatic" }]],
      plugins: [bundle.pluginTransformModulesCommonjs()],
    }).code;
    const localRequire = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith("@/")) return load(name.slice(2) + ".ts");
      if (name.startsWith(".")) return load(path.resolve(path.dirname(filename), name) + ".ts");
      throw new Error(`Unexpected dependency in test: ${name}`);
    };
    new Function("require", "module", "exports", code)(localRequire, mod, mod.exports);
    return mod.exports;
  }
  return load;
}

const nextServer = {
  NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), {
    ...init, headers: { "Content-Type": "application/json" },
  }) },
};

module.exports = { createLoader, nextServer };
