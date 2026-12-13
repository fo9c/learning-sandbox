import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = resolve(fileURLToPath(new URL(".", import.meta.url)));
const projectDir = resolve(scriptDir, "..");
const clientDir = join(projectDir, "dist", "client");
const outputDir = join(projectDir, "portable");
const outputFile = join(outputDir, "立誉商学院静态演示.html");

const mimeTypes = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function extractRequired(html, pattern, label) {
  const match = html.match(pattern);
  if (!match) {
    throw new Error(`Unable to locate ${label} in dist/client/index.html`);
  }
  return match[1];
}

async function inlineAssetReferences(source) {
  const matches = [...source.matchAll(/(?:^|["'(])\/?assets\/([^"')\s]+)/g)];
  const names = [...new Set(matches.map((match) => match[1]))];

  let result = source;
  for (const name of names) {
    const extension = extname(name).toLowerCase();
    const mime = mimeTypes[extension];
    if (!mime) {
      throw new Error(`Unsupported portable asset type: ${name}`);
    }
    const data = await readFile(join(clientDir, "assets", name));
    const dataUri = `data:${mime};base64,${data.toString("base64")}`;
    result = result.replaceAll(`/assets/${name}`, dataUri);
    result = result.replaceAll(`./assets/${name}`, dataUri);
    result = result.replaceAll(`assets/${name}`, dataUri);
  }
  return result;
}

async function deduplicateJavascriptAssets(source) {
  const matches = [...source.matchAll(/(?:^|["'(])\/?assets\/([^"')\s]+)/g)];
  const names = [...new Set(matches.map((match) => match[1]))];
  const manifest = {};
  let result = source;

  for (const name of names) {
    const extension = extname(name).toLowerCase();
    const mime = mimeTypes[extension];
    if (!mime) {
      throw new Error(`Unsupported portable asset type: ${name}`);
    }
    const data = await readFile(join(clientDir, "assets", name));
    manifest[name] = `data:${mime};base64,${data.toString("base64")}`;
    const expression = `globalThis.__LIYU_PORTABLE_ASSETS__[${JSON.stringify(name)}]`;
    for (const path of [`/assets/${name}`, `./assets/${name}`, `assets/${name}`]) {
      result = result.replaceAll(JSON.stringify(path), expression);
    }
  }

  return { source: result, manifest };
}

const indexFile = join(clientDir, "index.html");
let html = await readFile(indexFile, "utf8");

const scriptPath = extractRequired(
  html,
  /<script[^>]+src=["']([^"']+)["'][^>]*><\/script>/i,
  "application script",
);
const stylesheetPath = extractRequired(
  html,
  /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/i,
  "application stylesheet",
);

const resolveBuildPath = (urlPath) => join(clientDir, urlPath.replace(/^\//, ""));
let javascript = await readFile(resolveBuildPath(scriptPath), "utf8");
let stylesheet = await readFile(resolveBuildPath(stylesheetPath), "utf8");

const portableJavascript = await deduplicateJavascriptAssets(javascript);
javascript = portableJavascript.source;
stylesheet = await inlineAssetReferences(stylesheet);
javascript = javascript.replaceAll("</script", "<\\/script");
const assetManifest = JSON.stringify(portableJavascript.manifest).replaceAll(
  "</script",
  "<\\/script",
);

html = html
  .replace(
    /<script[^>]+src=["'][^"']+["'][^>]*><\/script>/i,
    () =>
      `<script>globalThis.__LIYU_PORTABLE_ASSETS__=${assetManifest};</script>\n` +
      `<script type="module">\n${javascript}\n</script>`,
  )
  .replace(
    /<link[^>]+rel=["']stylesheet["'][^>]+href=["'][^"']+["'][^>]*>/i,
    () => `<style>\n${stylesheet}\n</style>`,
  )
  .replace(
    "</head>",
    "  <meta name=\"portable-demo\" content=\"offline-single-file\" />\n  </head>",
  );

const externalAssetMatch = html.match(
  /(?:src|href)=["']\/?assets\/|url\(["']?\/?assets\//i,
);
if (externalAssetMatch) {
  const start = Math.max(0, externalAssetMatch.index - 100);
  const end = Math.min(html.length, externalAssetMatch.index + 220);
  throw new Error(
    `Portable HTML still contains an external asset reference: ${html.slice(start, end)}`,
  );
}

await mkdir(outputDir, { recursive: true });
await writeFile(outputFile, html, "utf8");

const megabytes = Buffer.byteLength(html) / 1024 / 1024;
console.log(`PORTABLE_FILE=${outputFile}`);
console.log(`PORTABLE_SIZE_MB=${megabytes.toFixed(2)}`);
