# Shared FTM portal design

The Supply Chain request-portal design is applied through `ftm-theme.css`, imported by the FTM layout after its existing stylesheet. It supplies one set of tokens for page backgrounds, panels, inset fields, text, borders, shadows, and primary actions. Every selector is scoped to `.ftm-soft-app.ftm-portal-theme`. The department portal consumes the same tokens through its CSS module. Staff authentication uses the FTM layout as well.

FTM keeps its existing role-aware sidebar, navigation tabs, search, notifications, filters, tables, charts, and operational actions. The sidebar and top bar use floating raised surfaces. Custom dashboard metric cards, fleet panels, routing controls, saved-plan lists, settings, history pages, galleries, and dialogs use the shared palette. Status indicators and map graphics retain their operational colors.

The dashboard's focused-map height accounts for the floating navigation. Its mission dialog is mounted in the FTM modal host so it inherits the shared theme. GPS data, route geometry, map eligibility rules, and trip status handling retain their existing logic.

The browser review found a Supply Management hydration mismatch caused by reading the cached role directly during render. That page now reads the existing profile hook, giving server and initial client rendering the same role state before the profile loads. Permission checks still use the same roles and permission functions.

## Verification

- The FTM TypeScript check includes every FTM TypeScript file and the staff sign-in pages: `npx tsc -p "app/(ftm)/scripts/tsconfig.theme-check.json"`.
- ESLint checks the changed components and browser-review script. Existing warnings remain in the shared layout/navbar (font loading and an unused navigation constant) and the bookings page (one unused helper and two hook-dependency warnings); there are no lint errors.
- Forty regression tests cover the portal, Supply Chain integration, active-map filtering, trip lifecycle, login routing, and session handoff. Results are in `docs/theme-regression-tests.txt`.
- Browser screenshots and structured results are in `docs/theme-review/`. The review uses desktop and mobile viewports, with additional map, dialog, navigation, and dark-mode checks.

The browser review script reads test-account credentials as JSON on stdin. It signs into the configured FTM project and supplies an authenticated review session with the client verification state initialized for visual inspection. OTP and passkey verification are covered by the existing authentication checks; this script reviews presentation. It performs read-only navigation and local interface interactions.

A review can be resumed with `--report=report-name --routes=/fuel,/cost,/account/settings`. Add `--focused` to check shared navigation, dark mode, the focused dashboard map, and the booking details dialog. Credentials, tokens, and cookies are excluded from reports and source files.

## Review result

The final focused review passed sidebar collapse, mobile navigation, dark mode, dashboard map sizing at 320/768/1024/1440 pixels, and booking-dialog layout. The department portal review passed all 21 checks after adopting the shared tokens. Representative desktop/mobile route checks are consolidated in `docs/theme-review/verification-summary.json`. Local development compilation and browser screenshot timeouts prevented capturing every remaining gallery and legacy route individually. All routes receive the theme through the shared FTM layout.
