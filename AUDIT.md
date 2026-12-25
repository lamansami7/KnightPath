# KnightPath UI/UX audit and implementation report

## Scope and preservation boundary

Reviewed the application shell, global styles, layout/navigation, dashboard, bot and online play, game library, review/analysis, training/tactics/lessons/openings/endgames/rush, multiplayer surfaces, profile/settings/connect/auth, search/modals/dropdowns/toasts, shared components, and their loading/error/empty states.

The chessboard is a hard preservation boundary for this work:

- `src/components/Board.tsx` is not edited.
- `public/pieces/**` is not edited.
- Board square colors, dimensions, proportions, coordinates, piece rendering, interactions, arrows, badges, highlights, and animations are not redesigned.
- Board theme variables (`:root[data-board=...]`, `--sq-light`, `--sq-dark`) and board-specific CSS are left unchanged.
- Surrounding clocks, player strips, move lists, controls, panels, settings, and responsive layout may be improved only where the board itself remains identical.

Baseline Board blob hash: `52ff21e280485a9444778cb6d9f1bb47e592451e` (Git `hash-object`). Final verification includes empty diffs for both `src/components/Board.tsx` and `public/pieces/`.

### Board issue documented, not changed

`Board.tsx` is pointer-driven and exposes a `role="img"` container rather than a keyboard-operable move interface. That is an existing accessibility limitation. It was deliberately documented here rather than changed because board interactions are outside the permitted surrounding-UI scope. No third-party board or replacement was introduced.

## Verified findings

### 1. Theme tokens were bypassed by hardcoded colors

Surrounding-UI components used fixed hex colors instead of the existing semantic variables. This made navy, charcoal, and light themes inconsistent and could reduce contrast.

Examples found in the implementation:

- `AppShell`, `GameRowView`, `BotGame`, and `OnlineGame` used fixed sidebar, result, confirmation, clock, and coach-bubble colors.
- Tactics, openings, endgames, rush, lessons, and mistake drills repeated white status bubbles and fixed success/danger chips.
- Charts, review summaries, evaluation surfaces, and classification icons used fixed colors or insufficient foreground contrast.

The improvement extends the existing navy-and-gold token system with success, warning, danger, info, surface, sidebar, and semantic-ink tokens. It does not introduce a rebrand or a new color system.

### 2. Typography, spacing, and card treatment were inconsistent

`PageTitle`, side panels, cards, stat tiles, result badges, progress indicators, and coach/status bubbles used different heading sizes, padding, and foreground treatments. The work standardizes reusable primitives without forcing every card or heading to be identical.

### 3. Repeated UI should be shared

Reusable primitives already existed in `src/components/ui.tsx`: `PageTitle`, `Chips`, `ClassIcon`, `Empty`, `BoardLayout`, `PlayerStrip`, `Captured`, `CountUp`, `San`, `Progress`, `Tabs`, `ErrorState`, and `Skeleton`.

Additional repetition was found in progress bars, coach/status bubbles, clocks, move histories, statistics, and loading/error states. Shared `Bubble`, `Clock`, `MoveHistory`, `PlayerStrip`, `Stat`, and related primitives now cover the repeated surrounding UI.

### 4. Loading, empty, and error states were inconsistent

- Dashboard recent games had a skeleton but only a short empty-state paragraph.
- Games/review/statistics/profile used different plain-text loading and error treatments.
- Review's initial loading state was an unlabelled animated panel.
- Online play combined copy confirmation and errors in one message area.
- Several forms and connection views had error text without a consistent alert/status pattern.
- Some error states could also render an empty state, giving contradictory feedback.

Shared loading skeletons, retryable `ErrorState` blocks, empty states, labelled live regions, and separate success/error notices now cover these surfaces. Error states suppress misleading empty states where appropriate.

### 5. Navigation discoverability and shell accessibility

- Puzzle Rush was reachable from tactics/dashboard/search but missing from the main Training navigation group.
- Desktop/mobile navigation used fixed colors, and mobile quick links did not consistently expose current-route state.
- The mobile drawer was a visual overlay without dialog semantics, Escape handling, or focus management.
- The shell had no skip link to bypass repeated navigation.
- `AppShell` previously updated route/drawer state during render.

The shell now has tokenized navigation, a Puzzle Rush destination, current-route states, a skip link, a labelled mobile dialog, focus trapping/restoration, and route-change drawer closing in an effect.

### 6. Dialog and search keyboard behavior

`Modal` supported Escape and backdrop close but did not trap Tab, focus the dialog on open, or restore focus to the trigger. `Search` had arrow/enter handling but incomplete dialog and active-result semantics. The game-over overlay also lacked dialog focus behavior.

A shared `useDialogFocus` hook now provides initial focus, Tab trapping, Escape handling, and focus restoration for modals, search, the mobile drawer, and game-over dialogs. Search exposes combobox/listbox/active-descendant semantics and keyboard hints.

### 7. Mobile game library readability

`GameRowView` hid moves and date columns below the `md` breakpoint, losing date information on phones. Long player/opening text could become cramped.

The mobile row now uses a compact metadata line with date, accuracy when reviewed, and move count; player/opening text truncates safely; result and color indicators have accessible names. Desktop columns and actions remain available.

### 8. Player information, clocks, and move history

Bot and online clocks used different hardcoded presentations and lacked consistent accessible labels/active/low-time state. Player color indicators were visual squares without accessible color names. Bot move history lacked selected-state semantics; online move history was an unstructured string.

Shared `Clock`, `PlayerStrip`, `ColorBadge`, and `MoveHistory` components now provide labels, active/low-time presentation, color names, selected move state, and organized move rows. Parent components still own all timer, chess, and multiplayer calculations.

### 9. Charts and analysis feedback

Some charts/progress visuals relied on color or a `title` attribute. `EvalGraph` was click-driven without keyboard operation or an accessible value/label. Review analysis progress used an inline bar and fixed colors.

The evaluation graph now supports Arrow keys, Home/End, and exposes its selected move through slider semantics. Review progress uses the shared progress component. Chart/status colors use semantic tokens, and surrounding classification icons use a darker foreground for better contrast.

### 10. Responsive and motion considerations

The shell already collapsed at `lg`, panels generally used responsive grids, and reduced motion was respected globally. New animations reuse the existing subtle opacity/transform classes and remain covered by `prefers-reduced-motion`. No board/piece animation was added or altered.

The board column's existing width constraint was not changed.

## Implementation summary

1. Extended existing design tokens and shared presentational components without adding a UI dependency.
2. Standardized semantic status surfaces, statistics, progress, loading, empty, and error states.
3. Improved shell navigation, skip navigation, drawer/dialog/search focus behavior, labels, and keyboard semantics.
4. Improved dashboard/library states and mobile metadata without removing filters, actions, or destinations.
5. Standardized surrounding play/review/training/presentation while leaving game logic and the board untouched.
6. Added native form labels/validation where appropriate, labelled import/analysis fields, quiz radio semantics, and accessible file-upload focus styling.
7. Preserved all existing features and chess/business logic. No backend, migration, authentication-security, multiplayer-protocol, clock-logic, puzzle-solution, or training-scheduling changes were made.

## Changed files

### Design system, shell, and shared UI

- `src/app/globals.css`
- `src/components/ui.tsx`
- `src/components/useDialogFocus.ts` (new)
- `src/components/AppShell.tsx`
- `src/components/Modal.tsx`
- `src/components/Search.tsx`
- `src/components/Toast.tsx`
- `src/components/QuickSettings.tsx`
- `src/components/GameOver.tsx`

### Pages

- `src/app/page.tsx`
- `src/app/analysis/page.tsx`
- `src/app/auth/login/page.tsx`
- `src/app/auth/signup/page.tsx`
- `src/app/connect/page.tsx`
- `src/app/endgames/page.tsx`
- `src/app/games/page.tsx`
- `src/app/lessons/page.tsx`
- `src/app/openings/page.tsx`
- `src/app/play/page.tsx`
- `src/app/profile/page.tsx`
- `src/app/review/page.tsx`
- `src/app/review/[id]/page.tsx`
- `src/app/rush/page.tsx`
- `src/app/settings/page.tsx`
- `src/app/stats/page.tsx`
- `src/app/tactics/page.tsx`
- `src/app/training/page.tsx`

### Components

- `src/components/BotGame.tsx`
- `src/components/GameRowView.tsx`
- `src/components/MistakeDrill.tsx`
- `src/components/OnlineGame.tsx`
- `src/components/charts.tsx`
- `src/components/connect/ChessComImport.tsx`
- `src/components/connect/OtherImports.tsx`
- `src/components/review/EngineLines.tsx`
- `src/components/review/EvalGraph.tsx`
- `src/components/review/MoveList.tsx`
- `src/components/review/PhaseMark.tsx`
- `src/components/review/Summary.tsx`

### Audit

- `AUDIT.md`

Reviewed but intentionally unchanged where no UI change was needed include `src/app/layout.tsx`, `src/app/error.tsx`, `src/app/not-found.tsx`, `src/app/template.tsx`, `src/components/account.tsx`, `src/components/icons.tsx`, `src/components/useProgress.ts`, and the preserved board/artwork files.

## Verification results

The following were run against the final working tree:

| Check | Result |
| --- | --- |
| `npm test` | PASS — 44 tests, 44 passed, 0 failed |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run build` | PASS — compiled, TypeScript passed, 35 pages generated |
| `npm run db:check` | PASS — Drizzle reported “Everything's fine” |
| Route smoke test | PASS — 18 route variants returned HTTP 200 with the application shell |
| Navigation smoke test | PASS — 30 internal links discovered, 0 failures |
| `git diff --check` | PASS |
| `git diff -- src/components/Board.tsx` | EMPTY |
| `git diff -- public/pieces/` | EMPTY |
| Board blob hash | `52ff21e280485a9444778cb6d9f1bb47e592451e` (unchanged) |

The initial build and `db:check` attempts without environment configuration failed because `DATABASE_URL`/`DIRECT_URL` were absent. They were rerun with an inline, local-only placeholder connection string solely to satisfy configuration/module loading. No database connection, query, migration, or production data operation was performed. `db:check` validates the migration files; it does not prove a live database connection.

Static responsive/accessibility review covered the existing `sm`/`md`/`lg`/`xl` breakpoints, 320px-friendly compact row metadata, touch-target sizing, labels, dialog semantics, focus behavior, live regions, progress values, and reduced-motion rules. No browser executable or browser automation package was installed in the workspace, so rendered visual tests at 320/768/1024/1920px and screen-reader tests were not run. Live Chess.com/Lichess imports, online multiplayer, engine analysis, and authentication flows were not exercised against external services.

Supabase was OFF for this conversation and was not used. Turn Supabase on before using it; no new connection is needed.

## Deliberately excluded

- Chess rules, puzzle solutions, training scheduling, clock calculations, multiplayer protocol/backend behavior, authentication security, account behavior, and database migrations.
- Chessboard and piece artwork files.
- Third-party board replacement or new large UI libraries.
- Unrelated security, database, authentication, or chess-engine refactors.
