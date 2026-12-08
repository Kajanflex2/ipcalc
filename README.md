# ipcalc-modern

A modern **IPv4 + IPv6 subnet calculator** that runs entirely in your browser.

**Live:** https://kajanflex2.github.io/ipcalc/

Inspired by the classic `ipcalc` ([jodies.de](http://jodies.de/ipcalc) /
[kjokjo/ipcalc](https://github.com/kjokjo/ipcalc)), rebuilt as a dependency-free
static site - no build step, no server, no tracking.

## Features

- **IPv4** - address, netmask, wildcard, network, broadcast, usable host range,
  host count, class and scope (private, CGNAT, documentation, multicast…).
- **IPv6** - compressed and expanded forms, prefix, network, first usable /
  last address, address count, address type (global unicast, link-local,
  ULA, multicast…).
- **Live calculation** as you type, plus shareable URLs (`#2001:db8::1/64`).
- **Subnet split** — divide any network into smaller prefixes, with a table of
  ranges and host counts (IPv4 and IPv6, capped at 256 rows shown).
- Binary breakdown with network bits and host bits highlighted.
- One-click copy on every value.
- Dark / light theme (remembered), responsive from phones to wide screens,
  animations respecting `prefers-reduced-motion`.
- Works offline - just open `index.html`.

## Run locally

Open `index.html` in a browser. That's it.

## Tests

```
node tests/core.test.js
```

Covers IPv4/IPv6 math (masks, ranges, classification, RFC 5952 compression)
and rejection of invalid input.

## Deploy on GitHub Pages

1. Create a **public** GitHub repository (e.g. `ipcalc`).
2. Push this folder to the `main` branch.
3. Repository → **Settings → Pages** → *Source*: “Deploy from a branch”,
   branch `main`, folder `/ (root)` → Save.
4. The site goes live at `https://<account>.github.io/<repo>/` (HTTPS included).
5. Optional: custom domain in Settings → Pages.

No build step - GitHub Pages serves the files as-is.

## Search engines

`robots.txt` and `sitemap.xml` are included. To request indexing by Google:

1. Open [Google Search Console](https://search.google.com/search-console/).
2. Add `https://kajanflex2.github.io/ipcalc/` as a property and verify it.
3. Submit `https://kajanflex2.github.io/ipcalc/sitemap.xml` under *Sitemaps*.

Bing Webmaster Tools accepts the same sitemap. Indexing takes days to weeks,
and a first position for a competitive query like "IP calculator" is not
guaranteed.

## Structure

```
ipcalc-modern/
├── index.html
├── assets/
│   ├── styles.css
│   └── app.js
├── scripts/
│   └── screenshot.js   # dev-only: exact-viewport screenshots via CDP
├── tests/
│   └── core.test.js
└── README.md
```
