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

- <img src="/images/vacation_photo.png" alt="A sunset view over the mountains" width="500" height="300">
- <img src="/images/vacation_photo.png" alt="A sunset view over the mountains" width="500">
- <img src="/images/vacation_photo.png" alt="A sunset view over the mountains">
- <img src="/images/vacation_photo.png" alt="vacation_photo.png" width="500" height="300">
- <img src="/images/vacation_photo.png" alt="vacation_photo.png" width="500">
- <img src="/images/vacation_photo.png" alt="vacation_photo.png">

This is some text with an <img src="/images/vacation_photo.png" alt="vacation_photo.png" width="500" height="300"> embedded image in it.

## Links

Valid examples (should become `<a ...>`):

- <a href="my-markdown-doc">Evaluating prime numbers</a>
- <a href="my-markdown-doc">my-markdown-doc</a>

<p><a href="supabase-credentials">Supabase credentials</a> The Postgres CLI utilities:</p>

<a href="supabase-credentials">Supabase credentials</a>

<a href="supabase-credentials">Supabase credentials</a>
The Postgres CLI utilities:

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