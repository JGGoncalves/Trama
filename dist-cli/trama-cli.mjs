// src/cli/tramaCli.ts
import fs2 from "node:fs";
import path2 from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// src/domain/validators/duplicates.ts
function normalizeText(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function normalizeIdentifier(value) {
  return value.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/i, "").replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//, "arxiv:").replace(/\.pdf$/i, "").replace(/(arxiv:[^/]+)v\d+$/i, "$1").replace(/[^a-z0-9./_-]/g, "");
}
function findDuplicateReference(candidate, existingReferences) {
  const candId = candidate.identifier ? normalizeIdentifier(candidate.identifier) : "";
  const candTitle = normalizeText(candidate.title);
  const candKey = candidate.citeKey.trim().toLowerCase();
  for (const ref of existingReferences) {
    if (candId && ref.identifier && normalizeIdentifier(ref.identifier) === candId) {
      return { existing: ref, reason: "identifier" };
    }
    if (candTitle && ref.year === candidate.year && normalizeText(ref.title) === candTitle) {
      return { existing: ref, reason: "title_year" };
    }
    if (candKey && ref.citeKey.toLowerCase() === candKey && ref.year === candidate.year && (!candId || !ref.identifier)) {
      return { existing: ref, reason: "citeKey" };
    }
  }
  return null;
}

// src/domain/citation/citationFormatter.ts
var CSL_STYLE_CATALOG = [
  {
    id: "apa",
    label: "APA 7",
    numberedHeadings: false,
    centeredLevel1: true,
    bibliographyHeading: "References",
    citationMode: "author-date"
  },
  {
    id: "abnt",
    label: "ABNT",
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: "REFER\xCANCIAS",
    citationMode: "author-date"
  },
  {
    id: "ieee",
    label: "IEEE",
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: "References",
    citationMode: "numeric"
  },
  {
    id: "vancouver",
    label: "Vancouver",
    numberedHeadings: true,
    centeredLevel1: false,
    bibliographyHeading: "References",
    citationMode: "numeric"
  },
  {
    id: "chicago",
    label: "Chicago",
    numberedHeadings: false,
    centeredLevel1: false,
    bibliographyHeading: "Bibliography",
    citationMode: "author-date"
  },
  {
    id: "mla",
    label: "MLA 9",
    numberedHeadings: false,
    centeredLevel1: false,
    bibliographyHeading: "Works Cited",
    citationMode: "author-page"
  }
];
function getCslStyleMeta(style) {
  return CSL_STYLE_CATALOG.find((s) => s.id === style) ?? CSL_STYLE_CATALOG[0];
}
function formatSectionHeading(title, order, style) {
  const cleanTitle = title.trim();
  const meta = getCslStyleMeta(style);
  if (!meta.numberedHeadings) {
    return cleanTitle;
  }
  return `${order + 1}. ${cleanTitle}`;
}
function extractLastName(fullName) {
  const clean = fullName.trim();
  if (!clean) return "Autor";
  if (clean.includes(",")) {
    return (clean.split(",")[0] ?? clean).trim();
  }
  const parts = clean.split(/\s+/);
  return parts.at(-1) ?? clean;
}
function formatAuthorInverted(fullName) {
  const clean = fullName.trim();
  if (!clean) return "AUTOR";
  if (clean.includes(",")) return clean;
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return clean;
  const last = parts.at(-1) ?? "";
  const given = parts.slice(0, -1).join(" ");
  return `${last}, ${given}`;
}
function formatInlineCitationStyled(ref, style, placement = "parenthetical", location, numericIndex) {
  const lastNames = ref.authors.map(extractLastName);
  const locPart = location?.trim() ? `, ${location.trim()}` : "";
  if (style === "ieee") {
    const idx = numericIndex ?? 1;
    return location?.trim() ? `[${idx}, ${location.trim()}]` : `[${idx}]`;
  }
  if (style === "vancouver") {
    const idx = numericIndex ?? 1;
    return location?.trim() ? `(${idx}, ${location.trim()})` : `(${idx})`;
  }
  if (style === "mla") {
    const pageOnly = location?.trim() ? ` ${location.trim().replace(/^p\.\s*/i, "")}` : "";
    const mlaAuthors = lastNames.length >= 3 ? `${lastNames[0] ?? "Author"} et al.` : lastNames.length === 2 ? `${lastNames[0]} and ${lastNames[1]}` : lastNames[0] ?? "Author";
    if (placement === "parenthetical") {
      return `(${mlaAuthors}${pageOnly})`;
    }
    return pageOnly ? `${mlaAuthors} (${pageOnly.trim()})` : mlaAuthors;
  }
  if (style === "chicago") {
    const chiAuthors = lastNames.length >= 4 ? `${lastNames[0] ?? "Author"} et al.` : lastNames.length === 2 ? `${lastNames[0]} and ${lastNames[1]}` : lastNames.length === 3 ? `${lastNames[0]}, ${lastNames[1]}, and ${lastNames[2]}` : lastNames[0] ?? "Author";
    if (placement === "parenthetical") {
      return `(${chiAuthors} ${ref.year}${locPart})`;
    }
    return `${chiAuthors} (${ref.year}${locPart})`;
  }
  if (style === "abnt") {
    const etAl = lastNames.length > 3;
    const authorLabelUpper = etAl ? `${(lastNames[0] ?? "AUTOR").toUpperCase()} et al.` : lastNames.map((n) => n.toUpperCase()).join("; ");
    if (placement === "parenthetical") {
      return `(${authorLabelUpper}, ${ref.year}${locPart})`;
    }
    const authorLabelNarrative = etAl ? `${lastNames[0] ?? "Autor"} et al.` : lastNames.length === 2 ? `${lastNames[0]} e ${lastNames[1]}` : lastNames.join(", ");
    return `${authorLabelNarrative} (${ref.year}${locPart})`;
  }
  const etAlApa = lastNames.length >= 3;
  const apaParentheticalAuthors = etAlApa ? `${lastNames[0] ?? "Author"} et al.` : lastNames.length === 2 ? `${lastNames[0]} & ${lastNames[1]}` : lastNames[0] ?? "Author";
  if (placement === "parenthetical") {
    return `(${apaParentheticalAuthors}, ${ref.year}${locPart})`;
  }
  const apaNarrativeAuthors = etAlApa ? `${lastNames[0] ?? "Author"} et al.` : lastNames.length === 2 ? `${lastNames[0]} and ${lastNames[1]}` : lastNames[0] ?? "Author";
  return `${apaNarrativeAuthors} (${ref.year}${locPart})`;
}
function formatBibliographyEntry(ref, style, numericIndex) {
  if (style === "ieee") {
    const ieeeAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const [last, given] = inverted.split(",").map((s) => s.trim());
      if (!given) return last ?? "Author";
      const initials = given.split(/\s+/).map((p) => `${p[0]?.toUpperCase() ?? ""}.`).join(" ");
      return `${initials} ${last}`;
    });
    const authorsStr2 = ieeeAuthors.length > 3 ? `${ieeeAuthors[0]} et al.` : ieeeAuthors.join(", ");
    const venuePart2 = ref.venue ? ` ${ref.venue},` : "";
    const idPart2 = ref.identifier ? ref.identifier.startsWith("10.") ? ` doi: ${ref.identifier}.` : ` ${ref.identifier}.` : "";
    const idx = numericIndex ?? 1;
    return `[${idx}] ${authorsStr2}, "${ref.title},"${venuePart2} ${ref.year}.${idPart2}`.replace(/\s+/g, " ").trim();
  }
  if (style === "vancouver") {
    const vanAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const [last, given] = inverted.split(",").map((s) => s.trim());
      if (!given) return last ?? "Author";
      const initials = given.split(/\s+/).map((p) => p[0]?.toUpperCase() ?? "").join("");
      return `${last} ${initials}`;
    });
    const authorsStr2 = vanAuthors.length > 6 ? `${vanAuthors.slice(0, 6).join(", ")}, et al` : vanAuthors.join(", ");
    const venuePart2 = ref.venue ? ` ${ref.venue}.` : "";
    const idx = numericIndex ?? 1;
    return `${idx}. ${authorsStr2}. ${ref.title}.${venuePart2} ${ref.year}.`.replace(/\s+/g, " ").trim();
  }
  if (style === "chicago") {
    const first = formatAuthorInverted(ref.authors[0] ?? "Author");
    const rest = ref.authors.slice(1);
    const authorsStr2 = rest.length > 0 ? `${first}, and ${rest.join(", ")}` : first;
    const venuePart2 = ref.venue ? ` ${ref.venue}.` : "";
    const idPart2 = ref.identifier ? ` ${ref.identifier}.` : "";
    return `${authorsStr2}. ${ref.year}. "${ref.title}."${venuePart2}${idPart2}`.replace(/\s+/g, " ").trim();
  }
  if (style === "mla") {
    const first = formatAuthorInverted(ref.authors[0] ?? "Author");
    const authorsStr2 = ref.authors.length >= 3 ? `${first}, et al` : ref.authors.length === 2 ? `${first}, and ${ref.authors[1]}` : first;
    const venuePart2 = ref.venue ? ` ${ref.venue},` : "";
    const idPart2 = ref.identifier ? ` ${ref.identifier}.` : "";
    return `${authorsStr2}. "${ref.title}."${venuePart2} ${ref.year}.${idPart2}`.replace(/\s+/g, " ").trim();
  }
  if (style === "abnt") {
    const formattedAuthors = ref.authors.map((a) => {
      const inverted = formatAuthorInverted(a);
      const commaIdx = inverted.indexOf(",");
      if (commaIdx === -1) return inverted.toUpperCase();
      return `${inverted.slice(0, commaIdx).toUpperCase()}${inverted.slice(commaIdx)}`;
    });
    const authorsStr2 = formattedAuthors.length > 3 ? `${formattedAuthors[0]} et al.` : formattedAuthors.join("; ");
    const venuePart2 = ref.venue ? ` ${ref.venue},` : "";
    const idPart2 = ref.identifier ? ref.identifier.startsWith("http") ? ` Dispon\xEDvel em: ${ref.identifier}.` : ` DOI/ID: ${ref.identifier}.` : "";
    return `${authorsStr2.replace(/\.$/, "")}. ${ref.title}.${venuePart2} ${ref.year}.${idPart2}`.replace(/\s+/g, " ").trim();
  }
  const apaAuthors = ref.authors.map((a) => {
    const inverted = formatAuthorInverted(a);
    const [last, given] = inverted.split(",").map((s) => s.trim());
    if (!given) return last ?? "Author";
    const initials = given.split(/\s+/).map((p) => `${p[0]?.toUpperCase() ?? ""}.`).join(" ");
    return `${last}, ${initials}`;
  });
  const authorsStr = apaAuthors.length > 1 ? `${apaAuthors.slice(0, -1).join(", ")}, & ${apaAuthors.at(-1)}` : apaAuthors[0] ?? "Author";
  const venuePart = ref.venue ? ` ${ref.venue}.` : "";
  const idPart = ref.identifier ? ` ${ref.identifier}` : "";
  return `${authorsStr} (${ref.year}). ${ref.title}.${venuePart}${idPart}`.replace(/\s+/g, " ").trim();
}
function formatBibliographyList(references, style, numericOrder) {
  const meta = getCslStyleMeta(style);
  if (meta.citationMode === "numeric") {
    const ordered = numericOrder ? [...references].sort((a, b) => {
      const oa = numericOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const ob = numericOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return oa - ob;
    }) : references;
    return ordered.map(
      (r, idx) => formatBibliographyEntry(r, style, numericOrder?.get(r.id) ?? idx + 1)
    );
  }
  const sorted = [...references].sort((a, b) => {
    const aLast = extractLastName(a.authors[0] ?? "").toLowerCase();
    const bLast = extractLastName(b.authors[0] ?? "").toLowerCase();
    if (aLast !== bLast) return aLast.localeCompare(bLast);
    return a.year - b.year;
  });
  return sorted.map((r) => formatBibliographyEntry(r, style));
}
function buildDocumentNumericOrder(texts, references, extraReferenceIds = []) {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const refById = new Map(references.map((r) => [r.id, r]));
  const order = /* @__PURE__ */ new Map();
  const regex = /\[@([a-zA-Z0-9_-]+)(?:,\s*[^\]]+)?\]/g;
  for (const text of texts) {
    let match = regex.exec(text);
    while (match !== null) {
      const ref = refByKey.get((match[1] ?? "").toLowerCase());
      if (ref && !order.has(ref.id)) {
        order.set(ref.id, order.size + 1);
      }
      match = regex.exec(text);
    }
    regex.lastIndex = 0;
  }
  for (const id of extraReferenceIds) {
    const ref = refById.get(id);
    if (ref && !order.has(ref.id)) {
      order.set(ref.id, order.size + 1);
    }
  }
  return order;
}
function renderTextWithCitationStyle(text, references, style, sharedNumericOrder) {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const numericOrder = sharedNumericOrder ?? /* @__PURE__ */ new Map();
  return text.replace(/\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g, (full, key, loc) => {
    const ref = refByKey.get(key.toLowerCase());
    if (!ref) return full;
    let numIdx = numericOrder.get(ref.id);
    if (numIdx === void 0) {
      numIdx = numericOrder.size + 1;
      numericOrder.set(ref.id, numIdx);
    }
    return formatInlineCitationStyled(ref, style, "parenthetical", loc, numIdx);
  });
}
function extractCitedReferencesFromTexts(texts, references, extraReferenceIds = []) {
  const refByKey = new Map(references.map((r) => [r.citeKey.toLowerCase(), r]));
  const refById = new Map(references.map((r) => [r.id, r]));
  const found = /* @__PURE__ */ new Map();
  for (const id of extraReferenceIds) {
    const ref = refById.get(id);
    if (ref) found.set(ref.id, ref);
  }
  const regex = /\[@([a-zA-Z0-9_-]+)(?:,\s*[^\]]+)?\]/g;
  for (const text of texts) {
    let match = regex.exec(text);
    while (match !== null) {
      const key = (match[1] ?? "").toLowerCase();
      const ref = refByKey.get(key);
      if (ref) found.set(ref.id, ref);
      match = regex.exec(text);
    }
    regex.lastIndex = 0;
  }
  return Array.from(found.values());
}

// src/domain/editor/markdownLatex.ts
function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}
function parseTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const alignments = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    if (cell.startsWith(":") && cell.endsWith(":")) {
      alignments.push("center");
    } else if (cell.endsWith(":")) {
      alignments.push("right");
    } else {
      alignments.push("left");
    }
  }
  return alignments;
}
var FIGURE_LINE_REGEX = /^!\[([^\]]*)\]\(([^)]+)\)(?:\{#([a-zA-Z0-9_:-]+)\})?$/;
var TABLE_META_REGEX = /^(?:Table|Tabela)\s*:\s*(.+)$/i;
function splitCaptionAndNote(raw) {
  const idx = raw.indexOf("|");
  if (idx === -1) {
    return { caption: raw.trim() };
  }
  const caption = raw.slice(0, idx).trim();
  const rawNote = raw.slice(idx + 1).trim().replace(/^(?:Note|Fonte|Source)\s*[:.]\s*/i, "").trim();
  const isAdapted = /^(?:adapted\s+from|adaptado\s+de)\b/i.test(rawNote);
  return { caption, note: rawNote || void 0, isAdapted };
}
var LATEX_SYMBOLS = {
  "\\alpha": "\u03B1",
  "\\beta": "\u03B2",
  "\\gamma": "\u03B3",
  "\\delta": "\u03B4",
  "\\epsilon": "\u03B5",
  "\\varepsilon": "\u03B5",
  "\\zeta": "\u03B6",
  "\\eta": "\u03B7",
  "\\theta": "\u03B8",
  "\\iota": "\u03B9",
  "\\kappa": "\u03BA",
  "\\lambda": "\u03BB",
  "\\mu": "\u03BC",
  "\\nu": "\u03BD",
  "\\xi": "\u03BE",
  "\\pi": "\u03C0",
  "\\rho": "\u03C1",
  "\\sigma": "\u03C3",
  "\\tau": "\u03C4",
  "\\upsilon": "\u03C5",
  "\\phi": "\u03C6",
  "\\varphi": "\u03C6",
  "\\chi": "\u03C7",
  "\\psi": "\u03C8",
  "\\omega": "\u03C9",
  "\\Gamma": "\u0393",
  "\\Delta": "\u0394",
  "\\Theta": "\u0398",
  "\\Lambda": "\u039B",
  "\\Xi": "\u039E",
  "\\Pi": "\u03A0",
  "\\Sigma": "\u03A3",
  "\\Phi": "\u03A6",
  "\\Psi": "\u03A8",
  "\\Omega": "\u03A9",
  "\\sum": "\u2211",
  "\\prod": "\u220F",
  "\\int": "\u222B",
  "\\iint": "\u222C",
  "\\oint": "\u222E",
  "\\partial": "\u2202",
  "\\nabla": "\u2207",
  "\\infty": "\u221E",
  "\\leq": "\u2264",
  "\\le": "\u2264",
  "\\geq": "\u2265",
  "\\ge": "\u2265",
  "\\neq": "\u2260",
  "\\ne": "\u2260",
  "\\approx": "\u2248",
  "\\equiv": "\u2261",
  "\\sim": "\u223C",
  "\\propto": "\u221D",
  "\\times": "\xD7",
  "\\cdot": "\xB7",
  "\\div": "\xF7",
  "\\pm": "\xB1",
  "\\mp": "\u2213",
  "\\to": "\u2192",
  "\\rightarrow": "\u2192",
  "\\leftarrow": "\u2190",
  "\\leftrightarrow": "\u2194",
  "\\Rightarrow": "\u21D2",
  "\\Leftarrow": "\u21D0",
  "\\Leftrightarrow": "\u21D4",
  "\\mapsto": "\u21A6",
  "\\in": "\u2208",
  "\\notin": "\u2209",
  "\\subset": "\u2282",
  "\\subseteq": "\u2286",
  "\\supset": "\u2283",
  "\\supseteq": "\u2287",
  "\\cup": "\u222A",
  "\\cap": "\u2229",
  "\\emptyset": "\u2205",
  "\\forall": "\u2200",
  "\\exists": "\u2203",
  "\\neg": "\xAC",
  "\\land": "\u2227",
  "\\lor": "\u2228",
  "\\dots": "\u2026",
  "\\ldots": "\u2026",
  "\\cdots": "\u22EF",
  "\\degree": "\xB0"
};
var SUPERSCRIPT_MAP = {
  "0": "\u2070",
  "1": "\xB9",
  "2": "\xB2",
  "3": "\xB3",
  "4": "\u2074",
  "5": "\u2075",
  "6": "\u2076",
  "7": "\u2077",
  "8": "\u2078",
  "9": "\u2079",
  "+": "\u207A",
  "-": "\u207B",
  "=": "\u207C",
  "(": "\u207D",
  ")": "\u207E",
  "n": "\u207F",
  "i": "\u2071",
  "x": "\u02E3",
  "y": "\u02B8",
  "T": "\u1D40"
};
var SUBSCRIPT_MAP = {
  "0": "\u2080",
  "1": "\u2081",
  "2": "\u2082",
  "3": "\u2083",
  "4": "\u2084",
  "5": "\u2085",
  "6": "\u2086",
  "7": "\u2087",
  "8": "\u2088",
  "9": "\u2089",
  "+": "\u208A",
  "-": "\u208B",
  "=": "\u208C",
  "(": "\u208D",
  ")": "\u208E",
  "a": "\u2090",
  "e": "\u2091",
  "h": "\u2095",
  "i": "\u1D62",
  "j": "\u2C7C",
  "k": "\u2096",
  "l": "\u2097",
  "m": "\u2098",
  "n": "\u2099",
  "o": "\u2092",
  "p": "\u209A",
  "r": "\u1D63",
  "s": "\u209B",
  "t": "\u209C",
  "u": "\u1D64",
  "v": "\u1D65",
  "x": "\u2093"
};
var BLACKBOARD_MAP = {
  R: "\u211D",
  N: "\u2115",
  Z: "\u2124",
  Q: "\u211A",
  C: "\u2102",
  P: "\u2119",
  E: "\u{1D53C}"
};
function mapScriptChars(input, table, fallbackPrefix) {
  const mapped = [...input].map((ch) => table[ch]);
  if (mapped.every((m) => m !== void 0)) {
    return mapped.join("");
  }
  return `${fallbackPrefix}${input}`;
}
function isLikelyInlineMath(inner) {
  if (!inner || /^\s|\s$/.test(inner) || inner.includes("\n")) return false;
  if (/^\d+(?:[.,]\d+)?\s+/.test(inner) && !/[\\=^_+*/<>]/.test(inner)) {
    return false;
  }
  return true;
}
function renderLatexMathToUnicode(latex) {
  let out = latex.trim();
  out = out.replace(/\\mathbb\{([A-Z])\}/g, (_m, ch) => BLACKBOARD_MAP[ch] ?? ch);
  for (let pass = 0; pass < 3; pass += 1) {
    const prev = out;
    out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, "$1");
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)");
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, "\u221A($1)");
    if (out === prev) break;
  }
  for (const [cmd, sym] of Object.entries(LATEX_SYMBOLS)) {
    const escaped = cmd.replace(/\\/g, "\\\\");
    out = out.replace(new RegExp(`${escaped}(?![a-zA-Z])`, "g"), sym);
  }
  out = out.replace(/\^\{([^{}]+)\}/g, (_m, g) => mapScriptChars(g, SUPERSCRIPT_MAP, "^"));
  out = out.replace(/\^([a-zA-Z0-9+\-])/g, (_m, g) => mapScriptChars(g, SUPERSCRIPT_MAP, "^"));
  out = out.replace(/_\{([^{}]+)\}/g, (_m, g) => mapScriptChars(g, SUBSCRIPT_MAP, "_"));
  out = out.replace(/_([a-zA-Z0-9+\-])/g, (_m, g) => mapScriptChars(g, SUBSCRIPT_MAP, "_"));
  return out.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}
function latexMathToTypstMath(latex) {
  let out = latex.trim();
  out = out.replace(/\\(?:left|right)([()\[\]|.])/g, (_m, d) => d === "." ? "" : d);
  for (let pass = 0; pass < 3; pass += 1) {
    const prev = out;
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "frac($1, $2)");
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)");
    out = out.replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '"$1"');
    if (out === prev) break;
  }
  const cmdMap = [
    [/\\leq?(?![a-zA-Z])/g, "<="],
    [/\\geq?(?![a-zA-Z])/g, ">="],
    [/\\neq?(?![a-zA-Z])/g, "!="],
    [/\\approx(?![a-zA-Z])/g, "approx"],
    [/\\times(?![a-zA-Z])/g, "times"],
    [/\\cdot(?![a-zA-Z])/g, "dot"],
    [/\\pm(?![a-zA-Z])/g, "plus.minus"],
    [/\\infty(?![a-zA-Z])/g, "infinity"],
    [/\\to(?![a-zA-Z])/g, "->"],
    [/\\rightarrow(?![a-zA-Z])/g, "->"],
    [/\\leftarrow(?![a-zA-Z])/g, "<-"],
    [/\\Rightarrow(?![a-zA-Z])/g, "=>"],
    [/\\mathbb\{([A-Z])\}/g, "$1"],
    [/\\([a-zA-Z]+)(?![a-zA-Z])/g, "$1"]
  ];
  for (const [re, rep] of cmdMap) {
    out = out.replace(re, rep);
  }
  out = out.replace(/\^\{([^{}]+)\}/g, "^($1)");
  out = out.replace(/_\{([^{}]+)\}/g, "_($1)");
  return out.replace(/\s+/g, " ").trim();
}
function parseInlineTokens(input) {
  const tokens = [];
  let cursor = 0;
  const pushText = (value) => {
    if (!value) return;
    const prev = tokens.at(-1);
    if (prev && prev.type === "text") {
      prev.value += value;
    } else {
      tokens.push({ type: "text", value });
    }
  };
  while (cursor < input.length) {
    if (input[cursor] === "$" && input[cursor + 1] !== "$") {
      const end = input.indexOf("$", cursor + 1);
      if (end > cursor + 1) {
        const latex = input.slice(cursor + 1, end);
        if (isLikelyInlineMath(latex)) {
          tokens.push({ type: "math", latex, display: renderLatexMathToUnicode(latex) });
          cursor = end + 1;
          continue;
        }
      }
    }
    if (input[cursor] === "`") {
      const end = input.indexOf("`", cursor + 1);
      if (end > cursor + 1) {
        tokens.push({ type: "code", value: input.slice(cursor + 1, end) });
        cursor = end + 1;
        continue;
      }
    }
    if (input[cursor] === "*" && input[cursor + 1] === "*" || input[cursor] === "_" && input[cursor + 1] === "_") {
      const delim = input.slice(cursor, cursor + 2);
      const end = input.indexOf(delim, cursor + 2);
      if (end > cursor + 2) {
        const inner = input.slice(cursor + 2, end);
        tokens.push({ type: "bold", children: parseInlineTokens(inner) });
        cursor = end + 2;
        continue;
      }
    }
    if (input[cursor] === "*" || input[cursor] === "_") {
      const delim = input[cursor];
      const end = input.indexOf(delim, cursor + 1);
      if (end > cursor + 1) {
        const inner = input.slice(cursor + 1, end);
        tokens.push({ type: "italic", children: parseInlineTokens(inner) });
        cursor = end + 1;
        continue;
      }
    }
    if (input[cursor] === "[" && input[cursor + 1] === "^") {
      const closeBracket = input.indexOf("]", cursor + 2);
      if (closeBracket > cursor + 2 && input[closeBracket + 1] !== ":") {
        const id = input.slice(cursor + 2, closeBracket).trim();
        const numMatch = /^\d+$/.exec(id);
        tokens.push({
          type: "footnote",
          id,
          number: numMatch ? Number.parseInt(id, 10) : 0
        });
        cursor = closeBracket + 1;
        continue;
      }
    }
    if (input[cursor] === "[") {
      const closeBracket = input.indexOf("]", cursor + 1);
      if (closeBracket > cursor + 1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = input.slice(cursor + 1, closeBracket);
          const url = input.slice(closeBracket + 2, closeParen);
          tokens.push({ type: "link", label, url });
          cursor = closeParen + 1;
          continue;
        }
      }
    }
    pushText(input[cursor]);
    cursor += 1;
  }
  return tokens;
}
function parseMarkdownLatexBlocks(input, options) {
  const rawLines = input.replace(/\r\n/g, "\n").replace(/\s*---pagebreak---\s*/gi, "\n\n---pagebreak---\n\n").split("\n");
  const footnoteDefs = /* @__PURE__ */ new Map();
  const lines = [];
  for (const rawLine of rawLines) {
    const fnMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/.exec(rawLine.trim());
    if (fnMatch) {
      footnoteDefs.set(fnMatch[1], fnMatch[2].trim());
    } else {
      lines.push(rawLine);
    }
  }
  const blocks = [];
  let figureCounter = options?.figureOffset ?? 0;
  let tableCounter = options?.tableOffset ?? 0;
  let pendingTableMeta = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (/^(?:---pagebreak---|#pagebreak\(\))$/i.test(trimmed)) {
      blocks.push({ type: "page_break" });
      i += 1;
      continue;
    }
    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push({ type: "code_block", language, code: codeLines.join("\n") });
      continue;
    }
    if (trimmed.startsWith("$$")) {
      if (trimmed.endsWith("$$") && trimmed.length > 4) {
        const latex2 = trimmed.slice(2, -2).trim();
        blocks.push({ type: "math_block", latex: latex2, display: renderLatexMathToUnicode(latex2) });
        i += 1;
        continue;
      }
      const mathLines = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length) {
        const current = (lines[i] ?? "").trim();
        if (current.endsWith("$$")) {
          mathLines.push(current.slice(0, -2));
          i += 1;
          break;
        }
        mathLines.push(lines[i] ?? "");
        i += 1;
      }
      const latex = mathLines.join("\n").trim();
      blocks.push({ type: "math_block", latex, display: renderLatexMathToUnicode(latex) });
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }
    const headingMatch = /^(#{1,5}|={1,5})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length);
      blocks.push({ type: "heading", level, tokens: parseInlineTokens(headingMatch[2].trim()) });
      i += 1;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", tokens: parseInlineTokens(quoteLines.join(" ")) });
      continue;
    }
    const isUl = /^[-*+]\s+/.test(trimmed);
    const isOl = /^\d+\.\s+/.test(trimmed);
    if (isUl || isOl) {
      const items = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const match = isUl ? /^[-*+]\s+(.+)$/.exec(cur) : /^\d+\.\s+(.+)$/.exec(cur);
        if (!match) break;
        items.push(parseInlineTokens(match[1].trim()));
        i += 1;
      }
      blocks.push({ type: "list", ordered: isOl, items });
      continue;
    }
    const tableMetaMatch = TABLE_META_REGEX.exec(trimmed);
    if (tableMetaMatch && i + 2 < lines.length && (lines[i + 1] ?? "").trim().includes("|") && parseTableSeparator(lines[i + 2] ?? "") !== null) {
      pendingTableMeta = splitCaptionAndNote(tableMetaMatch[1] ?? "");
      i += 1;
      continue;
    }
    const figureMatch = FIGURE_LINE_REGEX.exec(trimmed);
    if (figureMatch) {
      figureCounter += 1;
      const { caption, note, isAdapted } = splitCaptionAndNote(figureMatch[1] ?? "");
      blocks.push({
        type: "figure",
        caption,
        note,
        isAdapted,
        src: (figureMatch[2] ?? "").trim(),
        figureNumber: figureCounter,
        label: figureMatch[3]
      });
      i += 1;
      continue;
    }
    if (trimmed.includes("|") && i + 1 < lines.length) {
      const sepAlignments = parseTableSeparator(lines[i + 1] ?? "");
      if (sepAlignments) {
        tableCounter += 1;
        const headerCells = splitTableRow(trimmed).map((c) => parseInlineTokens(c));
        const rows = [];
        i += 2;
        while (i < lines.length) {
          const rowTrim = (lines[i] ?? "").trim();
          if (!rowTrim || !rowTrim.includes("|")) break;
          rows.push(splitTableRow(rowTrim).map((c) => parseInlineTokens(c)));
          i += 1;
        }
        blocks.push({
          type: "table",
          tableNumber: tableCounter,
          caption: pendingTableMeta?.caption,
          note: pendingTableMeta?.note,
          headers: headerCells,
          alignments: sepAlignments,
          rows
        });
        pendingTableMeta = null;
        continue;
      }
    }
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      const curTrim = cur.trim();
      if (!curTrim || curTrim.startsWith("```") || curTrim.startsWith("$$") || /^(?:---pagebreak---|#pagebreak\(\))$/i.test(curTrim) || /^(#{1,5}|={1,5})\s+/.test(curTrim) || curTrim.startsWith(">") || /^[-*+]\s+/.test(curTrim) || /^\d+\.\s+/.test(curTrim) || /^(-{3,}|\*{3,})$/.test(curTrim) || TABLE_META_REGEX.test(curTrim) || FIGURE_LINE_REGEX.test(curTrim) || curTrim.includes("|") && i + 1 < lines.length && parseTableSeparator(lines[i + 1] ?? "") !== null) {
        if (paraLines.length === 0) {
          paraLines.push(cur);
          i += 1;
        }
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    blocks.push({ type: "paragraph", tokens: parseInlineTokens(paraLines.join(" ")) });
  }
  if (footnoteDefs.size > 0) {
    let fnIdx = 0;
    const items = Array.from(footnoteDefs.entries()).map(([id, text]) => {
      fnIdx += 1;
      const numMatch = /^\d+$/.exec(id);
      return {
        id,
        number: numMatch ? Number.parseInt(id, 10) : fnIdx,
        tokens: parseInlineTokens(text)
      };
    });
    blocks.push({ type: "footnotes", items });
  }
  return blocks;
}
function resolveMediaCrossReferences(text, media, style) {
  const figWord = style === "abnt" ? "Figura" : style === "ieee" || style === "mla" ? "Fig." : "Figure";
  const tblWord = style === "abnt" ? "Tabela" : "Table";
  return text.replace(/\[@(fig|tbl):([a-zA-Z0-9_-]+)\]/gi, (full, kind, target) => {
    const isFig = kind.toLowerCase() === "fig";
    const list = isFig ? media.figures : media.tables;
    const byLabel = list.find((m) => m.label?.toLowerCase() === `${kind.toLowerCase()}:${target.toLowerCase()}` || m.label?.toLowerCase() === target.toLowerCase());
    if (byLabel) return `${isFig ? figWord : tblWord} ${byLabel.number}`;
    const num = Number.parseInt(target, 10);
    if (Number.isInteger(num) && num > 0 && num <= list.length) {
      return `${isFig ? figWord : tblWord} ${num}`;
    }
    return full;
  });
}
function extractMediaListsFromSections(sections) {
  const figures = [];
  const tables = [];
  for (const sec of sections) {
    const blocks = parseMarkdownLatexBlocks(sec.content, {
      figureOffset: figures.length,
      tableOffset: tables.length
    });
    for (const blk of blocks) {
      if (blk.type === "figure") {
        figures.push({
          number: blk.figureNumber,
          caption: blk.caption,
          note: blk.note,
          label: blk.label,
          sectionTitle: sec.title
        });
      } else if (blk.type === "table") {
        tables.push({
          number: blk.tableNumber,
          caption: blk.caption ?? "",
          note: blk.note,
          sectionTitle: sec.title
        });
      }
    }
  }
  return { figures, tables };
}

// src/domain/entities/types.ts
var NOTE_CARD_TYPE_LABELS = {
  citacao_direta: "Direct Quote",
  parafrase: "Paraphrase",
  nota_analitica: "Analytical Note",
  metodologia: "Methodology",
  resultado_empirico: "Empirical Finding",
  contra_argumento: "Counter-Argument"
};

// src/domain/export/exporters.ts
var BIBTEX_TYPE_MAP = {
  artigo: "article",
  livro: "book",
  capitulo: "incollection",
  tese_dissertacao: "phdthesis",
  documento_site: "misc"
};
function escapeBibTeX(value) {
  return value.replace(/[{}]/g, (ch) => ch === "{" ? "\\{" : "\\}").replace(/([%&#_])/g, "\\$1");
}
function referenceToBibTeX(ref) {
  const entryType = BIBTEX_TYPE_MAP[ref.type];
  const fields = [
    ["title", ref.title, false],
    ["author", ref.authors.join(" and "), false],
    ["year", String(ref.year), true]
  ];
  if (ref.venue) {
    const venueField = ref.type === "artigo" ? "journal" : ref.type === "capitulo" ? "booktitle" : ref.type === "livro" ? "publisher" : "howpublished";
    fields.push([venueField, ref.venue, false]);
  }
  if (ref.identifier) {
    const idLower = ref.identifier.toLowerCase();
    if (idLower.startsWith("http://") || idLower.startsWith("https://")) {
      fields.push(["url", ref.identifier, true]);
    } else if (idLower.startsWith("10.") || idLower.includes("doi.org")) {
      fields.push(["doi", ref.identifier, true]);
    } else {
      fields.push(["isbn", ref.identifier, true]);
    }
  }
  if (ref.tags.length > 0) {
    fields.push(["keywords", ref.tags.join(", "), false]);
  }
  const body = fields.map(([key, val, raw]) => `  ${key} = {${raw ? val : escapeBibTeX(val)}}`).join(",\n");
  return `@${entryType}{${ref.citeKey},
${body}
}`;
}
function exportReferencesToBibTeX(references) {
  return references.map(referenceToBibTeX).join("\n\n");
}
function escapeTypst(raw) {
  return raw.replace(/\\/g, "\\\\").replace(/#/g, "\\#").replace(/\$/g, "\\$").replace(/</g, "\\<").replace(/>/g, "\\>").replace(/@/g, "\\@").replace(/\*/g, "\\*").replace(/_/g, "\\_").replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/~/g, "\\~").replace(/\/\//g, "\\/\\/").replace(/\/\*/g, "\\/*");
}
function formatTypstInline(raw, footnotes, nativeRefKeys) {
  const tokens = [];
  let tokenized = raw.replace(/\[@([a-zA-Z0-9_-]+)(?:,\s*([^\]]+))?\]/g, (_m, key, loc) => {
    const idx = tokens.length;
    if (loc && loc.trim()) {
      tokens.push(`#cite(<${key}>, supplement: [${escapeTypst(loc.trim())}])`);
    } else {
      tokens.push(`@${key}`);
    }
    return `@@TYPSTTOK${idx}@@`;
  });
  if (nativeRefKeys && nativeRefKeys.size > 0) {
    tokenized = tokenized.replace(/(^|[^\w\\])@([a-zA-Z0-9_-]+)/g, (full, prefix, key) => {
      if (!nativeRefKeys.has(key)) return full;
      const idx = tokens.length;
      tokens.push(`@${key}`);
      return `${prefix}@@TYPSTTOK${idx}@@`;
    });
  }
  tokenized = tokenized.replace(/\[\^([a-zA-Z0-9_-]+)\]/g, (full, id) => {
    const note = footnotes.get(id);
    if (!note) return full;
    const idx = tokens.length;
    tokens.push(`#footnote[${escapeTypst(note)}]`);
    return `@@TYPSTTOK${idx}@@`;
  }).replace(/\$\$([^$]+)\$\$/g, (_m, inner) => {
    const idx = tokens.length;
    tokens.push(`$ ${latexMathToTypstMath(inner)} $`);
    return `@@TYPSTTOK${idx}@@`;
  }).replace(/\$([^$\n]+)\$/g, (full, inner) => {
    if (!isLikelyInlineMath(inner)) return full;
    const idx = tokens.length;
    tokens.push(`$${latexMathToTypstMath(inner)}$`);
    return `@@TYPSTTOK${idx}@@`;
  }).replace(/\*\*([^*]+)\*\*/g, (_m, inner) => {
    const idx = tokens.length;
    tokens.push(`#strong[${escapeTypst(inner)}]`);
    return `@@TYPSTTOK${idx}@@`;
  }).replace(/\*([^*]+)\*/g, (_m, inner) => {
    const idx = tokens.length;
    tokens.push(`#emph[${escapeTypst(inner)}]`);
    return `@@TYPSTTOK${idx}@@`;
  });
  let converted = escapeTypst(tokenized);
  converted = converted.replace(
    /\\@\\@TYPSTTOK(\d+)\\@\\@/g,
    (_m, i) => tokens[Number(i)] ?? ""
  );
  return converted;
}
function markdownToTypstBody(raw, style, nativeRefKeys) {
  const rawLines = raw.replace(/\r\n/g, "\n").replace(/\s*---pagebreak---\s*/gi, "\n\n#pagebreak()\n\n").split("\n");
  const footnotes = /* @__PURE__ */ new Map();
  const lines = [];
  for (const line of rawLines) {
    const fnMatch = /^\[\^([a-zA-Z0-9_-]+)\]:\s*(.+)$/.exec(line.trim());
    if (fnMatch) {
      footnotes.set(fnMatch[1], fnMatch[2].trim());
    } else {
      lines.push(line);
    }
  }
  const out = [];
  let pendingTableCaption = null;
  let pendingTableNote = null;
  for (let idx = 0; idx < lines.length; idx += 1) {
    let trimmed = (lines[idx] ?? "").trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    if (trimmed === "#pagebreak()") {
      out.push("#pagebreak()");
      continue;
    }
    if (trimmed.startsWith("```")) {
      const codeLines = [trimmed];
      idx += 1;
      while (idx < lines.length && !(lines[idx] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[idx] ?? "");
        idx += 1;
      }
      if (idx < lines.length) codeLines.push((lines[idx] ?? "").trim());
      out.push(codeLines.join("\n"));
      continue;
    }
    if (trimmed.startsWith("$$")) {
      if (trimmed.endsWith("$$") && trimmed.length > 4) {
        out.push(`$ ${latexMathToTypstMath(trimmed.slice(2, -2))} $`);
        continue;
      }
      const mathLines = [trimmed.slice(2)];
      idx += 1;
      while (idx < lines.length) {
        const cur = (lines[idx] ?? "").trim();
        if (cur.endsWith("$$")) {
          mathLines.push(cur.slice(0, -2));
          break;
        }
        mathLines.push(lines[idx] ?? "");
        idx += 1;
      }
      out.push(`$ ${latexMathToTypstMath(mathLines.join("\n"))} $`);
      continue;
    }
    const tblMetaMatch = /^(?:Table|Tabela):\s*(.+)$/i.exec(trimmed);
    if (tblMetaMatch) {
      const parts = tblMetaMatch[1].split(/\s*\|\s*(?:Note|Fonte|Source)\s*:\s*/i);
      pendingTableCaption = parts[0]?.trim() || null;
      pendingTableNote = parts[1]?.trim() || null;
      continue;
    }
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const rows = [];
      while (idx < lines.length) {
        const rowTrim = (lines[idx] ?? "").trim();
        if (!rowTrim.startsWith("|")) {
          idx -= 1;
          break;
        }
        const cells = rowTrim.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
        const isSeparator = cells.every((c) => /^:?-{2,}:?$/.test(c));
        if (!isSeparator) rows.push(cells);
        idx += 1;
      }
      if (rows.length > 0) {
        const colCount = Math.max(1, rows[0].length);
        const cellCode = rows.flatMap(
          (r, rIdx) => r.map(
            (c) => rIdx === 0 ? `[#strong[${formatTypstInline(c, footnotes, nativeRefKeys)}]]` : `[${formatTypstInline(c, footnotes, nativeRefKeys)}]`
          )
        ).join(", ");
        const strokeArg = style === "apa" ? `, stroke: (_, y) => (top: if y == 0 { 0.8pt } else if y == 1 { 0.5pt } else { 0pt }, bottom: if y == ${rows.length - 1} { 0.8pt } else { 0pt })` : "";
        const tblExpr = `table(columns: ${colCount}${strokeArg}, ${cellCode})`;
        if (pendingTableCaption) {
          const cap = escapeTypst(
            pendingTableNote ? `${pendingTableCaption} (${pendingTableNote})` : pendingTableCaption
          );
          out.push(`#figure(${tblExpr}, caption: [${cap}])`);
        } else {
          out.push(`#${tblExpr}`);
        }
        pendingTableCaption = null;
        pendingTableNote = null;
      }
      continue;
    }
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)(?:\{#([a-zA-Z0-9_:-]+)\})?$/.exec(trimmed);
    if (imgMatch) {
      const rawAlt = imgMatch[1]?.trim() || "Figure";
      const noteSplit = rawAlt.split(/\s*\|\s*(?:Note|Fonte|Source)\s*:\s*/i);
      const capText = noteSplit[0]?.trim() || rawAlt;
      const noteText = noteSplit[1]?.trim() || "";
      const fullCap = noteText ? `${capText} (${noteText})` : capText;
      const labelSuffix = imgMatch[3] ? ` <${imgMatch[3]}>` : "";
      const src = imgMatch[2].trim().replace(/^trama-asset:\/\//, "assets/");
      if (src.startsWith("assets/") && !src.includes("..")) {
        const escapedSrc = src.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        out.push(
          `#figure(image("${escapedSrc}", width: 80%), caption: [${escapeTypst(fullCap)}])${labelSuffix}`
        );
      } else {
        out.push(`#align(center)[#emph[Figure: ${escapeTypst(fullCap)}]]`);
      }
      continue;
    }
    if (trimmed.startsWith("##### ") || trimmed.startsWith("#### ") || trimmed.startsWith("===== ") || trimmed.startsWith("==== ")) {
      const isLevel5 = trimmed.startsWith("##### ") || trimmed.startsWith("===== ");
      const titleRaw = trimmed.replace(/^(?:#{4,5}|={4,5})\s+/, "").trim().replace(/\.$/, "");
      if (style === "apa") {
        const label = isLevel5 ? `#strong[#emph[${escapeTypst(titleRaw)}.]]` : `#strong[${escapeTypst(titleRaw)}.]`;
        let nextIdx = idx + 1;
        while (nextIdx < lines.length && !(lines[nextIdx] ?? "").trim()) {
          nextIdx += 1;
        }
        const nextLine = (lines[nextIdx] ?? "").trim();
        if (nextLine && !nextLine.startsWith("#") && !nextLine.startsWith("=") && !nextLine.startsWith(">")) {
          idx = nextIdx;
          out.push(`${label} ${formatTypstInline(nextLine, footnotes, nativeRefKeys)}`);
        } else {
          out.push(label);
        }
      } else {
        out.push(`${isLevel5 ? "=====" : "===="} ${escapeTypst(titleRaw)}`);
      }
      continue;
    }
    if (trimmed.startsWith("### ") || trimmed.startsWith("=== ")) {
      out.push(`=== ${escapeTypst(trimmed.replace(/^(?:###|===)\s+/, ""))}`);
      continue;
    }
    if (trimmed.startsWith("## ") || trimmed.startsWith("== ")) {
      out.push(`== ${escapeTypst(trimmed.replace(/^(?:##|==)\s+/, ""))}`);
      continue;
    }
    if (trimmed.startsWith("# ") || trimmed.startsWith("= ")) {
      out.push(`== ${escapeTypst(trimmed.replace(/^(?:#|=)\s+/, ""))}`);
      continue;
    }
    if (trimmed.startsWith("> ")) {
      const rawQuote = style === "apa" ? trimmed.slice(2).trim().replace(/^[“"]|[”"]$/g, "") : trimmed.slice(2);
      const qBody = formatTypstInline(rawQuote, footnotes, nativeRefKeys);
      out.push(
        style === "apa" ? `#pad(left: 0.5in)[#par(first-line-indent: 0pt)[${qBody}]]` : `#quote(block: true)[${qBody}]`
      );
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      out.push(`- ${formatTypstInline(trimmed.replace(/^[-*]\s+/, ""), footnotes, nativeRefKeys)}`);
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      out.push(`+ ${formatTypstInline(trimmed.replace(/^\d+\.\s+/, ""), footnotes, nativeRefKeys)}`);
      continue;
    }
    if (style === "apa") {
      trimmed = trimmed.replace(
        /[“"]([^”"]{80,})[”"]\s*(\([^)]+\))\./g,
        (full, quoteBody, cite) => {
          const words = quoteBody.trim().split(/\s+/).filter(Boolean).length;
          if (words < 40) return full;
          const cleanBody = quoteBody.trim().replace(/\.$/, "");
          return `
#pad(left: 0.5in)[#par(first-line-indent: 0pt)[${escapeTypst(cleanBody)}. ${escapeTypst(cite)}]]
`;
        }
      );
      if (trimmed.startsWith("\n#pad(left: 0.5in)")) {
        out.push(trimmed.trim());
        continue;
      }
    }
    out.push(formatTypstInline(trimmed, footnotes, nativeRefKeys));
  }
  return out.join("\n");
}
function exportProjectToTypst(project, style = "abnt") {
  const cfg = project.documentConfig;
  const styleMeta = getCslStyleMeta(style);
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const allTexts = orderedSections.map((s) => s.content);
  const allLinkedIds = orderedSections.flatMap((s) => s.links.map((l) => l.referenceId));
  const numericOrder = buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);
  const paper = cfg?.pageSize === "letter" ? "us-letter" : cfg?.pageSize === "legal" ? "us-legal" : cfg?.pageSize === "executive" ? "us-executive" : cfg?.pageSize ?? "a4";
  const marginBlock = cfg?.margins === "abnt" ? "(top: 3cm, left: 3cm, bottom: 2cm, right: 2cm)" : cfg?.margins === "apa" ? "(x: 1in, y: 1in)" : cfg?.margins === "ieee" ? "(top: 0.75in, bottom: 0.75in, x: 0.625in)" : cfg?.margins === "compact" ? "(x: 1.5cm, y: 1.5cm)" : cfg?.margins === "wide" ? "(x: 3.5cm, y: 3.5cm)" : "(x: 2.5cm, y: 2.5cm)";
  const font = cfg?.fontFamily === "sans" ? '("Helvetica Neue", "Arial", "Liberation Sans")' : cfg?.fontFamily === "palatino" ? '("Palatino", "Georgia", "Liberation Serif")' : cfg?.fontFamily === "garamond" ? '("EB Garamond", "Georgia", "Liberation Serif")' : cfg?.fontFamily === "serif" ? '("New Computer Modern", "Georgia", "Liberation Serif")' : '("Times New Roman", "Georgia", "Liberation Serif")';
  const langCode = cfg?.language === "portuguese" ? "pt" : cfg?.language === "spanish" ? "es" : "en";
  const nativeBibStyle = cfg?.typstBibStyle?.trim() ? cfg.typstBibStyle.trim() : null;
  const nativeRefKeys = nativeBibStyle ? new Set(project.references.map((r) => r.citeKey).filter(Boolean)) : void 0;
  const effectiveStyle = nativeBibStyle === "apa" ? "apa" : nativeBibStyle === "abnt.csl" ? "abnt" : style;
  const isApa = effectiveStyle === "apa";
  const mediaLists = extractMediaListsFromSections(orderedSections);
  const body = orderedSections.map((sec) => {
    const withCrossRefs = resolveMediaCrossReferences(sec.content, mediaLists, effectiveStyle);
    const rendered = nativeBibStyle ? withCrossRefs : renderTextWithCitationStyle(
      withCrossRefs,
      project.references,
      style,
      new Map(numericOrder)
    );
    const heading = formatSectionHeading(sec.title, sec.order, effectiveStyle);
    return `= ${escapeTypst(heading)}

${markdownToTypstBody(rendered, effectiveStyle, nativeRefKeys) || "// Section in progress"}`;
  }).join("\n\n");
  const citedRefs = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
  const refsForBib = citedRefs.length > 0 ? citedRefs : project.references;
  const formattedRefs = formatBibliographyList(refsForBib, style, numericOrder);
  const pageHeader = isApa ? "header: align(right)[#context counter(page).display()], numbering: none" : 'numbering: "1"';
  const leadingValue = cfg?.lineSpacing === 2 ? "1.5em" : cfg?.lineSpacing === 1.5 ? "0.95em" : cfg?.lineSpacing === 1 ? "0.65em" : isApa ? "1.5em" : "0.95em";
  const parRule = isApa ? `leading: ${leadingValue}, spacing: ${leadingValue}, justify: false, first-line-indent: (amount: 0.5in, all: true)` : `leading: ${leadingValue}, justify: true`;
  const fontSizePt = cfg?.fontSizePt ?? 12;
  const headingRules = isApa ? [
    `#show heading.where(level: 1): it => { set align(center); set text(weight: "bold", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
    `#show heading.where(level: 2): it => { set align(left); set text(weight: "bold", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
    `#show heading.where(level: 3): it => { set align(left); set text(weight: "bold", style: "italic", size: ${fontSizePt}pt); block(above: 1.5em, below: 1em)[#it.body] }`,
    `#show figure: set figure.caption(position: top)`,
    `#show figure.caption: it => align(left)[#strong[#it.supplement #context it.counter.display(it.numbering)] \\ #emph[#it.body]]`
  ] : styleMeta.centeredLevel1 ? ["#show heading.where(level: 1): set align(center)"] : [];
  const titleText = isApa && cfg?.subtitle?.trim() ? `${project.title}: ${cfg.subtitle.trim()}` : project.title;
  const validAuthors = (cfg?.authors ?? []).filter((a) => a.name.trim().length > 0);
  const abstractLabel = langCode === "pt" ? "Resumo" : langCode === "es" ? "Resumen" : "Abstract";
  const keywordsLabel = langCode === "pt" ? "Palavras-chave" : langCode === "es" ? "Palabras clave" : "Keywords";
  const hasAbstract = Boolean(cfg?.abstractText?.trim());
  const hasKeywords = Boolean(cfg?.keywords?.trim());
  return [
    `#set page(paper: "${paper}", flipped: ${cfg?.orientation === "landscape"}, margin: ${marginBlock}, columns: ${cfg?.columns ?? 1}, ${pageHeader})`,
    `#set text(font: ${font}, size: ${fontSizePt}pt, lang: "${langCode}")`,
    ...headingRules,
    `#set par(${parRule})`,
    "",
    `#align(center)[`,
    `  #text(size: ${isApa ? `${fontSizePt}pt` : "1.45em"}, weight: "bold")[${escapeTypst(titleText)}]`,
    ...!isApa && cfg?.subtitle?.trim() ? [`  \\ #text(size: 1.08em, style: "italic")[${escapeTypst(cfg.subtitle.trim())}]`] : [],
    ...validAuthors.length > 0 ? [
      `  \\ #text(size: ${isApa ? `${fontSizePt}pt` : "0.95em"})[${escapeTypst(
        validAuthors.map(
          (a) => `${a.name.trim()}${!isApa && a.corresponding ? "*" : ""}${a.affiliation?.trim() ? ` (${a.affiliation.trim()})` : ""}${a.email?.trim() ? ` \u2014 ${a.email.trim()}` : ""}`
        ).join(" \u2022 ")
      )}]`
    ] : [],
    ...cfg?.dateText?.trim() ? [`  \\ #text(size: ${isApa ? `${fontSizePt}pt` : "0.9em"})[${escapeTypst(cfg.dateText.trim())}]`] : [],
    `]`,
    "",
    ...hasAbstract || hasKeywords ? [
      `#block(inset: 10pt, stroke: (left: 2pt + luma(160)))[`,
      ...hasAbstract ? [`  *${abstractLabel}:* ${escapeTypst(cfg.abstractText.trim())}`] : [],
      ...hasKeywords ? [
        `  ${hasAbstract ? "\\ " : ""}*${keywordsLabel}:* ${escapeTypst(cfg.keywords.trim())}`
      ] : [],
      `]`,
      ""
    ] : [],
    ...cfg?.includeToc ? ["#outline()", ""] : [],
    body,
    ...nativeBibStyle ? [
      "",
      ...effectiveStyle === "apa" || effectiveStyle === "abnt" ? ["#pagebreak()", ""] : [],
      `#bibliography("trama-references.bib", style: "${nativeBibStyle}")`
    ] : formattedRefs.length > 0 ? [
      "",
      ...effectiveStyle === "apa" || style === "abnt" ? ["#pagebreak()", ""] : [],
      `= ${escapeTypst(styleMeta.bibliographyHeading)}`,
      "",
      ...formattedRefs.map(
        (entry) => isApa ? `#block(inset: (left: 0.5in), outset: (left: 0pt), below: 1em)[#set par(first-line-indent: -0.5in, leading: ${leadingValue}, spacing: ${leadingValue})
${escapeTypst(entry)}]` : `#block(below: 8pt)[${escapeTypst(entry)}]`
      )
    ] : [],
    ""
  ].join("\n");
}

// src/domain/graph/graph.ts
function conceptNodeId(concept) {
  return `concept:${concept}`;
}
function buildKnowledgeGraph(project, options = {}) {
  const nodesMap = /* @__PURE__ */ new Map();
  const edges = [];
  const edgeKeys = /* @__PURE__ */ new Set();
  const addNode = (node) => {
    if (!nodesMap.has(node.id)) {
      nodesMap.set(node.id, { ...node, degree: 0 });
    }
  };
  const addEdge = (source, target, kind) => {
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: `edge_${edges.length + 1}`, source, target, kind });
  };
  const targetSection = options.sectionId ? project.sections.find((s) => s.id === options.sectionId) : void 0;
  const allowedRefIds = /* @__PURE__ */ new Set();
  const allowedCardIds = /* @__PURE__ */ new Set();
  const targetConcept = options.concept?.trim().toLowerCase() || null;
  if (targetSection) {
    for (const link of targetSection.links) {
      allowedRefIds.add(link.referenceId);
      if (link.noteCardId) allowedCardIds.add(link.noteCardId);
    }
    if (targetConcept) {
      const refMatchesConcept = new Set(
        project.references.filter((r) => r.tags.some((t) => t.toLowerCase() === targetConcept)).map((r) => r.id)
      );
      const cardMatchesConcept = new Set(
        project.noteCards.filter((c) => c.concepts.some((x) => x.toLowerCase() === targetConcept)).map((c) => c.id)
      );
      for (const cardId of Array.from(allowedCardIds)) {
        const card = project.noteCards.find((c) => c.id === cardId);
        if (!cardMatchesConcept.has(cardId) && !(card && refMatchesConcept.has(card.referenceId))) {
          allowedCardIds.delete(cardId);
        }
      }
      for (const refId of Array.from(allowedRefIds)) {
        const hasMatchedCard = Array.from(allowedCardIds).some((cid) => {
          const c = project.noteCards.find((nc) => nc.id === cid);
          return c?.referenceId === refId;
        });
        if (!refMatchesConcept.has(refId) && !hasMatchedCard) {
          allowedRefIds.delete(refId);
        }
      }
    }
  } else if (targetConcept) {
    for (const ref of project.references) {
      if (ref.tags.some((t) => t.toLowerCase() === targetConcept)) allowedRefIds.add(ref.id);
    }
    for (const card of project.noteCards) {
      if (card.concepts.some((c) => c.toLowerCase() === targetConcept)) {
        allowedCardIds.add(card.id);
        if (card.referenceId) allowedRefIds.add(card.referenceId);
      }
    }
  } else {
    for (const ref of project.references) allowedRefIds.add(ref.id);
    for (const card of project.noteCards) allowedCardIds.add(card.id);
  }
  for (const ref of project.references) {
    if (!allowedRefIds.has(ref.id)) continue;
    addNode({
      id: ref.id,
      kind: "reference",
      label: ref.citeKey,
      subtitle: `${ref.title} (${ref.year})`,
      entityId: ref.id
    });
    for (const tag of ref.tags) {
      if (targetConcept && tag.toLowerCase() !== targetConcept) continue;
      const cId = conceptNodeId(tag);
      addNode({ id: cId, kind: "concept", label: tag, entityId: tag });
      addEdge(ref.id, cId, "has_concept");
    }
  }
  for (const card of project.noteCards) {
    if (!allowedCardIds.has(card.id)) continue;
    const shortPreview = card.content.length > 48 ? `${card.content.slice(0, 48).trim()}\u2026` : card.content;
    addNode({
      id: card.id,
      kind: "note_card",
      label: shortPreview,
      subtitle: card.location ? `${NOTE_CARD_TYPE_LABELS[card.type]} \u2022 ${card.location}` : NOTE_CARD_TYPE_LABELS[card.type],
      entityId: card.id
    });
    if (nodesMap.has(card.referenceId)) {
      addEdge(card.referenceId, card.id, "authored_note");
    }
    for (const concept of card.concepts) {
      if (targetConcept && concept.toLowerCase() !== targetConcept) continue;
      const cId = conceptNodeId(concept);
      addNode({ id: cId, kind: "concept", label: concept, entityId: concept });
      addEdge(card.id, cId, "has_concept");
    }
  }
  if (options.includeSections) {
    const sections = targetSection ? [targetSection] : project.sections;
    for (const sec of sections) {
      const hasVisibleLink = sec.links.some(
        (link) => link.noteCardId && nodesMap.has(link.noteCardId) || nodesMap.has(link.referenceId)
      );
      if (targetConcept && !hasVisibleLink) continue;
      addNode({
        id: sec.id,
        kind: "section",
        label: sec.title,
        subtitle: `${sec.links.length} link(s)`,
        entityId: sec.id
      });
      for (const link of sec.links) {
        if (link.noteCardId && nodesMap.has(link.noteCardId)) {
          addEdge(link.noteCardId, sec.id, "cited_in");
        } else if (nodesMap.has(link.referenceId)) {
          addEdge(link.referenceId, sec.id, "cited_in");
        }
      }
    }
  }
  for (const rel of project.noteRelations ?? []) {
    if (nodesMap.has(rel.sourceCardId) && nodesMap.has(rel.targetCardId)) {
      addEdge(rel.sourceCardId, rel.targetCardId, rel.kind);
    }
  }
  for (const edge of edges) {
    const src = nodesMap.get(edge.source);
    const tgt = nodesMap.get(edge.target);
    if (src) src.degree += 1;
    if (tgt) tgt.degree += 1;
  }
  return {
    nodes: Array.from(nodesMap.values()),
    edges
  };
}

// src/cli/guardrails.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
var CliError = class extends Error {
  code;
  file;
  field;
  line;
  constructor(code, message, details) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.file = details?.file;
    this.field = details?.field;
    this.line = details?.line;
  }
  toJSON() {
    return {
      ok: false,
      error: {
        code: this.code,
        message: this.message,
        ...this.file ? { file: this.file } : {},
        ...this.field ? { field: this.field } : {},
        ...typeof this.line === "number" ? { line: this.line } : {}
      }
    };
  }
};
function formatCliError(err) {
  if (err instanceof CliError) return err.toJSON();
  const message = err instanceof Error ? err.message : String(err);
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message
    }
  };
}
function sanitizeFileName(fileName) {
  if (!fileName || fileName.trim().length === 0 || fileName.includes("/") || fileName.includes("\\") || fileName.includes("..")) {
    throw new CliError("INVALID_FILE_NAME", `Invalid file name: ${fileName}`, {
      field: "fileName"
    });
  }
  return fileName;
}
function validateWorkspacePath(workspacePath) {
  if (!workspacePath || workspacePath.trim().length === 0) {
    throw new CliError("MISSING_WORKSPACE_PATH", "Explicit workspace_path is required.", {
      field: "workspace_path"
    });
  }
  const segments = workspacePath.split(/[\\/]+/);
  if (segments.includes("..")) {
    throw new CliError(
      "PATH_TRAVERSAL_BLOCKED",
      `Path traversal is not allowed in workspace_path: ${workspacePath}`,
      { field: "workspace_path", file: workspacePath }
    );
  }
  return path.resolve(workspacePath);
}
function appendAudit(workspaceRoot, event, detail) {
  try {
    const auditFile = path.join(path.resolve(workspaceRoot), ".trama", "mcp-audit.jsonl");
    fs.mkdirSync(path.dirname(auditFile), { recursive: true });
    fs.appendFileSync(
      auditFile,
      JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), event, ...detail }) + "\n",
      "utf8"
    );
  } catch {
  }
}
function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code !== "ESRCH";
  }
}
function acquireWorkspaceLock(workspaceRoot, options) {
  const root = path.resolve(workspaceRoot);
  const lockFile = path.join(root, ".trama", "cli.lock");
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const payload = {
    pid: process.pid,
    host: os.hostname(),
    startedAt: now,
    lastHeartbeatAt: now,
    tool: options.tool,
    mode: options.mode
  };
  const ttlMs = options.staleTtlMs ?? 3 * 60 * 1e3;
  const tryCreate = () => {
    try {
      const fd = fs.openSync(lockFile, "wx");
      fs.writeSync(fd, JSON.stringify(payload, null, 2));
      fs.closeSync(fd);
      appendAudit(root, "lock_acquired", { pid: payload.pid, tool: payload.tool, mode: payload.mode });
      return true;
    } catch (err) {
      if (err.code === "EEXIST") return false;
      throw err;
    }
  };
  if (!tryCreate()) {
    let existing = {};
    try {
      existing = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    } catch {
      existing = {};
    }
    const deadSameHost = existing.host === os.hostname() && typeof existing.pid === "number" && !isPidAlive(existing.pid);
    const expired = typeof existing.lastHeartbeatAt === "string" && Date.now() - Date.parse(existing.lastHeartbeatAt) > ttlMs;
    if (deadSameHost || expired && options.forceUnlock) {
      fs.rmSync(lockFile, { force: true });
      appendAudit(root, "lock_stale_recovered", {
        previousPid: existing.pid,
        deadSameHost,
        expired
      });
      if (!tryCreate()) {
        appendAudit(root, "lock_denied", { tool: options.tool, reason: "contention" });
        throw new CliError("WORKSPACE_LOCKED", `Workspace lock contention at ${lockFile}`, {
          file: lockFile
        });
      }
    } else {
      appendAudit(root, "lock_denied", { tool: options.tool, existingPid: existing.pid });
      throw new CliError(
        "WORKSPACE_LOCKED",
        `Workspace is locked by pid ${existing.pid ?? "unknown"} (${lockFile}).`,
        { file: lockFile }
      );
    }
  }
  let heartbeat;
  if (options.heartbeatIntervalMs && options.heartbeatIntervalMs > 0) {
    heartbeat = setInterval(() => {
      try {
        payload.lastHeartbeatAt = (/* @__PURE__ */ new Date()).toISOString();
        fs.writeFileSync(lockFile, JSON.stringify(payload, null, 2), "utf8");
      } catch {
      }
    }, options.heartbeatIntervalMs);
    if (typeof heartbeat.unref === "function") heartbeat.unref();
  }
  return {
    lockFile,
    payload,
    release: () => {
      if (heartbeat) clearInterval(heartbeat);
      try {
        fs.rmSync(lockFile, { force: true });
        appendAudit(root, "lock_released", { pid: payload.pid, tool: payload.tool });
      } catch {
      }
    }
  };
}
function checkWorkspaceLock(workspaceRoot) {
  const lockFile = path.join(path.resolve(workspaceRoot), ".trama", "cli.lock");
  if (!fs.existsSync(lockFile)) {
    return { locked: false, lockFile };
  }
  const holder = fs.readFileSync(lockFile, "utf8").trim();
  return { locked: true, lockFile, holder };
}

// src/cli/tramaCli.ts
var MCP_TOOLS = [
  "trama_workspace_status",
  "trama_library_query",
  "trama_notes_search",
  "trama_notes_matrix",
  "trama_gaps_list",
  "trama_outline_from_gaps",
  "trama_export_validate",
  "trama_export_typst",
  "trama_note_upsert",
  "trama_reference_import_preview",
  "trama_reference_import_apply",
  "trama_manuscript_section_inspect",
  "trama_manuscript_section_update",
  "trama_manuscript_lint",
  "trama_snapshot_list",
  "trama_snapshot_restore",
  "trama_parity_check",
  "trama_library_merge",
  "trama_reviewer_critique"
];
function loadProjectFromWorkspace(workspacePath) {
  const root = validateWorkspacePath(workspacePath);
  const candidates = [
    path2.join(root, "trama-project.json"),
    path2.join(root, "project.json")
  ];
  const found = candidates.find((p) => fs2.existsSync(p));
  if (!found) {
    throw new CliError(
      "PROJECT_NOT_FOUND",
      "No trama-project.json or project.json found in workspace.",
      { file: root }
    );
  }
  const raw = fs2.readFileSync(found, "utf8");
  let project;
  try {
    project = JSON.parse(raw);
  } catch (err) {
    throw new CliError(
      "INVALID_PROJECT_JSON",
      `Failed to parse project JSON: ${err instanceof Error ? err.message : String(err)}`,
      { file: found }
    );
  }
  project.references = (project.references ?? []).map((r) => ({
    ...r,
    authors: r.authors ?? [],
    tags: r.tags ?? []
  }));
  project.noteCards = (project.noteCards ?? []).map((n) => ({
    ...n,
    concepts: n.concepts ?? []
  }));
  project.sections = (project.sections ?? []).map((s) => ({
    ...s,
    links: s.links ?? []
  }));
  return { root, projectFile: found, project };
}
function withLockedProjectMutation(workspacePath, tool, forceUnlock, mutate) {
  const root = validateWorkspacePath(workspacePath);
  const lock = acquireWorkspaceLock(root, { tool, mode: "apply", forceUnlock });
  try {
    const ctx = loadProjectFromWorkspace(root);
    const snapshotPath = path2.join(root, ".trama", `snapshot-${Date.now()}.json`);
    fs2.mkdirSync(path2.dirname(snapshotPath), { recursive: true });
    fs2.writeFileSync(snapshotPath, JSON.stringify(ctx.project, null, 2), "utf8");
    const result = mutate(ctx);
    const tmpPath = `${ctx.projectFile}.tmp-${process.pid}`;
    fs2.writeFileSync(tmpPath, JSON.stringify(ctx.project, null, 2), "utf8");
    fs2.renameSync(tmpPath, ctx.projectFile);
    return { snapshotPath, result };
  } finally {
    lock.release();
  }
}
function runMcpTool(tool, args = {}, options) {
  const dryRun = options?.dryRun ?? args.dryRun === true;
  try {
    const workspacePath = String(args.workspace_path ?? process.cwd());
    if (tool === "trama_workspace_status") {
      const root2 = validateWorkspacePath(workspacePath);
      const lock = checkWorkspaceLock(root2);
      const hasCustomTypst = fs2.existsSync(path2.join(root2, "editor", "trama-custom.typ"));
      const hasOutputPdf = fs2.existsSync(path2.join(root2, "exports", "trama-typst-output.pdf"));
      return {
        ok: true,
        tool,
        data: { root: root2, lock, hasCustomTypst, hasOutputPdf }
      };
    }
    const { root, projectFile, project } = loadProjectFromWorkspace(workspacePath);
    switch (tool) {
      case "trama_library_query": {
        const q = String(args.query ?? "").trim().toLowerCase();
        const refs = project.references.filter(
          (r) => !q || r.title.toLowerCase().includes(q) || r.citeKey.toLowerCase().includes(q) || r.authors.some((a) => a.toLowerCase().includes(q))
        );
        return {
          ok: true,
          tool,
          data: {
            total: project.references.length,
            matched: refs.length,
            duplicates: project.references.filter(
              (r, idx) => findDuplicateReference(r, project.references.slice(0, idx)) !== null
            ).length,
            references: refs.map((r) => ({
              id: r.id,
              citeKey: r.citeKey,
              title: r.title,
              year: r.year,
              venue: r.venue
            }))
          }
        };
      }
      case "trama_notes_search": {
        const q = String(args.query ?? "").trim().toLowerCase();
        const notes = project.noteCards.filter(
          (n) => !q || n.content.toLowerCase().includes(q) || (n.sourceQuote ?? "").toLowerCase().includes(q)
        );
        return {
          ok: true,
          tool,
          data: { total: project.noteCards.length, matched: notes.length, notes }
        };
      }
      case "trama_notes_matrix": {
        const rows = project.noteCards.map((n) => {
          const ref = project.references.find((r) => r.id === n.referenceId);
          const cite = ref ? `@${ref.citeKey}` : "\u2014";
          const text = n.content.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
          return `| ${cite} | ${n.type} | ${n.location || "\u2014"} | ${text} |`;
        });
        const markdown = [
          "| Reference | Type | Location | Note |",
          "| --- | --- | --- | --- |",
          ...rows
        ].join("\n");
        return {
          ok: true,
          tool,
          data: { rowCount: rows.length, markdown }
        };
      }
      case "trama_outline_from_gaps": {
        const graph = buildKnowledgeGraph(project);
        const degree = /* @__PURE__ */ new Map();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const suggestedSections = graph.nodes.filter((n) => n.kind === "concept" && (degree.get(n.id) ?? 0) <= 1).map((n) => ({ title: `Expand: ${n.label}`, conceptId: n.id }));
        return {
          ok: true,
          tool,
          data: { count: suggestedSections.length, suggestedSections }
        };
      }
      case "trama_reference_import_apply": {
        const citeKey = String(args.citeKey ?? "").trim();
        const title = String(args.title ?? "").trim();
        if (!citeKey || !title) {
          throw new CliError("INVALID_REFERENCE", "citeKey and title are required.", {
            field: !citeKey ? "citeKey" : "title"
          });
        }
        const newRef = {
          id: String(args.id ?? `ref_${Date.now()}`),
          citeKey,
          title,
          authors: Array.isArray(args.authors) ? args.authors.map(String) : [],
          year: Number(args.year ?? (/* @__PURE__ */ new Date()).getFullYear()),
          venue: String(args.venue ?? ""),
          type: "artigo",
          tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
          readingStatus: "to_read",
          createdAt: (/* @__PURE__ */ new Date()).toISOString(),
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        if (dryRun) {
          return { ok: true, tool, dryRun: true, data: { wouldImport: newRef } };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: "apply" });
        try {
          const snapshotPath = path2.join(root, ".trama", `snapshot-${Date.now()}.json`);
          fs2.mkdirSync(path2.dirname(snapshotPath), { recursive: true });
          fs2.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), "utf8");
          project.references.push(newRef);
          fs2.writeFileSync(projectFile, JSON.stringify(project, null, 2), "utf8");
          return { ok: true, tool, dryRun: false, data: { snapshotPath, reference: newRef } };
        } finally {
          lock.release();
        }
      }
      case "trama_manuscript_lint": {
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const issues = [];
        for (const sec of project.sections) {
          const text = sec.content ?? "";
          const cites = [...text.matchAll(/\[@([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
          if (text.trim().length > 0 && cites.length === 0) {
            issues.push({
              sectionId: sec.id,
              kind: "section_without_citation",
              detail: `Section "${sec.title}" has content but no citations.`
            });
          }
          for (const key of new Set(cites)) {
            if (!knownKeys.has(key)) {
              issues.push({
                sectionId: sec.id,
                kind: "orphan_cite_key",
                detail: `Citation @${key} not found in project.references.`
              });
            }
          }
        }
        return {
          ok: true,
          tool,
          data: { issueCount: issues.length, issues }
        };
      }
      case "trama_snapshot_list": {
        const tramaDir = path2.join(root, ".trama");
        if (!fs2.existsSync(tramaDir)) {
          return { ok: true, tool, data: { count: 0, snapshots: [] } };
        }
        const snapshots = fs2.readdirSync(tramaDir).filter((f) => f.startsWith("snapshot-") && f.endsWith(".json")).sort().reverse().map((name) => {
          const st = fs2.statSync(path2.join(tramaDir, name));
          return { name, sizeBytes: st.size, mtime: st.mtime.toISOString() };
        });
        return { ok: true, tool, data: { count: snapshots.length, snapshots } };
      }
      case "trama_snapshot_restore": {
        const name = sanitizeFileName(String(args.snapshotName ?? ""));
        if (!name.startsWith("snapshot-") || !name.endsWith(".json")) {
          throw new CliError("INVALID_SNAPSHOT", `Invalid snapshot name: ${name}`, {
            field: "snapshotName"
          });
        }
        const snapshotPath = path2.join(root, ".trama", name);
        if (!fs2.existsSync(snapshotPath)) {
          throw new CliError("SNAPSHOT_NOT_FOUND", `Snapshot not found: ${name}`, {
            file: snapshotPath
          });
        }
        const restoredRaw = fs2.readFileSync(snapshotPath, "utf8");
        JSON.parse(restoredRaw);
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { wouldRestore: name, target: projectFile }
          };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: "apply" });
        try {
          const safetyBackup = path2.join(root, ".trama", `snapshot-pre-restore-${Date.now()}.json`);
          fs2.writeFileSync(safetyBackup, fs2.readFileSync(projectFile, "utf8"), "utf8");
          fs2.writeFileSync(projectFile, restoredRaw, "utf8");
          return { ok: true, tool, dryRun: false, data: { restored: name, safetyBackup } };
        } finally {
          lock.release();
        }
      }
      case "trama_parity_check": {
        const moduleDir = path2.dirname(fileURLToPath(import.meta.url));
        const parityPath = [process.cwd(), path2.resolve(moduleDir, "..")].map((r) => path2.join(r, "docs", "cli-parity.md")).find((p) => fs2.existsSync(p));
        if (!parityPath) {
          throw new CliError("PARITY_DOC_MISSING", "docs/cli-parity.md not found.");
        }
        const parityDoc = fs2.readFileSync(parityPath, "utf8");
        const missingTools = MCP_TOOLS.filter((t) => !parityDoc.includes(t));
        return {
          ok: missingTools.length === 0,
          tool,
          data: {
            totalTools: MCP_TOOLS.length,
            missingTools,
            parityDoc: "docs/cli-parity.md"
          }
        };
      }
      case "trama_reviewer_critique": {
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const findings = [];
        for (const sec of project.sections) {
          const text = sec.content ?? "";
          const cites = [...text.matchAll(/\[@([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
          if (text.trim().length > 0 && cites.length === 0) {
            findings.push({
              severity: "major",
              area: sec.title,
              message: `Section "${sec.title}" has prose without any citation.`
            });
          }
          for (const key of new Set(cites)) {
            if (!knownKeys.has(key)) {
              findings.push({
                severity: "major",
                area: sec.title,
                message: `Orphan citation @${key} is missing from the library.`
              });
            }
          }
        }
        for (const note of project.noteCards) {
          if (note.type === "citacao_direta" && !note.location?.trim()) {
            findings.push({
              severity: "minor",
              area: "Notes",
              message: `Direct quote note "${note.id}" is missing page/location.`
            });
          }
        }
        const graph = buildKnowledgeGraph(project);
        const degree = /* @__PURE__ */ new Map();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const weakConcepts = graph.nodes.filter((n) => n.kind === "concept" && (degree.get(n.id) ?? 0) <= 1).map((n) => n.label);
        if (weakConcepts.length > 0) {
          findings.push({
            severity: "minor",
            area: "Knowledge Graph",
            message: `Under-connected concepts (${weakConcepts.length}): ${weakConcepts.slice(0, 5).join(", ")}.`
          });
        }
        const majorCount = findings.filter((f) => f.severity === "major").length;
        return {
          ok: true,
          tool,
          data: {
            readOnly: true,
            verdict: majorCount > 0 ? "revise" : "ready_for_advisor",
            majorCount,
            minorCount: findings.length - majorCount,
            findings
          }
        };
      }
      case "trama_library_merge": {
        const keepId = String(args.keepId ?? "").trim();
        const dropId = String(args.dropId ?? "").trim();
        if (!keepId || !dropId || keepId === dropId) {
          throw new CliError("INVALID_MERGE_IDS", "Distinct keepId and dropId are required.", {
            field: "keepId"
          });
        }
        const keepRef = project.references.find((r) => r.id === keepId);
        const dropRef = project.references.find((r) => r.id === dropId);
        if (!keepRef || !dropRef) {
          throw new CliError("REFERENCE_NOT_FOUND", "One or both reference IDs not found.");
        }
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { wouldKeep: keepRef.citeKey, wouldDrop: dropRef.citeKey }
          };
        }
        const { snapshotPath, result } = withLockedProjectMutation(
          workspacePath,
          tool,
          args.forceUnlock === true,
          ({ project: freshProject }) => {
            const freshKeep = freshProject.references.find((r) => r.id === keepId);
            const freshDrop = freshProject.references.find((r) => r.id === dropId);
            if (!freshKeep || !freshDrop) {
              throw new CliError("REFERENCE_NOT_FOUND", "One or both reference IDs not found.");
            }
            freshKeep.tags = [.../* @__PURE__ */ new Set([...freshKeep.tags ?? [], ...freshDrop.tags ?? []])];
            for (const note of freshProject.noteCards) {
              if (note.referenceId === dropId) note.referenceId = keepId;
            }
            freshProject.references = freshProject.references.filter((r) => r.id !== dropId);
            return { kept: freshKeep.id, dropped: dropId };
          }
        );
        return { ok: true, tool, dryRun: false, data: { ...result, snapshotPath } };
      }
      case "trama_manuscript_section_update": {
        const sectionId = String(args.sectionId ?? "").trim();
        const content = String(args.content ?? "");
        if (!sectionId) {
          throw new CliError("MISSING_SECTION_ID", "sectionId is required.", { field: "sectionId" });
        }
        const sec = project.sections.find((s) => s.id === sectionId);
        if (!sec) {
          throw new CliError("SECTION_NOT_FOUND", `Section not found: ${sectionId}`, {
            field: "sectionId"
          });
        }
        if (dryRun) {
          return { ok: true, tool, dryRun: true, data: { sectionId, nextLength: content.length } };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: "apply" });
        try {
          const snapshotPath = path2.join(root, ".trama", `snapshot-${Date.now()}.json`);
          fs2.mkdirSync(path2.dirname(snapshotPath), { recursive: true });
          fs2.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), "utf8");
          sec.content = content;
          if (typeof args.title === "string" && args.title.trim()) sec.title = args.title.trim();
          fs2.writeFileSync(projectFile, JSON.stringify(project, null, 2), "utf8");
          return { ok: true, tool, dryRun: false, data: { snapshotPath, sectionId } };
        } finally {
          lock.release();
        }
      }
      case "trama_export_typst": {
        const editorDir = path2.join(root, "editor");
        const exportsDir = path2.join(root, "exports");
        const pdfPath = path2.join(exportsDir, "trama-typst-output.pdf");
        const customTypPath = path2.join(editorDir, "trama-custom.typ");
        const managedTypPath = path2.join(editorDir, "trama-manuscript.typ");
        const bibPath = path2.join(editorDir, "trama-references.bib");
        const useCustom = args.useCustomTypst === true && fs2.existsSync(customTypPath);
        const entryFile = useCustom ? "trama-custom.typ" : "trama-manuscript.typ";
        const typContent = exportProjectToTypst(project, "abnt");
        const bibContent = exportReferencesToBibTeX(project.references);
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { entryFile, pdfPath, typLength: typContent.length, bibLength: bibContent.length }
          };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: "apply" });
        try {
          fs2.mkdirSync(editorDir, { recursive: true });
          fs2.mkdirSync(exportsDir, { recursive: true });
          fs2.writeFileSync(bibPath, bibContent, "utf8");
          const moduleDir = path2.dirname(fileURLToPath(import.meta.url));
          const repoRootCandidates = [process.cwd(), path2.resolve(moduleDir, "..")];
          const abntSrc = repoRootCandidates.map((r) => path2.join(r, "src-tauri", "resources", "abnt.csl")).find((p) => fs2.existsSync(p));
          const abntDst = path2.join(editorDir, "abnt.csl");
          if (abntSrc && !fs2.existsSync(abntDst)) {
            fs2.copyFileSync(abntSrc, abntDst);
          }
          if (!useCustom) fs2.writeFileSync(managedTypPath, typContent, "utf8");
          const bundled = repoRootCandidates.map((r) => path2.join(r, "src-tauri", "binaries", "typst-aarch64-apple-darwin")).find((p) => fs2.existsSync(p));
          const typstBin = bundled ?? "typst";
          execFileSync(typstBin, ["compile", entryFile, pdfPath], { cwd: editorDir, stdio: "pipe" });
          return { ok: true, tool, dryRun: false, data: { entryFile, pdfPath } };
        } finally {
          lock.release();
        }
      }
      case "trama_gaps_list": {
        const graph = buildKnowledgeGraph(project);
        const degree = /* @__PURE__ */ new Map();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const gaps = graph.nodes.filter((n) => n.kind === "concept").map((n) => ({ id: n.id, label: n.label, degree: degree.get(n.id) ?? 0 })).filter((g) => g.degree <= 1).sort((a, b) => a.degree - b.degree);
        return {
          ok: true,
          tool,
          data: {
            nodeCount: graph.nodes.length,
            edgeCount: graph.edges.length,
            gapCount: gaps.length,
            gaps
          }
        };
      }
      case "trama_export_validate": {
        const typ = exportProjectToTypst(project, "abnt");
        const bib = exportReferencesToBibTeX(project.references);
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const usedKeys = /* @__PURE__ */ new Set();
        for (const sec of project.sections) {
          for (const m of (sec.content ?? "").matchAll(/\[@([a-zA-Z0-9_-]+)/g)) {
            if (m[1]) usedKeys.add(m[1]);
          }
        }
        const orphanCiteKeys = [...usedKeys].filter((k) => !knownKeys.has(k));
        return {
          ok: true,
          tool,
          data: {
            typLength: typ.length,
            bibLength: bib.length,
            hasBibliographyDirective: typ.includes("#bibliography("),
            customTypstProtected: fs2.existsSync(path2.join(root, "editor", "trama-custom.typ")),
            orphanCiteKeys
          }
        };
      }
      case "trama_manuscript_section_inspect": {
        const sectionId = args.sectionId ? String(args.sectionId) : void 0;
        const sections = sectionId ? project.sections.filter((s) => s.id === sectionId) : project.sections;
        return {
          ok: true,
          tool,
          data: { count: sections.length, sections }
        };
      }
      case "trama_reference_import_preview": {
        const title = String(args.title ?? "").trim();
        if (!title) {
          throw new CliError("MISSING_FIELD", "title is required for import preview.", {
            field: "title"
          });
        }
        return {
          ok: true,
          tool,
          dryRun: true,
          data: { preview: { title, year: args.year ?? null, citeKey: args.citeKey ?? null } }
        };
      }
      case "trama_note_upsert": {
        if (!args.workspace_path) {
          throw new CliError(
            "MISSING_WORKSPACE_PATH",
            "trama_note_upsert requires an explicit workspace_path.",
            { field: "workspace_path" }
          );
        }
        const noteId = String(args.id ?? "").trim();
        const content = String(args.content ?? "").trim();
        if (!noteId || !content) {
          throw new CliError("INVALID_NOTE_PAYLOAD", "id and content are required.", {
            field: !noteId ? "id" : "content"
          });
        }
        const existing = project.noteCards.find((c) => c.id === noteId);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const nextCard = {
          ...existing ?? {
            id: noteId,
            referenceId: "",
            type: "nota_analitica",
            location: "",
            concepts: [],
            createdAt: now
          },
          id: noteId,
          referenceId: args.referenceId !== void 0 ? String(args.referenceId) : existing?.referenceId ?? "",
          location: args.location !== void 0 ? String(args.location) : existing?.location ?? "",
          content,
          updatedAt: now
        };
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { projectFile, wouldUpsert: nextCard }
          };
        }
        const lock = acquireWorkspaceLock(root, {
          tool,
          mode: "apply",
          forceUnlock: args.forceUnlock === true
        });
        try {
          const snapshotPath = path2.join(root, ".trama", `snapshot-${Date.now()}.json`);
          fs2.mkdirSync(path2.dirname(snapshotPath), { recursive: true });
          fs2.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), "utf8");
          const idx = project.noteCards.findIndex((c) => c.id === noteId);
          if (idx >= 0) project.noteCards[idx] = nextCard;
          else project.noteCards.push(nextCard);
          fs2.writeFileSync(projectFile, JSON.stringify(project, null, 2), "utf8");
          return {
            ok: true,
            tool,
            dryRun: false,
            data: { projectFile, snapshotPath, noteId }
          };
        } finally {
          lock.release();
        }
      }
      default:
        throw new CliError("UNKNOWN_TOOL", `Unknown MCP tool: ${tool}`, { field: "tool" });
    }
  } catch (err) {
    return {
      ok: false,
      tool,
      dryRun,
      error: formatCliError(err).error
    };
  }
}
async function startMcpStdioServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const req = JSON.parse(line);
      if (req.method === "initialize") {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id ?? null,
            result: {
              protocolVersion: "2024-11-05",
              capabilities: { tools: {} },
              serverInfo: { name: "trama-cli", version: "0.1.2-alpha" }
            }
          }) + "\n"
        );
      } else if (req.method === "notifications/initialized") {
        continue;
      } else if (req.method === "tools/list") {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id ?? null,
            result: { tools: MCP_TOOLS.map((name) => ({ name })) }
          }) + "\n"
        );
      } else if (req.method === "tools/call") {
        const res = runMcpTool(req.params?.name ?? "", req.params?.arguments ?? {});
        process.stdout.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id ?? null,
            result: res
          }) + "\n"
        );
      } else {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id ?? null,
            error: { code: -32601, message: `Method not found: ${req.method}` }
          }) + "\n"
        );
      }
    } catch (err) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: formatCliError(err).error
        }) + "\n"
      );
    }
  }
}
async function runCli(argv) {
  const [cmd, sub, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    process.stdout.write(
      [
        "trama-cli \u2014 Trama local-first QA & MCP server (NDJSON over stdio)",
        "",
        "Usage:",
        "  trama-cli mcp serve",
        "  trama-cli doctor [workspace_path]",
        "  trama-cli gaps [workspace_path]",
        "  trama-cli export-check [workspace_path]",
        "  trama-cli --version",
        ""
      ].join("\n")
    );
    return 0;
  }
  if (cmd === "--version" || cmd === "-v") {
    process.stdout.write("trama-cli 0.1.2-alpha\n");
    return 0;
  }
  if (cmd === "mcp" && sub === "serve") {
    const cleanup = () => process.exit(0);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
    await startMcpStdioServer();
    return 0;
  }
  const ws = sub ?? rest[0] ?? process.cwd();
  const toolMap = {
    doctor: "trama_workspace_status",
    gaps: "trama_gaps_list",
    "export-check": "trama_export_validate"
  };
  const tool = toolMap[cmd];
  if (!tool) {
    process.stderr.write(
      JSON.stringify(formatCliError(new CliError("UNKNOWN_COMMAND", `Unknown command: ${cmd}`))) + "\n"
    );
    return 1;
  }
  const res = runMcpTool(tool, { workspace_path: ws });
  process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  return res.ok ? 0 : 1;
}
if (typeof process !== "undefined" && (process.argv[1]?.endsWith("tramaCli.ts") || process.argv[1]?.endsWith("trama-cli.mjs"))) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
export {
  MCP_TOOLS,
  loadProjectFromWorkspace,
  runCli,
  runMcpTool,
  startMcpStdioServer
};
