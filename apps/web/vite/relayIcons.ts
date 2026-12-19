// oxlint-disable effecttsgo/node-builtin-import -- a build plugin, outside any Effect runtime
import * as NodeFS from "node:fs";
import * as NodeURL from "node:url";

import type { Plugin } from "vite-plus";
// oxlint-disable-next-line eslint/no-restricted-imports -- reads every alias lucide exports, draws nothing
import * as lucide from "lucide-react";

const ICONS_DIR = NodeURL.fileURLToPath(new URL("../src/icons/", import.meta.url));
const VIRTUAL_ID = "\0relay-icons";

/** `panel-left-close` is `PanelLeftClose` in lucide. */
const componentName = (file: string) =>
  file.replace(/(^|-)([a-z0-9])/g, (_, _dash, letter: string) => letter.toUpperCase());

function iconNode(svg: string) {
  const shapes = svg.slice(svg.indexOf(">") + 1).matchAll(/<([a-z]+)\s([^>]*?)\/>/g);
  return [...shapes].map(([, tag, attributes], index) => [
    tag,
    {
      ...Object.fromEntries(
        [...attributes!.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
      ),
      key: String(index),
    },
  ]);
}

/**
 * Serves `lucide-react` with Relay's own drawings in `src/icons` in place of the icons of the same
 * name, under every alias lucide gives them. Code keeps importing from `lucide-react`.
 */
export function relayIconsPlugin(): Plugin {
  return {
    name: "relay-icons",
    enforce: "pre",
    async resolveId(source, importer) {
      if (source !== "lucide-react") return null;
      if (importer === VIRTUAL_ID)
        return this.resolve(source, `${ICONS_DIR}index.ts`, { skipSelf: true });
      return importer?.includes("/node_modules/") ? null : VIRTUAL_ID;
    },
    load(id) {
      if (id !== VIRTUAL_ID) return null;
      const exports = Object.entries(lucide as Record<string, unknown>);
      const lines = NodeFS.readdirSync(ICONS_DIR)
        .filter((file) => file.endsWith(".svg"))
        .flatMap((file) => {
          this.addWatchFile(ICONS_DIR + file);
          const name = file.slice(0, -".svg".length);
          const original = (lucide as Record<string, unknown>)[componentName(name)];
          if (original === undefined) this.error(`lucide has no icon named ${name}`);
          const aliases = exports.filter(([, icon]) => icon === original).map(([alias]) => alias);
          const local = `icon_${name.replaceAll("-", "_")}`;
          const node = JSON.stringify(iconNode(NodeFS.readFileSync(ICONS_DIR + file, "utf8")));
          return [
            `const ${local} = /* @__PURE__ */ createLucideIcon(${JSON.stringify(name)}, ${node});`,
            `export { ${aliases.map((alias) => `${local} as ${alias}`).join(", ")} };`,
          ];
        });
      return [
        'import { createLucideIcon } from "lucide-react";',
        'export * from "lucide-react";',
        ...lines,
      ].join("\n");
    },
  };
}
