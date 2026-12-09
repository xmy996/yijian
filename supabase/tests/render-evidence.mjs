/**
 * 生成知识库引用锚点与无结果分支的真实 DOM 片段（react-dom/server 渲染同一组件）。
 * 输出：supabase/tests/evidence/kb-dom.html
 */
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

const sourcePath = join(root, "src", "components", "room", "kb-citation.tsx");
const kbModuleUrl = pathToFileURL(join(root, "src", "lib", "kb.ts")).href;

let source = readFileSync(sourcePath, "utf8");
source = source.replace('"@/lib/kb"', JSON.stringify(kbModuleUrl));

const output = ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const tmpPath = join(here, ".tmp-kb-citation.mjs");
writeFileSync(tmpPath, output);

const { CitationAnchor, InsufficientEvidence } = await import(pathToFileURL(tmpPath).href);

const citations = renderToStaticMarkup(
  React.createElement(
    "ul",
    { className: "mt-1 space-y-2" },
    React.createElement(CitationAnchor, {
      entryId: "0f4c2b1e-8f3a-4c2d-9e11-7a5b3c9d2e41",
      title: "既有住宅加装电梯指导意见",
      sourceRef: "某市政府门户 2024-03-01 第7条",
    }),
    React.createElement(CitationAnchor, {
      entryId: "6a1d9c33-2f5e-4b88-b7c0-1d2e3f4a5b6c",
      title: "某小区电梯费用分摊达成案例",
      sourceRef: "脱敏案例库 CASE-0031",
    })
  )
);

const insufficient = renderToStaticMarkup(React.createElement(InsufficientEvidence));

const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>议见 · 知识库引用 DOM 证据</title>
<body style="font-family:system-ui;padding:24px;max-width:720px">
<h1 style="font-size:18px">“查依据”结果：可点击引用锚点</h1>
${citations}
<h1 style="font-size:18px;margin-top:32px">无匹配 query：insufficient_evidence 分支</h1>
${insufficient}
</body></html>`;

mkdirSync(join(here, "evidence"), { recursive: true });
writeFileSync(join(here, "evidence", "kb-dom.html"), html, "utf8");
unlinkSync(tmpPath);

console.log("--- citation anchors DOM ---");
console.log(citations);
console.log("--- insufficient evidence DOM ---");
console.log(insufficient);
console.log("\n写入 supabase/tests/evidence/kb-dom.html");
