---
title: Algolia v5 upgrade
description: Algolia v5 upgrade
date_created: '2025-05-18T00:00:00.000Z'
date_updated: '2025-11-03T00:00:00.000Z'
date_published: null
pinned: false
tags:
  - asna-com
---

# Obsidian Tags Fixture

This page is a fixture to verify mdsvex render-time replacement of Obsidian image and link tags.

## Images

Valid examples (should become `<img ...>`):

- ![[vacation_photo.png|A sunset view over the mountains|500x300]]
- ![[vacation_photo.png|A sunset view over the mountains|500]]
- ![[vacation_photo.png|A sunset view over the mountains]]
- ![[vacation_photo.png|500x300]]
- ![[vacation_photo.png||500]]
- ![[vacation_photo.png]]


This is some text with an ![[vacation_photo.png|500x300]] embedded image in it. 

## Links

Valid examples (should become `<a ...>`):

- [[my-markdown-doc|Evaluating prime numbers]]
- [[my-markdown-doc]]

<p>[[Supabase credentials]] The Postgres CLI utilities:</p>

[[Supabase credentials]]

[[Supabase credentials|Read more about Supabase credentials]]
The Postgres CLI utilities:

[[Supabase credentials#Env files|Read more about Supabase credentials]]


## Non-Obsidian Markdown (should pass through unchanged)

- Normal markdown link: [Svelte](https://svelte.dev)
- Normal markdown image: ![Alt text](https://example.com/image.png)


## Debugging instructions

Sounds good. The AST dump switch is in place and the last fix (recomputing the `linkReference` index after splices) should eliminate the “leftover `linkReference` + new `link` node” behavior you were seeing.

**While you test**
- Use the latest server: `http://localhost:5182/test`
- Keep debug on only when needed:
  - PowerShell: `$env:OBSIDIAN_TAGS_DEBUG='1'; pnpm dev`
  - Turn off: `$env:OBSIDIAN_TAGS_DEBUG=$null`

**If you hit another weird case**
- Paste the `[remark-obsidian-tags][AST] before/after` blocks for that specific link, plus the exact source markdown line(s). That will let us patch the transform deterministically without guesswork.

When you’re ready, I can also help you turn the debug noise off by default (or make it per-slug / per-file switchable via `debugOnlyFor`).