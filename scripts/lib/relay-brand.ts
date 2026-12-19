const PRODUCT_NAME = "Relay";
/** "T3 Connect" and "the T3 team" stay: those are upstream's own service and people. */
const UPSTREAM_NAMES = /\bT3 (?:Code\b|(?=home\b|[Ss]erver\b|threads\b))/g;

export const relayName = (text: string) =>
  text.replace(UPSTREAM_NAMES, (name) => (name === "T3 " ? `${PRODUCT_NAME} ` : PRODUCT_NAME));

/**
 * Puts Relay's name into what the builds emit. The sources keep upstream's copy, which sits in
 * about 300 files, so merging a T3 Code release does not conflict on it.
 * ponytail: the swap shifts sourcemap columns on the lines it touches; map the edits if that matters.
 */
export function relayNamePlugin() {
  return {
    name: "relay:product-name",
    renderChunk(code: string) {
      return code.includes("T3 ") ? { code: relayName(code), map: null } : null;
    },
    transformIndexHtml: { order: "post" as const, handler: relayName },
  };
}
