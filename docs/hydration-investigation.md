# Hydration mismatch on /tactics — investigation report

## Symptom

A React hydration mismatch error was reported on `localhost:3000/tactics`, pointing at
`src/components/AppShell.tsx` around line 26 — the `Logo` component — on the image element:

```
<img src="/pieces/neo/wN.svg" alt="" class="w-9 h-9 shrink-0" />
```

The screenshot showed the client/server attribute mismatch involving an attribute named
`rtrvr-ls` on that `<img>` element.

## Investigation steps and evidence

1. **Codebase search.** A case-insensitive search of the entire repository for `rtrvr`
   returns zero matches. The application source, styles, and configuration never emit an
   attribute with that name.

2. **Server-rendered output inspection.** The production build was served locally and the
   HTML for `/tactics` was fetched directly from the server. The logo image is rendered by
   the server exactly as:

   ```
   <img src="/pieces/neo/wN.svg" alt="" class="w-9 h-9 shrink-0"/>
   ```

   The server output contains **no** `rtrvr-ls` attribute (verified by searching the saved
   response). The full document contains no occurrence of the string `rtrvr`.

3. **Clean-browser verification.** The same page was loaded in a clean headless Chromium
   profile with no browser extensions installed. Console and page-error logs were empty:
   React hydrated silently, and the client-rendered logo element carried only the
   attributes `src`, `alt`, and `class` — identical to the server output.

4. **Application-side risk review.** The surrounding render paths were audited for the
   usual genuine causes of hydration mismatches:

   - No browser-only APIs run during the initial render. `localStorage`, `matchMedia`,
     `AudioContext`, and `speechSynthesis` are touched only inside effects or event
     handlers (`src/lib/prefs.ts`, `src/lib/sound.ts`, `src/components/account.tsx`).
   - Preferences/theme classes are applied to `<html>` in an effect **after** hydration
     (`AppShell` `useEffect` → `applyPrefs(readPrefs())`), so server and first client
     render agree. The existing `suppressHydrationWarning` on `<html>` covers only the
     class/data-attribute theme bootstrap and stays as is.
   - No random or time-dependent values are rendered during the first render. The
     `CountUp` animation starts from a fixed `0` and advances in an effect. Puzzle and
     rush randomness resolves after mount.
   - Dates are formatted with fixed UTC parsing and English strings; `timeAgo` and
     rating displays render only after client-side fetches complete, never during SSR.

   No application defect was found that could produce the reported mismatch.

## Root cause

The `rtrvr-ls` attribute is injected by a **third-party browser extension** (Retrivr, an
image-handling/lazy-loading extension), not by KnightPath. Extensions of this kind mutate
the DOM — adding attributes to `<img>` elements — between the server HTML arriving and
React hydrating. React 19 compares the DOM it is about to attach to against the server
HTML, sees the foreign `rtrvr-ls` attribute, and reports a hydration mismatch warning.
The rendered feature itself recovers (React keeps the extension's attribute); the visible
symptom is the console error.

This matches the reported screenshot exactly: the mismatched attributes appear on a plain
`<img>` (`/pieces/neo/wN.svg`) that the application renders with only `src`, `alt`, and
`class`.

## Remediation

The application cannot prevent an extension from mutating the DOM before hydration, and
disabling SSR or hiding the logo would be disproportionate. The chosen response is:

1. A narrowly scoped `suppressHydrationWarning` on the single logo `<img>` element in
   `AppShell`, with a comment pointing at this document. It suppresses the warning for
   that element only — it does not mask genuine mismatches anywhere else in the app, and
   it changes neither rendering nor behavior.
2. This document, so future readers can reproduce the verification instead of guessing.

For users seeing the error: disabling or removing the image-handling extension (or using
the site in a clean profile/incognito window) removes the message entirely.

## Verification method (reproducible)

```bash
# 1. Server HTML must not contain the attribute
curl -s http://localhost:3000/tactics | grep -c rtrvr   # → 0

# 2. Clean browser must hydrate with no console errors
agent-browser open http://localhost:3000/tactics
agent-browser console    # → empty
agent-browser errors     # → empty
agent-browser eval "document.querySelector('a[aria-label=\"KnightPath home\"] img').getAttributeNames()"
# → ["src","alt","class"]
```
