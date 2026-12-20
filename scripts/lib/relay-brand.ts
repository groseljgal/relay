const PRODUCT_NAME = "Relay";
/**
 * "T3" where it names the product. T3 Connect, T3 Chat, T3 Tools and the T3 team stay: those are
 * upstream's own services and people. So do protocol names such as `T3-Mode-Limit` and `T3.Env`.
 */
const UPSTREAM_NAMES =
  /\bT3[- ]Code\b|\bT3\b(?!-|\.\w|\/| -|(?: (?:Connect|Chat|Tools|team)|['’]s online)\b)/g;

/** The project file, read under its new name too, because every build gets the same one. */
const PROJECT_FILE = /(?<!schema\/)\bt3\.json\b/g;

export const relayName = (text: string) =>
  text.replace(UPSTREAM_NAMES, PRODUCT_NAME).replace(PROJECT_FILE, "relay.json");

interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly value?: unknown;
}

/** Renames inside strings and templates only: `T3` is also a name minifiers give to variables. */
export function relayNameInCode(code: string, parse: (code: string) => unknown): string {
  const edits: Array<readonly [start: number, end: number, text: string]> = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (value === null || typeof value !== "object") return;
    const node = value as Node;
    if (
      node.type === "TemplateElement" ||
      (node.type === "Literal" && typeof node.value === "string")
    ) {
      const text = code.slice(node.start, node.end);
      const renamed = relayName(text);
      if (renamed !== text) edits.push([node.start, node.end, renamed]);
      return;
    }
    Object.values(node).forEach(visit);
  };
  visit(parse(code));
  let renamed = "";
  let from = 0;
  for (const [start, end, text] of edits.toSorted((a, b) => a[0] - b[0])) {
    renamed += code.slice(from, start) + text;
    from = end;
  }
  return renamed + code.slice(from);
}

/**
 * Puts Relay's name into what the builds emit. The sources keep upstream's copy, which sits in
 * about 300 files, so merging a T3 Code release does not conflict on it.
 * ponytail: the swap shifts sourcemap columns on the lines it touches; map the edits if that matters.
 */
export function relayNamePlugin() {
  return {
    name: "relay:product-name",
    renderChunk(this: { parse: (code: string) => unknown }, code: string) {
      return /T3|t3\.json/.test(code)
        ? { code: relayNameInCode(code, (source) => this.parse(source)), map: null }
        : null;
    },
    transformIndexHtml: { order: "post" as const, handler: relayName },
  };
}
