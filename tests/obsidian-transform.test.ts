import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { transformMarkdown } from "../show-all-nodes";

function readFixture(relPath: string): string {
    const abs = path.resolve(process.cwd(), relPath);
    return fs.readFileSync(abs, "utf8");
}

describe("Obsidian markdown transforms", () => {
    it("preserves YAML frontmatter delimiters", () => {
        const md = readFixture("fixtures/test1.md");
        const out = transformMarkdown(md).replace(/\r\n/g, "\n");

        expect(out.startsWith("---\n")).toBe(true);
        expect(out).toContain("\n---\n\n");
        expect(out).not.toContain("\n***\n\n");
    });

    it("replaces Obsidian image embeds", () => {
        const md = readFixture("fixtures/test1.md");
        const out = transformMarkdown(md);

        // It should no longer contain the Obsidian image token.
        expect(out).not.toContain("![[");

        // It should contain rendered <img> tags.
        expect(out).toContain('<img src="vacation_photo.png"');

        // Size-only case: ![[vacation_photo.png|500x300]] should default alt to filename.
        expect(out).toContain(
            '<img src="vacation_photo.png" alt="vacation_photo.png" width="500" height="300">'
        );

        // Width-only case: ![[vacation_photo.png||500]] should omit height.
        expect(out).toContain(
            '<img src="vacation_photo.png" alt="vacation_photo.png" width="500">'
        );
    });

    it("replaces Obsidian links and slugifies href", () => {
        const md = readFixture("fixtures/test1.md");
        const out = transformMarkdown(md);

        // It should no longer contain raw Obsidian wiki links in output for replaced nodes.
        expect(out).not.toContain("[[my-markdown-doc");

        // Slugified href example (spaces -> hyphen, lowercased).
        expect(out).toContain(
            '<a href="supabase-credentials">Supabase credentials</a>'
        );

        // Pipe form keeps label.
        expect(out).toContain(
            '<a href="my-markdown-doc">Evaluating prime numbers</a>'
        );
    });
});
