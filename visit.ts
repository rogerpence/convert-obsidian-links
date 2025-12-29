import fs from "node:fs";
import path from "node:path";

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";

type NodeWithType = { type?: string; [k: string]: unknown };

type Options = {
    inputPath?: string;
};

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

function main() {
    const inputPath = process.argv[2];
    const md = readMarkdown({ inputPath });

    const processor = unified().use(remarkParse).use(remarkStringify, {
        // keep output stable while learning
        bullet: "-",
        emphasis: "_",
    });

    const tree = processor.parse(md);

    // console.log(JSON.stringify(tree, null, 4));
    // process.exit();

    console.log("--- input markdown ---");
    console.log(md);

    console.log("\n--- node type counts (before) ---");
    console.log(countNodeTypes(tree));

    // Example 1: log every text node
    visit(tree as any, "text", (node: any) => {
        //console.log(JSON.stringify(node, null, 4));
        // text nodes have `value`
        if (typeof node?.value === "string" && node.value.includes("[[")) {
            console.log(
                "[text node contains [[...]]]",
                JSON.stringify(node.value)
            );
        }
    });

    //process.exit();

    // Example 2: transform all heading text to uppercase
    visit(tree as any, "heading", (node: any) => {
        if (!Array.isArray(node.children)) return;
        for (const child of node.children) {
            if (child?.type === "text" && typeof child.value === "string") {
                child.value = child.value.toUpperCase();
            }
        }
    });

    // Example 3: rewrite any link URL that points to svelte.dev
    visit(tree as any, "link", (node: any) => {
        if (typeof node?.url !== "string") return;
        if (node.url === "https://svelte.dev")
            node.url = "https://svelte.dev/docs";
    });

    console.log("\n--- node type counts (after) ---");
    console.log(countNodeTypes(tree));

    const out = processor.stringify(tree);
    console.log("\n--- output markdown ---");
    console.log(out);
}

main();
