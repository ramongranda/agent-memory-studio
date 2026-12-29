# AMK dashboard design specification

This specification applies to all eight routes, the portable report, dialogs, tables and controls. The source of truth for values is [src/style.css](src/style.css). Component behavior lives in [src/main.tsx](src/main.tsx). The shared interface is in Spanish. Skill names, source descriptions and case identifiers retain their original spelling.

## Design decisions

| Source | Decision applied across the dashboard |
| --- | --- |
| [Apple HIG typography](https://developer.apple.com/design/human-interface-guidelines/typography) and [layout](https://developer.apple.com/design/human-interface-guidelines/layout) | Start with the system font, clear primary titles, familiar navigation, readable labels and generous hit areas. Keep actions subordinate to the information being inspected. |
| [Microsoft Fluent 2 layout](https://fluent2.microsoft.design/layout) and [typography](https://fluent2.microsoft.design/typography/) | Use a four-pixel spacing unit and consistent semantic text roles. Express these values in rem to respect browser sizing. |
| [Material 3 canonical layouts](https://m3.material.io/foundations/layout/canonical-layouts) | Adapt composition to available width. Collapse the navigation rail into a modal drawer and stack panels when comparison becomes difficult. |
| [IBM Carbon 2x Grid](https://www.carbondesignsystem.com/building-blocks/foundations/2x-grid/overview) | Align component edges and baselines. Use repeatable modules for metrics and predictable proportions for the main chart and supporting data. |
| [Atlassian spacing](https://atlassian.design/foundations/spacing) and [grid](https://atlassian.design/foundations/grid) | Name spacing tokens and reuse them for related elements. Separate in-component rhythm from page composition through aliases. |
| [Ant Design grid](https://ant.design/components/grid/) | Use proportional spans and responsive gutters. A 12-column desktop grid expresses both halves and thirds without a second 24-column system. |

These are product decisions. Breakpoints, target sizes and text roles below are the web implementation chosen for AMK.

## One spacing scale

At a browser default of 16 px, one step equals 0.25 rem or 4 px. Every margin, gutter, gap and padding uses zero, auto or one of these tokens. A negative optical correction uses the same token through calc. Dimensions, borders, radii, chart coordinates and type sizes serve different purposes.

| Token | Default px | Use |
| --- | ---: | --- |
| s1 | 4 | Label to supporting text |
| s2 | 8 | Related controls and icon to label |
| s3 | 12 | Navigation rows and compact groups |
| s4 | 16 | Compact gutters and padding |
| s5 | 20 | Desktop gutter and medium padding |
| s6 | 24 | Panel padding and group separation |
| s8 | 32 | Page top inset |
| s10 | 40 | Wide page edge and chart axis reserve |
| s12 | 48 | End of content and icon alignment |

Never add a second density scale for mobile. Change the token assigned to the role. The test suite checks for literal lengths in spacing declarations.

## Grid and navigation

| Available width | Grid | Composition |
| --- | ---: | --- |
| Above 76 rem | 12 | 4+4+4 metrics, 8+4 chart and clients, 6+6 notes and review. Page edge s10, gutter s5. |
| Above 64 through 76 rem | 12 | 7+5 chart and clients. Page edge s6, gutter s4. |
| Above 50 through 64 rem | 8 | Drawer, 2+3+3 metrics, 5+3 chart and clients, 4+4 lower row. |
| Above 38 through 50 rem | 8 | Keep metrics in one row. Other panels span the full width. Collapse the search label visually. |
| Up to 38 rem | 4 | Full-width panels, compact metrics and stacked comparison. Page edge and gutter s4. |
| Up to 22 rem | 4 | Stack metric values to protect labels. |

Use the same source order when stacking. Limit the main frame to 86 rem. Long strings wrap. A wide data table may scroll inside its own labeled region. Keep touch actions at least 2.75 rem high, with square icon buttons at least as wide. Use native buttons, links, select, dialog and details elements. Preserve keyboard focus, Escape dismissal, hash navigation, skip navigation and browser back.

## Typography and visual encoding

Use the platform font stack. Keep the root at 100%, body at 1 rem with 1.5 line spacing and prose up to 68 characters per line. At default settings use 32/40 px for page headings and primary figures, 28/35 for compact headings, 22 px for compact figures, 19 px for panel headings, 16 px for body, 15 px for navigation and 14 px for supporting text. Use regular body, medium actions, semibold labels and bold headings. Keep numerals tabular. Avoid truncating meaningful names.

Use surface and background tokens to separate navigation from content. Reserve primary blue for actions and selection. Keep the focus outline distinct from the border. Use text as well as color for statuses. Charts distinguish reference and candidate through dashes and solid lines, paired with a numeric table. Show the unit, sample size and aggregation. Preserve missing data as unmeasured. Include the report time separately from the panel refresh time. Respect reduced motion, forced colors and the system color scheme.

## Review checklist

- Overview uses three linked metrics. Memory and learning clearly identify unavailable private information.
- Skills offers search, project selection and an empty result state. Agent results distinguish measurement from discovery.
- SkyVektor labels simulated scenarios. Evaluations exposes the raw group medians and the source. Governance separates recommendations from approvals.
- Review all routes at 320, 390, 768, 1024 and 1440 CSS pixels. Check enlarged text, themes, focus, drawer, search, data disclosures and offline navigation.
- Run the automated checks in [README.md](README.md). Inspect the generated screenshots after layout changes. Automated checks supplement manual review with assistive technology and physical devices.
