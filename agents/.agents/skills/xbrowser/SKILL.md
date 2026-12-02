---
name: xbrowser
description: Screenshot a URL in Chromium, Firefox and WebKit (Safari engine) with Playwright and compare them, with console errors, page errors, failed requests and element probes per browser. Use when a user reports "I can't see it in Firefox/Safari", a cross-browser rendering or JS bug, or when asked to screenshot / visually check a web page or local dev server.
---

# xbrowser

Run from any directory (the script resolves its own `node_modules`):

```sh
vpx ~/.agents/skills/xbrowser/xshot.ts <url> [options]
```

| Option | Default | Use |
|---|---|---|
| `--browsers` | `chromium,firefox,webkit` | Narrow to the reported browser + a baseline |
| `--viewport` | `1280x800` | Use `390x844` for mobile reports |
| `--full-page` | off | Capture below the fold |
| `--wait <sel>` | — | Wait for an element before capturing (SPAs) |
| `--probe <sel>` | — | Repeatable. Reports visible, rect and key computed styles per browser |
| `--out <dir>` | `~/Downloads/xshot-<profile>-<timestamp>-<slug>` | |
| `--headed` | off | Watch the browsers |

Output: a text summary on stdout, `<browser>.png` per engine, and `report.json` in the out dir. Exit 1 if any browser failed to load.

## Sandbox

Browsers cannot launch inside the Bash sandbox, and the sandbox proxy blocks localhost dev servers. Run this command with `dangerouslyDisableSandbox: true`; the user authorized that for this skill.

## Workflow for "it doesn't show up in <browser>"

1. Run all three browsers on the URL. Add `--probe` for the element the user says is missing, and `--wait` for it if the page renders client-side.
2. Read the summary first: a `pageerror` or failed request only in the reported browser is usually the cause.
3. Read the PNGs with the Read tool, reported browser and Chromium first. Only open the third if the first two differ.
4. Compare probe output across browsers. `visible=false`, a zero-size rect, or a differing `display`/`transform`/`contentVisibility` points at the CSS cause.
5. Report: what differs, the likely cause (file and line when you can find it), and the fix. Re-run after fixing to confirm.

## Limits

- Playwright's Firefox and WebKit are patched builds: close to, not identical to, shipping Firefox and Safari. Extension, old-version and OS-font issues will not reproduce.
- A page behind login needs a public or local URL; this script does not log in.
- If a browser is missing, the summary names the install command: `cd ~/.agents/skills/xbrowser && vpx playwright install <browser>`.
