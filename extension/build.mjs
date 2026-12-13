// Builds the extension into dist/: the TypeScript bundles plus the static
// files (manifest, popup page, icons, font). `--watch` rebuilds on changes.
import * as esbuild from "esbuild";
import { cpSync, rmSync } from "node:fs";

const watch = process.argv.includes("--watch");

rmSync("dist", { recursive: true, force: true });
cpSync("static", "dist", { recursive: true });

const options = {
  entryPoints: {
    content: "src/content.ts", // runs on www.webnovel.com
    "popup/popup": "src/popup.ts", // the toolbar window
  },
  outdir: "dist",
  bundle: true,
  charset: "ascii", // Chrome refuses content scripts with some Unicode characters
  format: "iife", // content scripts cannot be ES modules
  target: ["firefox128", "chrome120"],
  legalComments: "none",
  logLevel: "info",
};

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}
