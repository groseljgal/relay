import { describe, expect, it } from "vite-plus/test";

import { claudeLaunchScripts, offeredProjectScripts } from "./claudeLaunchFile.ts";

const commands = (...configurations: ReadonlyArray<object>) =>
  claudeLaunchScripts(JSON.stringify({ version: "0.0.1", configurations })).map(
    (script) => script.command,
  );

describe("claudeLaunchScripts", () => {
  it("turns a server into the command, folder and page Claude's app uses", () => {
    expect(
      claudeLaunchScripts(`{
        "version": "0.0.1", // written by Claude
        "configurations": [
          {
            "name": "web",
            "runtimeExecutable": "npm",
            "runtimeArgs": ["run", "dev"],
            "cwd": "\${workspaceFolder}/apps/web",
            "env": { "NODE_ENV": "development" },
            "port": 3000,
          },
          { "name": "already running", "url": "https://app.localhost:3000" },
          { "name": "broken", "port": "3000" },
          { "name": "api", "program": "server.js", "port": 8080, "url": "https://localhost:8080" },
        ],
      }`),
    ).toEqual([
      {
        name: "web",
        command: "cd -- apps/web && PORT=3000 NODE_ENV=development npm run dev",
        stopOnSettle: true,
        previewUrl: "http://localhost:3000",
        autoOpenPreview: true,
      },
      {
        name: "api",
        command: "PORT=8080 node server.js",
        stopOnSettle: true,
        previewUrl: "https://localhost:8080",
        autoOpenPreview: true,
      },
    ]);
  });

  it("never lets a value become shell code", () => {
    expect(
      commands({
        name: "quoted",
        runtimeExecutable: "my tool",
        runtimeArgs: ["$(id)", "it's; rm x", ""],
        env: { NOTE: "a && b" },
        cwd: "apps/$HOME dir",
      }),
    ).toEqual([`cd -- 'apps/$HOME dir' && NOTE='a && b' 'my tool' '$(id)' 'it'\\''s; rm x' ''`]);
    expect(
      commands(
        { name: "new line", runtimeExecutable: "npm", runtimeArgs: ["run\nid"] },
        { name: "variable", runtimeExecutable: "npm", env: { "A;id;B": "1" } },
      ),
    ).toEqual([]);
  });

  it("keeps t3.json's action when both files name one", () => {
    const launch = claudeLaunchScripts(
      JSON.stringify({
        configurations: [
          { name: "dev", runtimeExecutable: "npm" },
          { name: "docs", runtimeExecutable: "npm" },
        ],
      }),
    );
    expect(
      offeredProjectScripts([{ name: "Dev", command: "vp dev" }], launch).map((script) => [
        script.name,
        script.source,
      ]),
    ).toEqual([
      ["Dev", "t3.json"],
      ["docs", ".claude/launch.json"],
    ]);
  });
});
