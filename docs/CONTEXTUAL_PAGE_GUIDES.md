# Contextual page guides

Every registered customer application route has its own guide catalog entry. Open Page Guide from the application header (book icon on smaller screens). The dialog contains purpose, sequential instructions, an illustrative screen, expected result, fictional example, important precautions and searchable authorized related workspaces. It is read-only and does not submit, create or update any records. Closing it returns to the underlying workspace.

The illustrations are responsive, screen-shaped training views rendered from fictional example values, not photographs or exact screenshots. The existing verified PM guidance and PM assistant remain intact. Detailed Repairs instructions explain the standalone machine register and fault-to-work-order lifecycle; the hierarchy guide explains system creation, editing and functional locations. The module guide preserves the distinction between customer activation and vendor licensing.

Guide search and related navigation use the same page permissions, module activation state and settings administrator boundary as the main app shell. The instructional content itself is not an authorization control; actual APIs retain their existing enforcement.

## Maintenance and acceptance

- The catalog coverage test requires every registered page loader to have a guide and checks nonempty steps, example values, outcome and valid related routes. When adding a new route, add its guide in the same change.
- Review the wording and example fields against the actual screen whenever its workflow changes. Some noncritical pages currently have overview-level instructional content; exact button-by-button verification remains a separate acceptance activity.
- The isolated platform browser test opens the hierarchy and repair request guides, checks navigation and mobile fit, and captures guide screenshots into the Playwright result artifact. Screenshots are taken only from the isolated seeded test environment. Never capture customer records or credentials into reusable help assets.
- The current guide illustrations are embedded in the UI. Captured CI screenshots are verification evidence; they are not automatically published as help images. A curated screenshot library and per-step screenshots of actual forms remain follow-up work.
- The separate HTTPS vendor console now has an authenticated, expandable Page Guide for its main customer, contract, licensing, commercial and security views. Instructions do not claim uncommissioned security or licensing execution features are live. Login and error pages are excluded.

## Actual-screen evidence and visual walkthroughs
The hierarchy settings guide uses the verified live control names Create Hierarchy and Add Root. The visual screen updates the instruction with the active step; hierarchy and Repairs workspaces also include explanatory structure/lifecycle diagrams. The isolated screenshot test captures the actual Create Hierarchy System and Create Maintenance Request dialogs at desktop/mobile sizes, with fictional values or blank fields and no submissions. The screenshot assets require visual review before publication as reusable help images; do not substitute customer screenshots or unreviewed test artifacts.

### Reviewed screenshot publication
Four screenshots from successful isolated CI run 49139637870 are now included under public/help/screenshots. They were visually reviewed for customer data and show blank/example forms only. The guide selects desktop/mobile illustrations by viewport, offers a full-size view, and explains the key controls. The maintenance request screenshot applies only to the full Assets workflow, not standalone Repairs. These images are from the actual application, while the existing workflow diagrams remain clearly labeled illustrations. Additional screenshot coverage is outstanding.

### Standalone Repairs actual-screen evidence
The dedicated standalone Repairs acceptance scenario captures the real machine registration and manual/registered request screens at desktop and mobile widths. It runs only against the isolated seeded CI database, uses fictional values, never submits the illustrative forms and retains the original end-to-end repair lifecycle assertions. Six images are collected in the existing standalone-repairs-results artifact for visual review before publication.

### Reviewed standalone Repairs screenshot publication
All six screenshots from successful CI run 49145625037 were visually inspected and included in the library. The guide shows selectable manual and registered machine request examples; the registration example is visible to administrators. These are the actual scrollable standalone forms, not full Assets forms, and show only fictional data. Some fields are below the visible area and the registered selector was captured while loading; captions explain scrolling and waiting for options. No real customer record was used or submitted.

### Independent guide navigation
The guide uses a viewport-bounded workspace with a fixed title and footer. Desktop and tablet landscape have independent left step navigation and right walkthrough scrollers, with fixed pane headings. On narrow screens the two independently scrollable regions stack, giving the walkthrough most of the available height. Previous/Next or selecting a step resets only the walkthrough and keeps the active navigation item visible. Both scrollers are keyboard-focusable, labelled regions; other ResponsiveDialog users retain default scrolling. The isolated browser acceptance checks wheel scrolling on both regions, fixed headings/footer, and step reset at desktop and mobile widths.

## Step-specific walkthroughs
The footer has a permanent **Close** button before Previous and Next. It returns to the current workspace without applying any edits. Selecting a step resets only its walkthrough pane; the selected step remains visible in the independently scrolling navigator.

Each step renders its own instruction, field meanings, control functions, fictional example and expected result. The pilot-specific content covers Requests, New Request, request review, Work Orders, work-order completion, Machines, Asset Categories, Weekly Production Records and Machine Performance Reports. Inventory Items also distinguishes metadata from stock movements. Other workspaces use their existing authorized page catalog and per-step learning context; PM retains its verified instructions. Step-specific illustrations are not screenshots and cannot make any changes.

Previously reviewed actual form screenshots are shown only on matching steps, with module and administrator visibility preserved. Never reuse historical screenshots from a customer installation. Where no verified actual capture is available, the guide labels its training visual as an illustration.

Additional reviewed training captures cover the Weekly Production Records workspace, Machine Performance Reports controls and totals, and the Asset Register and Create Asset forms. They were captured from the real application components at desktop and phone viewport sizes with localhost-only synthetic fixtures. No customer session or data was used and no records were submitted. Screenshot links open the full-size image. Screens with no applicable reviewed actual capture continue to display a clearly labeled illustration.
