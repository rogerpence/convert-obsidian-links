import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";

type NodeWithType = { type?: string; [k: string]: unknown };

type Options = {
    inputPath?: string;
};

export function splitYamlFrontmatter(md: string): {
    frontmatter: string | null;
    body: string;
    eol: "\n" | "\r\n";
} {
    // Keep this dependency-free: detect and preserve a leading YAML frontmatter block.
    //
    // YAML frontmatter format:
    // ---
    // key: value
    // ---
    //
    // We remove it *before* parsing so remark doesn't reinterpret it as thematic breaks
    // (which would stringify as *** and also reformat the YAML contents).
    const eol: "\n" | "\r\n" = md.includes("\r\n") ? "\r\n" : "\n";

    // Match only if frontmatter starts at the very beginning of the file.
    // Accept closing delimiter of either '---' or '...'.
    const re = /^(---)\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\r?\n?/;
    const match = md.match(re);
    if (!match) return { frontmatter: null, body: md, eol };

    const frontmatterRaw = match[0].trimEnd();
    let body = md.slice(match[0].length);
    // Remove one leading newline after the frontmatter block (if present).
    body = body.replace(/^\r?\n/, "");

    return { frontmatter: frontmatterRaw, body, eol };
}

type IteratedNode = {
    node: any;
    type: string;
    parent: any | null;
    index: number | null;
    path: number[];
};

type TextReplacementRule = {
    name?: string;
    pattern: string | RegExp;
    replace: string | ((match: string, entry: IteratedNode) => string);
};

type TextReplacementChange = {
    rule: string;
    path: number[];
    before: string;
    after: string;
};

type ObsidianImageParts = {
    filename: string;
    altText: string;
    width: string | null;
    height: string | null;
};

type ObsidianImageReplacementChange = {
    path: number[];
    before: string;
    after: string;
    images: ObsidianImageParts[];
};

type ObsidianLinkParts = {
    target: string;
    text: string;
    href: string;
};

type ObsidianLinkReplacementChange = {
    path: number[];
    before: string;
    after: string;
    links: ObsidianLinkParts[];
};

// Obsidian image size argument:
// - "nnn" (width only)
// - "nnnxnnn" (width x height)
// where each nnn is 1-3 digits.
const OBSIDIAN_IMAGE_SIZE_RE = /^\d{1,3}(?:x\d{1,3})?$/;

// Obsidian image embed tag:
//   ![[filename|alt text|500x300]]
//   ![[filename|alt text|500]]
//   ![[filename|alt text]]
//   ![[filename|500x300]]   (special-cased later: treat arg2 as size)
//   ![[filename||500]]      (blank alt text, size present)
//   ![[filename]]
//
// Capture groups:
//   1) filename  (required)  - any run of characters not containing ']' or '|'
//   2) arg2      (optional)  - either alt text OR (size-only case) size
//   3) arg3      (optional)  - size ("nnn" or "nnnxnnn")
//
// Notes:
// - Allows optional whitespace around parts.
// - Non-greedy filename match so we stop at the first pipe.
const OBSIDIAN_IMAGE_TAG_RE =
    /!\[\[\s*([^\]|]+?)\s*(?:\|\s*([^\]|]*?)\s*)?(?:\|\s*(\d{1,3}(?:x\d{1,3})?)\s*)?\]\]/g;

// Obsidian wiki link tag:
//   [[target]]
//   [[target|Link Text]]
//
// Capture groups:
//   1) target (required) - anything up to first '|' or ']]'
//   2) text   (optional) - anything up to ']]' (can be empty/whitespace)
//
// Notes:
// - Allows optional whitespace around parts.
// - We keep this separate from images so it doesn't match '![[...]]'.
const OBSIDIAN_LINK_TAG_RE = /\[\[\s*([^\]|]+?)\s*(?:\|\s*([^\]]*?)\s*)?\]\]/g;

export function slugifyObsidianTarget(target: string): string {
    // Minimal, predictable slugifier:
    // - lowercase
    // - sequences of non [a-z0-9] become '-'
    // - collapse repeated '-'
    // - trim '-' from ends
    return (
        target
            .trim()
            .toLowerCase()
            // Turn runs of "not a-z0-9" into a single hyphen.
            .replace(/[^a-z0-9#]+/g, "-")
            // Collapse accidental duplicate hyphens.
            .replace(/-+/g, "-")
            // Remove leading/trailing hyphens.
            .replace(/^-|-$/g, "")
    );
}

function escapeHtmlText(value: string): string {
    // Escape text content for raw HTML nodes.
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
}

function escapeHtmlAttrValue(value: string): string {
    // Escape an attribute value that will be wrapped in double-quotes.
    return escapeHtmlText(value).replaceAll('"', "&quot;");
}

function splitStringWithRegexToNodes<TParts>(
    original: string,
    regex: RegExp,
    onMatch: (match: RegExpMatchArray) => { html: string; parts: TParts }
): { nodes: any[]; parts: TParts[]; after: string } {
    const nodes: any[] = [];
    const parts: TParts[] = [];

    regex.lastIndex = 0;
    let lastIndex = 0;
    for (const m of original.matchAll(regex)) {
        const start = m.index ?? 0;
        if (start > lastIndex) {
            nodes.push({
                type: "text",
                value: original.slice(lastIndex, start),
            });
        }

        const r = onMatch(m);
        parts.push(r.parts);
        nodes.push({ type: "html", value: r.html });

        lastIndex = start + String(m[0]).length;
    }
    if (lastIndex < original.length) {
        nodes.push({ type: "text", value: original.slice(lastIndex) });
    }

    const after = nodes
        .map((n) => (typeof n?.value === "string" ? n.value : ""))
        .join("");

    return { nodes, parts, after };
}

function replaceStringWithRegex<TParts>(
    original: string,
    regex: RegExp,
    onMatch: (match: RegExpMatchArray) => { html: string; parts: TParts }
): { replaced: string; parts: TParts[] } {
    const parts: TParts[] = [];
    let out = "";

    regex.lastIndex = 0;
    let lastIndex = 0;
    for (const m of original.matchAll(regex)) {
        const start = m.index ?? 0;
        out += original.slice(lastIndex, start);
        const r = onMatch(m);
        parts.push(r.parts);
        out += r.html;
        lastIndex = start + String(m[0]).length;
    }
    out += original.slice(lastIndex);

    return { replaced: out, parts };
}

function parseObsidianImageParts(match: {
    filename?: string;
    altText?: string;
    size?: string;
}): ObsidianImageParts {
    const filename = (match.filename ?? "").trim();
    const rawAlt = (match.altText ?? "").trim();
    const altText = rawAlt.length > 0 ? rawAlt : filename;

    const size = (match.size ?? "").trim();
    if (!size) {
        return { filename, altText, width: null, height: null };
    }

    if (size.includes("x")) {
        const [w, h] = size.split("x", 2);
        return {
            filename,
            altText,
            width: w || null,
            height: h || null,
        };
    }

    return { filename, altText, width: size, height: null };
}

function parseObsidianImagePartsFromArgs(args: {
    filename: string;
    arg2?: string;
    arg3?: string;
}): ObsidianImageParts {
    // Special case:
    //   ![[file.png|500x300]] or ![[file.png|500]]
    // Here arg2 is actually a size, not alt text.
    const filename = args.filename;
    let altText = (args.arg2 ?? "").trim();
    let size = (args.arg3 ?? "").trim();

    if (!size && altText && OBSIDIAN_IMAGE_SIZE_RE.test(altText)) {
        size = altText;
        altText = "";
    }

    return parseObsidianImageParts({ filename, altText, size });
}

function renderTemplate(template: string, parts: ObsidianImageParts): string {
    let out = template;

    // Remove width/height attributes if their values are null.
    // Works for common templates like: width="{width}" height="{height}".
    if (parts.width == null) {
        // Matches e.g. ' width="{width}"' or " width='{width}'" (leading whitespace included).
        out = out.replace(/\s+width\s*=\s*(["'])\{width\}\1/g, "");
    }
    if (parts.height == null) {
        // Matches e.g. ' height="{height}"' or " height='{height}'" (leading whitespace included).
        out = out.replace(/\s+height\s*=\s*(["'])\{height\}\1/g, "");
    }

    out = out
        .replaceAll("{filename}", escapeHtmlAttrValue(parts.filename))
        .replaceAll("{altText}", escapeHtmlAttrValue(parts.altText));

    if (parts.width != null) out = out.replaceAll("{width}", parts.width);
    if (parts.height != null) out = out.replaceAll("{height}", parts.height);

    // Clean up any extra whitespace before a closing angle bracket.
    out = out.replace(/\s+>/g, ">");
    return out;
}

function renderLinkTemplate(
    template: string,
    parts: ObsidianLinkParts
): string {
    // {href} is assumed to be used in an attribute context; {text}/{target} in text context.
    return template
        .replaceAll("{href}", escapeHtmlAttrValue(parts.href))
        .replaceAll("{text}", escapeHtmlText(parts.text))
        .replaceAll("{target}", escapeHtmlText(parts.target));
}

export function replaceObsidianImageTagsInTree(
    tree: unknown,
    template: string,
    options: { debug?: boolean } = {}
): { changedCount: number; changes: ObsidianImageReplacementChange[] } {
    // We replace *text nodes* containing the tags with a sequence of
    // `text` and `html` nodes so remark-stringify won't escape `<img ...>`.
    const changes: ObsidianImageReplacementChange[] = [];
    let changedCount = 0;

    function visitNode(node: any, path: number[]) {
        const children = node?.children;
        if (!Array.isArray(children)) return;

        for (let i = 0; i < children.length; i++) {
            const child = children[i];

            if (child?.type === "text" && typeof child.value === "string") {
                const original = child.value as string;

                OBSIDIAN_IMAGE_TAG_RE.lastIndex = 0;
                if (!OBSIDIAN_IMAGE_TAG_RE.test(original)) {
                    continue;
                }
                OBSIDIAN_IMAGE_TAG_RE.lastIndex = 0;

                const originalChildIndex = i;
                const {
                    nodes: newNodes,
                    parts: images,
                    after,
                } = splitStringWithRegexToNodes<ObsidianImageParts>(
                    original,
                    OBSIDIAN_IMAGE_TAG_RE,
                    (m) => {
                        const filename = String(m[1] ?? "");
                        const arg2 = String(m[2] ?? "");
                        const arg3 = String(m[3] ?? "");
                        const parts = parseObsidianImagePartsFromArgs({
                            filename,
                            arg2,
                            arg3,
                        });
                        return {
                            html: renderTemplate(template, parts),
                            parts,
                        };
                    }
                );

                // Replace this one child with multiple children.
                children.splice(i, 1, ...newNodes);
                i += newNodes.length - 1;

                changedCount++;
                changes.push({
                    path: [...path, originalChildIndex],
                    before: original,
                    after,
                    images,
                });

                if (options.debug) {
                    console.log(
                        "[obsidian image replaced]",
                        JSON.stringify(
                            { path: [...path, originalChildIndex], images },
                            null,
                            2
                        )
                    );
                }

                continue;
            }

            // Obsidian image tags can also appear inside raw HTML nodes.
            // In that case, keep it as a single `html` node and just replace the tag text.
            if (child?.type === "html" && typeof child.value === "string") {
                const original = child.value as string;

                OBSIDIAN_IMAGE_TAG_RE.lastIndex = 0;
                if (!OBSIDIAN_IMAGE_TAG_RE.test(original)) {
                    // No matches.
                    continue;
                }
                OBSIDIAN_IMAGE_TAG_RE.lastIndex = 0;

                const originalChildIndex = i;

                const { replaced, parts: images } =
                    replaceStringWithRegex<ObsidianImageParts>(
                        original,
                        OBSIDIAN_IMAGE_TAG_RE,
                        (m) => {
                            const filename = String(m[1] ?? "");
                            const arg2 = String(m[2] ?? "");
                            const arg3 = String(m[3] ?? "");
                            const parts = parseObsidianImagePartsFromArgs({
                                filename,
                                arg2,
                                arg3,
                            });
                            return {
                                html: renderTemplate(template, parts),
                                parts,
                            };
                        }
                    );

                if (replaced !== original) {
                    child.value = replaced;
                    changedCount++;
                    changes.push({
                        path: [...path, originalChildIndex],
                        before: original,
                        after: replaced,
                        images,
                    });

                    if (options.debug) {
                        console.log(
                            "[obsidian image replaced in html]",
                            JSON.stringify(
                                {
                                    path: [...path, originalChildIndex],
                                    images,
                                },
                                null,
                                2
                            )
                        );
                    }
                }

                continue;
            }

            visitNode(child, [...path, i]);
        }
    }

    visitNode(tree as any, []);
    return { changedCount, changes };
}

export function replaceObsidianLinksInTree(
    tree: unknown,
    template: string,
    options: {
        debug?: boolean;
        makeHref?: (target: string) => string;
    } = {}
): { changedCount: number; changes: ObsidianLinkReplacementChange[] } {
    const makeHref = options.makeHref ?? ((target) => target);
    const changes: ObsidianLinkReplacementChange[] = [];
    let changedCount = 0;

    function visitNode(node: any, path: number[]) {
        const children = node?.children;
        if (!Array.isArray(children)) return;

        for (let i = 0; i < children.length; i++) {
            const child = children[i];

            // Only operate on plain text nodes.
            if (child?.type === "text" && typeof child.value === "string") {
                const original = child.value as string;

                OBSIDIAN_LINK_TAG_RE.lastIndex = 0;
                if (!OBSIDIAN_LINK_TAG_RE.test(original)) continue;
                OBSIDIAN_LINK_TAG_RE.lastIndex = 0;

                const originalChildIndex = i;
                const {
                    nodes: newNodes,
                    parts: links,
                    after,
                } = splitStringWithRegexToNodes<ObsidianLinkParts>(
                    original,
                    OBSIDIAN_LINK_TAG_RE,
                    (m) => {
                        const target = String(m[1] ?? "").trim();
                        const textRaw = String(m[2] ?? "").trim();
                        const text = textRaw.length > 0 ? textRaw : target;
                        const href = makeHref(target);
                        const parts: ObsidianLinkParts = { target, text, href };
                        return {
                            html: renderLinkTemplate(template, parts),
                            parts,
                        };
                    }
                );

                children.splice(i, 1, ...newNodes);
                i += newNodes.length - 1;

                changedCount++;
                changes.push({
                    path: [...path, originalChildIndex],
                    before: original,
                    after,
                    links,
                });

                if (options.debug) {
                    console.log(
                        "[obsidian link replaced]",
                        JSON.stringify(
                            { path: [...path, originalChildIndex], links },
                            null,
                            2
                        )
                    );
                }

                continue;
            }

            // Obsidian links can also appear inside raw HTML nodes.
            // In that case, keep it as a single `html` node and replace tag text in-place.
            if (child?.type === "html" && typeof child.value === "string") {
                const original = child.value as string;

                OBSIDIAN_LINK_TAG_RE.lastIndex = 0;
                if (!OBSIDIAN_LINK_TAG_RE.test(original)) continue;
                OBSIDIAN_LINK_TAG_RE.lastIndex = 0;

                const originalChildIndex = i;

                const { replaced, parts: links } =
                    replaceStringWithRegex<ObsidianLinkParts>(
                        original,
                        OBSIDIAN_LINK_TAG_RE,
                        (m) => {
                            const target = String(m[1] ?? "").trim();
                            const textRaw = String(m[2] ?? "").trim();
                            const text = textRaw.length > 0 ? textRaw : target;
                            const href = makeHref(target);
                            const parts: ObsidianLinkParts = {
                                target,
                                text,
                                href,
                            };
                            return {
                                html: renderLinkTemplate(template, parts),
                                parts,
                            };
                        }
                    );

                if (replaced !== original) {
                    child.value = replaced;
                    changedCount++;
                    changes.push({
                        path: [...path, originalChildIndex],
                        before: original,
                        after: replaced,
                        links,
                    });

                    if (options.debug) {
                        console.log(
                            "[obsidian link replaced in html]",
                            JSON.stringify(
                                {
                                    path: [...path, originalChildIndex],
                                    links,
                                },
                                null,
                                2
                            )
                        );
                    }
                }

                continue;
            }

            visitNode(child, [...path, i]);
        }
    }

    visitNode(tree as any, []);
    return { changedCount, changes };
}

/**
 * Summarized conversation historyI’ll grab the exact spot where `makeHref` is applied in `transformMarkdown`, then explain what it changes (and show a small example).

Read [](file:///c%3A/Users/thumb/Documents/projects/typescript/unist-util-visit/show-all-nodes.ts#500-500), lines 500 to 590

Read [](file:///c%3A/Users/thumb/Documents/projects/typescript/unist-util-visit/show-all-nodes.ts#590-590), lines 590 to 675

`makeHref` is an optional callback that controls how Obsidian link targets like `[[Supabase credentials]]` get turned into the `{href}` value in the generated `<a ...>`.

- In `transformMarkdown`, it’s picked from `options.makeHref` or defaults to `slugifyObsidianTarget` (show-all-nodes.ts).
- That function is then passed into `replaceObsidianLinksInTree(...)`, which calls `makeHref(target)` for every matched link and stores the result as `href` (show-all-nodes.ts).

So by default:
- `[[Supabase credentials]]` → `<a href="supabase-credentials">Supabase credentials</a>`

If you override it, you can change the URL format, e.g. prefixing paths:

```ts
transformMarkdown(md, {
  makeHref: (target) => `/notes/${slugifyObsidianTarget(target)}`,
});
```

That produces:
- `[[Supabase credentials]]` → `<a href="/notes/supabase-credentials">Supabase credentials</a>`
 */

export type TransformMarkdownOptions = {
    imageTemplate?: string;
    linkTemplate?: string;
    makeHref?: (target: string) => string;
};

export function transformMarkdown(
    md: string,
    options: TransformMarkdownOptions = {}
): string {
    const { frontmatter, body, eol } = splitYamlFrontmatter(md);

    const processor = unified()
        .use(remarkParse)
        .use(remarkStringify, {
            bullet: "-",
            emphasis: "_",
            allowDangerousHtml: true,
        } as any);

    const tree = processor.parse(frontmatter ? body : md);

    const imageTemplate =
        options.imageTemplate ??
        '<img src="{filename}" alt="{altText}" width="{width}" height="{height}">';
    const linkTemplate = options.linkTemplate ?? '<a href="{href}">{text}</a>';
    const makeHref = options.makeHref ?? slugifyObsidianTarget;

    replaceObsidianImageTagsInTree(tree, imageTemplate);
    replaceObsidianLinksInTree(tree, linkTemplate, { makeHref });

    const out = processor.stringify(tree);
    return frontmatter ? `${frontmatter}${eol}${eol}${out}` : out;
}

function replaceTextInTree(
    tree: unknown,
    rules: TextReplacementRule[],
    options: { debug?: boolean } = {}
): { changedCount: number; changes: TextReplacementChange[] } {
    const allNodes = iterateAllNodes(tree);
    const textEntries = allNodes.filter(
        (n) => n.type === "text" && typeof n.node?.value === "string"
    );

    const changes: TextReplacementChange[] = [];

    for (const entry of textEntries) {
        const original = entry.node.value as string;
        let next = original;

        for (let i = 0; i < rules.length; i++) {
            const rule = rules[i];
            const ruleName = rule.name ?? `rule_${i}`;

            if (typeof rule.pattern === "string") {
                if (!next.includes(rule.pattern)) continue;
                const replacement =
                    typeof rule.replace === "function"
                        ? rule.replace(rule.pattern, entry)
                        : rule.replace;
                next = next.split(rule.pattern).join(replacement);
            } else {
                if (!rule.pattern.test(next)) continue;
                // Reset lastIndex in case the regex is global/sticky.
                rule.pattern.lastIndex = 0;
                next = next.replace(rule.pattern, (match) => {
                    return typeof rule.replace === "function"
                        ? rule.replace(match, entry)
                        : rule.replace;
                });
            }

            if (next !== original) {
                // Record per-rule change; this makes debugging “which rule caused it” easy.
                changes.push({
                    rule: ruleName,
                    path: entry.path,
                    before: original,
                    after: next,
                });
            }
        }

        if (next !== original) {
            entry.node.value = next;
            if (options.debug) {
                console.log(
                    "[text updated]",
                    JSON.stringify({
                        path: entry.path,
                        before: original,
                        after: next,
                    })
                );
            }
        }
    }

    // Note: `changes.length` can be > number of nodes changed (multiple rules per node).
    const changedCount = new Set(changes.map((c) => c.path.join("."))).size;
    return { changedCount, changes };
}

function readMarkdown(options: Options): string {
    if (!options.inputPath) {
        return `# unist-util-visit demo

This is **markdown**.

A normal link: [Svelte](https://svelte.dev)

Obsidian style: [[Supabase credentials]] then more text.

Image embed: ![[vacation_photo.png|500x300]]
`;
    }

    const abs = path.isAbsolute(options.inputPath)
        ? options.inputPath
        : path.resolve(process.cwd(), options.inputPath);

    return fs.readFileSync(abs, "utf8");
}

function countNodeTypes(tree: unknown): Record<string, number> {
    const counts: Record<string, number> = {};
    visit(tree as any, (node: NodeWithType) => {
        const t = typeof node?.type === "string" ? node.type : "unknown";
        counts[t] = (counts[t] ?? 0) + 1;
    });
    return counts;
}

function iterateAllNodes(
    tree: unknown,
    options: { debug?: boolean } = {}
): IteratedNode[] {
    const out: IteratedNode[] = [];

    function visitNode(
        node: any,
        parent: any | null,
        index: number | null,
        path: number[]
    ) {
        const type = typeof node?.type === "string" ? node.type : "unknown";
        out.push({ node, type, parent, index, path });

        const children = node?.children;
        if (!Array.isArray(children)) return;

        for (let i = 0; i < children.length; i++) {
            visitNode(children[i], node, i, [...path, i]);
        }
    }

    visitNode(tree as any, null, null, []);

    if (options.debug) {
        console.log("\n--- all nodes (depth-first) ---");
        for (let i = 0; i < out.length; i++) {
            const entry = out[i];
            const summary =
                entry.type === "text" && typeof entry.node?.value === "string"
                    ? ` ${JSON.stringify(entry.node.value)}`
                    : "";
            console.log(`${i}: ${entry.type}${summary}`);
        }
    }

    return out;
}

function main(options: TransformMarkdownOptions) {
    const inputPath = process.argv[2];
    const md = readMarkdown({ inputPath });
    console.log(md);

    const out = transformMarkdown(md, options);
    console.log("\n--- output markdown ---");
    console.log(out);
}

// Prevent side effects when importing from tests.
const isEntry =
    process.argv[1] &&
    import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntry) {
    main({
        imageTemplate:
            '<img src="https://acme.cdn/{filename}" alt="{altText}" width="{width}" height="{height}">',
        linkTemplate: '<a href="{href}">{text}</a>',
    });
}
