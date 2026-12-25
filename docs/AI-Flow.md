# Wrong Note · AI flow

Open [the system diagram](architecture.html) locally in a browser. The core stages are also available as a printable [AI flow diagram](AI-flow.png).

1. The reviewer chooses a saved passage or previews a text PDF read by PDF.js on their device.
2. The server resolves the selected languages, checks the request and applies limits. Only selected text and the metadata needed for that request travel to the server.
3. GPT-6 Luna, via AIML API, identifies facts in an anchor passage. Parallel reads extract each fact and its quotation from the other languages. Invalid non-anchor quotes can trigger a targeted reread.
4. TypeScript verifies quote boundaries, parses printed values, checks units and coverage, then compares like values. Two unequal versions have no majority. The pipeline can recover explicitly labelled class percentages from the printed text.
5. Claude Haiku 5.5 evaluates alternative explanations through AIML API. Code keeps a source-aligned class difference visible even when the challenger suggests equivalence.
6. The proof sheet streams results and unresolved items. A person opens the original page and may record a temporary note. The published archive is available independently of live credentials.

Source PDFs stay on the device during intake. Model credentials stay server-side. Notes clear on reload. The public Vercel app currently serves the archive. The paid model observations in this pack were recorded locally.
