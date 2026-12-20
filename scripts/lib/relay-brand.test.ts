import { parseAst } from "vite-plus";
import { describe, expect, it } from "vite-plus/test";

import { relayName, relayNameInCode } from "./relay-brand.ts";

describe("relayName", () => {
  it("names the product, and leaves upstream's services and protocol names", () => {
    expect(relayName("Use the T3 home folder. Add it to T3 Code, or T3-Code's server.")).toBe(
      "Use the Relay home folder. Add it to Relay, or Relay's server.",
    );
    const kept = "T3 Connect, T3 Chat, the T3 team, T3-Mode-Limit, [T3.Env], -Namespace T3 -Name";
    expect(relayName(kept)).toBe(kept);
  });

  it("names the project file, and leaves the address of its schema", () => {
    expect(relayName("Projects and their t3.json, https://t3.codes/schema/t3.json")).toBe(
      "Projects and their relay.json, https://t3.codes/schema/t3.json",
    );
  });

  it("never touches a variable called T3", () => {
    const code = 'for (const T3 of ž) { f(T3 in x, `to T3 ${T3}`, "Open in T3"); }';
    expect(relayNameInCode(code, parseAst)).toBe(
      'for (const T3 of ž) { f(T3 in x, `to Relay ${T3}`, "Open in Relay"); }',
    );
  });
});
