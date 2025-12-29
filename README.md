# Converting Obidian image and anchor tag links 

This TypeScript code is intended to be used at runtime by SvelteKit to convert Obsidian internal anchor and image links to standard HTML for rendering outside of Obsidian with the SvelteKit app. The goal is to provide a way to convert Obsidian's (slightly) proprietary markdown syntax into Web standard markup, on the fly. This isn't intended for statically converting Obsidan files, although given that use case with just a little effort this could do that. 

## The challenges of providing content to SvelteKit with Obsidian

I thought it would be cool to build a SvelteKit web site with at least part of its content coming from Obsidian markdown files. 

Part of the challenge in doing this is surfacing the Obsidian content in real-time to the SvelteKit app. A Windows symbolic link solvs that issue. This echoes a physical folder and its contents to another folder. Modifying (which includes deleting and adding) a file in either folder instantly updates the other file. 

PowerShell's `New-Item` cmdlet, using the `-ItemType SymbolicLink` argument creates a symbolic link (this does the same thing that DOS's `MKLINK` command does). In the example below, the `-path` argument specifies the location to which files are echoed and the `-target` specifies the physical path being echoed. 

```
New-Item -ItemType SymbolicLink -path "...src\content\technical-posts" -target "...Obsidian\technical-posts"
```

## Image links

Obsidian specifies image links one of six ways:

```
![[vacation_photo.png]]
![[vacation_photo.png||500]]
![[vacation_photo.png|500x300]]
![[vacation_photo.png|A sunset view over the mountains]]
![[vacation_photo.png|A sunset view over the mountains|500]]
![[vacation_photo.png|A sunset view over the mountains|500x300]]
```

Image info arguments are surrounded by this Obsidian variant of the standard markdown image syntax

The `![[...]]` 

The inner brackets surround the image information (also surrounded by brackets) with up to three pipe (|) separated arguments (with optional whitespace between each argument).

- Argument 1 is the name of the image. This must be provided. 
- Argument 2 is the alt text. This argument is optional.
- Argument 3 is the image text. This argument is optional and has two formats. It can be "nnnxnnn' or "nnn". The nnn is a one-to-three digit number and the x is a literal. The "nnnxnnn" format represents the width by height'; the "nnn" syntax represents the image width.  

To convert Obsidian image links, you provide an HTML template that up to four placeholders. The `filename` placeholder vlaue is required, the others are optional is required

- {filename}
- {altText}
- {width}
- {height}

For example, this HTML template (the template must provide all four placeholders):

```
'<img src="https://acme.cdn/{filename}" alt="{altText}" width="{width}" height="{height}">'
```

converts the six possible Obsidian image links show above to the corresponding following line:

```
![[vacation_photo.png]] 
<img src="https://acme.cdn/vacation_photo.png" alt="vacation_photo.png">

![[vacation_photo.png||500]]
<img src="https://acme.cdn/vacation_photo.png" alt="vacation_photo.png" width="500">

![[vacation_photo.png|500x300]]
<img src="https://acme.cdn/vacation_photo.png" alt="vacation_photo.png" width="500" height="300">

![[vacation_photo.png|A sunset view over the mountains]]
<img src="https://acme.cdn/vacation_photo.png" alt="A sunset view over the mountains">

![[vacation_photo.png|A sunset view over the mountains|500]]
<img src="https://acme.cdn/vacation_photo.png" alt="A sunset view over the mountains" width="500">

![[vacation_photo.png|A sunset view over the mountains|500x300]]
<img src="https://acme.cdn/vacation_photo.png" alt="A sunset view over the mountains" width="500" height="300">
```

The template can be any HTML or even Svelte Component markdown (Using MDSVEX with SvelteKit allows markdown to have embedded Svelte components). 

> While Obisdian's image and anchor links support the `title` attribute, the `title` atribute isn't supported by this code. 


### Internal anchor links

Obsidian external links use standard markdown syntax:

```
[Read more about CSS](https://developer.mozilla.org/en-US/docs/Web/CSS)
```

translates to:

```
<a href="https://developer.mozilla.org/en-US/docs/Web/CSS">Read more about CSS</a>
```

However, Obsidian also offers internal anchor links, which link to documements within the Obidian vault. These have link have one of two forms:

```
[[Supabase credentials]]
[[Supabase credentials|Read more about Supabase credentials]]
```
The first argument is required and it is the Obsidian file name (less its `.md` extension). The second argument is optional; it is the text to display for link.

The links above are translated to the anchor tag that immediately follows:

```
[[Supabase credentials]]
<a href="supabase-credentials">Supabase credentials</a>

[[Supabase credentials|Read more about Supabase credentials]]
<a href="supabase-credentials">Read more about Supabase credentials</a>
```

