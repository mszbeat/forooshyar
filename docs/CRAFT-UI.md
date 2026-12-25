# Sellora / Craft UI redesign

Design reference: [Ozzyx Craft](https://www.ozzyx.xyz/craft), public free demos only. Reviewed all 17 demos in a real browser, including interactions and their **Copy for AI** source. No paid Interior components used. The production implementation adapts the source mechanics to Sellora's Persian RTL interface, N2 identity and existing Next.js/React/CSS stack.

## Mapping

| Demo | Decision in Sellora |
|---|---|
| 01 — Navbar, but PlayStation | Shared liquid-glass rim, inset highlights, restrained elevation and easing. Site-wide Paper MeshGradient with original speed, distortion, swirl and 1/3-resolution approach; Sellora teal palette, lighter fallback and subtle extra layers. Cards/table content use readable denser surfaces. |
| 02 | Not used: playful notification treatment would conflict with 03. |
| 03 — Pixel-dying toasts | Shared success/error/warning/info provider (seller, public and admin). Deterministic two-row pixel expiry, bezel, severity icon, dismiss, hover/focus/hidden-tab timer pause. Persistent validation and diagnostic information remains inline. |
| 04 | Not used: the project does not need a media carousel. |
| 05 | Small press/release feedback on existing buttons; no media component. |
| 06 | Not used: preserve normal input and cursor behavior. |
| 07 | Category search: Arrow Up/Down, Enter selection, Escape to clear unfinished query; searchable Persian categories, same API string format. |
| 08 | Seller/admin command palette: Ctrl/⌘+K, normalized Persian search, keyboard navigation, native accessible dialog. Only existing routes, no new privileges. |
| 09 — File uploads shouldn't be boring | The sole existing browser file upload (catalog CSV/XLSX). Seeded format tiles, empty center, drag feedback, file preview and prolate-cycloid spring. The API has no progress percentage; animation is indeterminate until actual response. Existing 2 MB/type checks, multipart endpoint and row report retained. |
| 10 | Subtle feedback while real skeleton loading is happening; no artificial delay. |
| 11 | Visual feedback on existing selectable/toggle controls; no new setting. |
| 12 | No custom keyboard; preserve native inputs and accessibility. |
| 13 | No replacement receipt UI: preserve dense business-critical order information. |
| 14 | No per-letter animation; preserve Persian joining, legibility and RTL. |
| 15 | Not used: decorative interaction would distract. |
| 16 | No new artificial effort control. |
| 17 | No hold-to-confirm substitution for irreversible actions; existing explicit confirmations and typed-name verification preserved. |

## Architecture

- `frontend/app/craft.css`: shared theme tokens, surfaces, focus states, reduced-motion rules and responsive component styles; loaded after existing CSS.
- `components/ambient-background.tsx`: global shader and CSS fallback; static on reduced motion, coarse pointer/mobile or conservatively identified low-power devices. Visibility changes pause animation. The retained visual includes the N2 logo and previously approved robot.
- `components/craft-file-upload.tsx`, `components/craft-toasts.tsx`, `components/command-palette.tsx`: reusable UI components.
- New dependency: `@paper-design/shaders-react@0.0.77` (Apache-2.0), needed for the reference's actual MeshGradient shader, rather than approximating it from appearance. No new application framework or animation library.
- Existing APIs, authorization, file limits, persistence, route structure, Persian fonts and business rules remain unchanged.

## Validation

- Backend test suite: 319 cases, 269 pass, 50 skipped, 0 failures; backend TypeScript build passes.
- Frontend production build and TypeScript check. No configured standalone lint script in the original repository.
- Real-browser private fixture preview: desktop landing, product list, command palette (Persian search and Enter), catalog sample selection, pending spring, partial processing report and warning toast. Checked login/register, upload and admin at 375px and 768px via responsive iframe viewports; checked admin light and dark. Cloud browser did not provide suitable WebGL2; CSS fallback was visually verified. Real-device GPU performance/FPS is not benchmarked.
- Added Playwright coverage in `frontend/tests/craft.spec.ts` with mocked API and no real writes. Run `npx playwright install chromium` then `npm run test:e2e`. Chromium download unavailable in this execution environment. Existing visual snapshots predate the redesign; regenerate and review them on supported Chromium (`npx playwright test --update-snapshots`) after reviewing intended layout rather than accepting blindly.
- Preview uses local sample data; it is not evidence that the actual production API was mutated or that real payments/uploads were processed.
