import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("updates an existing sidebar React root without unmounting it", async () => {
  const source = await readFile(
    new URL("../src/content/contentMount.tsx", import.meta.url),
    "utf8",
  );
  const method = source.match(
    /renderSidebar\(children: ReactNode\): void \{(?<body>[\s\S]*?)\n  \}/,
  )?.groups?.body;

  assert.ok(method);
  assert.match(method, /if \(this\.sidebar\)/);
  assert.match(method, /this\.sidebar\.root\.render\(children\)/);
  assert.doesNotMatch(method, /this\.hideSidebar\(\)/);
});

test("updates an existing popover root for streaming content", async () => {
  const source = await readFile(new URL("../src/content/contentMount.tsx", import.meta.url), "utf8");
  const method = source.match(
    /updatePopover\(children: ReactNode\): HTMLElement \| null \{(?<body>[\s\S]*?)\n  \}/,
  )?.groups?.body;

  assert.ok(method);
  assert.match(method, /this\.popover\.root\.render\(children\)/);
  assert.doesNotMatch(method, /hidePopover|unmount/);
});

test("stops composed keyboard and IME events at the shadow boundary so host-page shortcuts never trigger", async () => {
  const source = await readFile(new URL("../src/content/contentMount.tsx", import.meta.url), "utf8");
  const renderInto = source.match(/private renderInto\([\s\S]*?\n  \}/)?.[0];

  assert.ok(renderInto);
  for (const eventType of ["keydown", "keyup", "keypress", "compositionstart", "compositionupdate", "compositionend"]) {
    assert.ok(renderInto.includes(`"${eventType}"`));
  }
  assert.match(renderInto, /shadow\.addEventListener\(eventType,\s*\(event\)\s*=>\s*event\.stopPropagation\(\)\)/);
});
