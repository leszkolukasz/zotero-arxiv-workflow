export function arxivRef(input: string) {
  const m = (input || "")
    .trim()
    .match(
      /^(?:(?:https?:\/\/(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/)|(?:https?:\/\/doi\.org\/)?10\.48550\/arxiv\.|arxiv:\s*)?([a-z.-]+\/\d{7}|\d{4}\.\d{4,5})(?:v([1-9]\d*))?(?:\.pdf)?(?:[?#].*)?$/i,
    );
  return m ? { id: m[1].toLowerCase(), version: Number(m[2] || 0) } : undefined;
}
export function historyRows(s: string) {
  return Array.from(
    s.matchAll(/\[v(\d+)\]\s*([^\n(]*?\d{4}[^\n(]*UTC)/g),
    (m) => ({ v: Number(m[1]), date: m[2].trim() }),
  ).sort((a, b) => b.v - a.v);
}
export function changedFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
) {
  const fmt = (v: unknown) =>
    typeof v === "object" ? JSON.stringify(v) : String(v ?? "") || "—";
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(
      (k) =>
        ![
          "key",
          "version",
          "dateModified",
          "relations",
          "collections",
          "tags",
        ].includes(k) && fmt(a[k]) !== fmt(b[k]),
    )
    .map((k): [string, string, string] => [k, fmt(a[k]), fmt(b[k])]);
}
export function diff(a: Record<string, unknown>, b: Record<string, unknown>) {
  return changedFields(a, b)
    .map(([k, x, y]) => k + " • " + x + " → " + y)
    .join("\n\n");
}
