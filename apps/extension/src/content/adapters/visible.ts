/** Max characters of page text we ship per question. */
const MAX_CHARS = 12_000;

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "NAV", "FOOTER", "HEADER", "ASIDE"]);

/**
 * Elements that end a line of prose. Everything else is treated as inline, so
 * its text flows together with its neighbours.
 */
const BLOCK = new Set([
  "P",
  "DIV",
  "SECTION",
  "ARTICLE",
  "MAIN",
  "BLOCKQUOTE",
  "PRE",
  "FIGURE",
  "FIGCAPTION",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "UL",
  "OL",
  "DL",
  "DT",
  "DD",
  "TABLE",
  "TR",
  "TD",
  "TH",
  "BR",
  "HR",
  "ADDRESS",
  "DETAILS",
  "SUMMARY",
]);

/**
 * MathML and SVG are foreign elements, so `tagName` keeps the source casing
 * ("math", "svg") while HTML elements report uppercase ("DIV"). Normalize, or
 * every math and svg check silently fails.
 */
function tag(el: Element): string {
  return el.tagName.toUpperCase();
}

/** Equation containers that must be read as one unit, not token by token. */
function isMath(el: Element): boolean {
  return (
    tag(el) === "MATH" ||
    tag(el) === "MJX-CONTAINER" ||
    el.classList.contains("katex") ||
    el.classList.contains("MathJax")
  );
}

/**
 * Equations shredded into MathML tokens arrive as "∫ a b f ′ ( t ) d t", which
 * reads as multiplication. Prefer the LaTeX a renderer left behind; otherwise
 * join the glyphs without inserting spaces, and mark it as math either way.
 */
function mathText(el: Element): string {
  const latex =
    el.getAttribute("alttext") ??
    el.querySelector("annotation")?.textContent ??
    el.querySelector(".katex-mathml annotation")?.textContent;
  if (latex?.trim()) return `$${latex.trim()}$`;

  const visual = el.querySelector(".katex-html") ?? el;
  const glyphs = (visual.textContent ?? "").replace(/\s+/g, "");
  return glyphs ? `$${glyphs}$` : "";
}

interface Bounds {
  top: number;
  bottom: number;
}

function inView(rect: DOMRect, bounds: Bounds): boolean {
  if (rect.height === 0 && rect.width === 0) return false;
  return rect.bottom >= bounds.top && rect.top <= bounds.bottom;
}

function collect(node: Node, bounds: Bounds, out: string[], state: { total: number }): void {
  if (state.total > MAX_CHARS) return;

  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.nodeValue;
    if (!raw) return;

    // Collapse runs of whitespace but DO NOT trim. A text node that is only
    // whitespace is the separator between two inline elements, and a leading
    // or trailing space is what keeps "The " + "Shardbearer" apart.
    const text = raw.replace(/\s+/g, " ");
    if (!text) return;

    // A whitespace-only node has no box, so skip the viewport test for it —
    // otherwise inline separators would vanish and words would fuse.
    if (text !== " ") {
      const range = node.ownerDocument!.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      range.detach();
      if (!inView(rect, bounds)) return;
    }

    out.push(text);
    state.total += text.length;
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const name = tag(el);
  if (SKIP.has(name)) return;

  if (isMath(el)) {
    if (!inView(el.getBoundingClientRect(), bounds)) return;
    const text = mathText(el);
    if (text) {
      // Equations sit inside prose, so keep them spaced from adjacent words.
      out.push(` ${text} `);
      state.total += text.length;
    }
    return; // atomic: never descend into an equation
  }

  for (const child of Array.from(el.childNodes)) collect(child, bounds, out, state);

  // Block elements end a line; without this, "Chapter 3" and the paragraph
  // after it would fuse into "Chapter 3The morning...".
  if (BLOCK.has(name)) out.push("\n");
}

/**
 * Text currently on screen, padded by one viewport above and below — the
 * reader's "here", which is what most questions are actually about.
 */
export function visibleText(doc: Document = document): string {
  const vh = doc.defaultView?.innerHeight ?? 800;
  const out: string[] = [];
  collect(doc.body, { top: -vh, bottom: 2 * vh }, out, { total: 0 });

  // Concatenated with no separator: the source's own whitespace does the work,
  // which is what makes drop caps (<span>T</span>he morning) come out intact.
  return out
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_CHARS);
}
