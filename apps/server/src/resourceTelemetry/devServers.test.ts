import { expect, it } from "vite-plus/test";

import { devServersFrom } from "./devServers.ts";

it("counts each dev server once and leaves builds, tools and plain scripts out", () => {
  const ps = [
    "    1     0 /sbin/launchd",
    "  100     1 /bin/zsh -c npm run dev",
    "  101   100 node /Users/me/My Apps/site/node_modules/.bin/next dev --port 3728",
    "  102   101 next-server (v16.4.6)",
    "  110     1 node /work/web/node_modules/.bin/astro dev --port 4343",
    "  111     1 node /work/lab/node_modules/.bin/vite",
    "  112     1 next-server (v16.4.6)",
    "  120     1 node /work/web/node_modules/.bin/vite build",
    "  121     1 node /work/web/node_modules/.bin/vitest run",
    "  122     1 node /work/tools/mcp-server.mjs",
  ].join("\n");
  expect(devServersFrom(ps)).toEqual([
    { name: "site", port: 3728 },
    { name: "web", port: 4343 },
    { name: "lab", port: null },
    { name: "next-server", port: null },
  ]);
});
