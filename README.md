# Wrong Note

**Find numerical differences across languages in official medicine documents, then review the original page.**

[Open the public demo](https://wrong-note-phi.vercel.app/) · [Compare the source pages](docs/Evidence.md) · [See the AI flow](docs/AI-Flow.md) · [Read the tests](docs/Test-Results.md)

![Wrong Note's glass light table showing the Spanish 5,7% and English 15.7% reveal](docs/images/light-table.jpg)

## One study, two printed figures

Two saved editions of the Entresto product information report the same baseline study measure. The English page prints **15.7%**. The Spanish page prints **5,7%**. A comma and a point serve as decimal marks here. The leading digit is where the figures disagree. Wrong Note helps a reviewer locate such differences and return to the page to inspect them.

![Highlighted excerpts from the saved English page 16 and Spanish page 18](docs/images/source-evidence.jpg)

## Try it in one minute

1. Start at the light table and choose **15.7**, then **5,7**. **Show me** reveals the example directly.
2. Open the source strip to inspect the highlighted pages. The difference describes study participants at baseline.
3. Visit the paper hall or its plain list to browse more medicines.
4. In **Check**, keep the full language selection and open the dated saved result. Select a value to see the quote and page. Add a temporary review note.

| Browse the archive | Review the comparison |
| --- | --- |
| ![Paper hall with hanging medicine pages](docs/images/paper-hall.jpg) | ![Live rehearsal showing rows of compared values and unresolved readings](docs/images/proof-sheet.jpg) |
| Browse 15 medicines, with a plain list for quick access. | Inspect quantities across languages, then open the source from a cell. |

The hosted demo serves the archive. Local live checking requires a server-side AIML credential. The result screenshot above comes from a recorded local rehearsal.

## How the AI works

![AI flow from local source selection through anchor reading, parallel language reads, code comparison, challenge and human review](docs/images/ai-flow.png)

The browser uses PDF.js to extract text locally. When a reviewer starts a check, the server receives a saved case ID and optional languages, or the selected public excerpts. **GPT-6 Luna**, through AIML API, proposes comparable facts and exact quotes. TypeScript validates quote boundaries, values, units and coverage, then compares the readings. **Claude Haiku 5.5** tests alternative explanations. The proof sheet preserves missing readings and disputed differences for human review.

Open the [interactive system diagram](docs/architecture.html) after downloading it. [Architecture and source map](docs/AI-Flow.md) · [Diagram source](docs/architecture.json)

## What we observed

The curated archive covers **300 passage groups across 15 medicines**. A person checked **eight printed differences** against the saved pages. The stricter coverage checks left **128 passage groups inconclusive**. In two local five-language Entresto runs after the dismissal fix, both known differences were recovered. Earlier runs showed missed readings and incorrect dismissal. [Test results and traces](docs/Test-Results.md)

## Run and inspect

Use Node.js 24.

```sh
cd app
npm ci
npm run dev
```

Open the localhost address shown by Vite. For live checks, provide `AIML_API_KEY` in the server environment or a private root `.env` file. The dated archive works without a key. For Vercel, configure **app** as the root, select **Vite**, and use `npm run build` with output **dist**. Add the key as a sensitive server-side Production variable if enabling live checks.

```sh
npm run typecheck
npm test -- --maxWorkers=1
npm run build
```

PDF intake supports text PDFs. Scans and complex tables need further review. Margin notes clear on reload. The sample provides evidence of printed differences in selected material. Medicine decisions require a qualified professional.

Project owner and page reviewer **Lethabo**. Development assistance from Claude and OpenAI Codex. Product information and original pages from the European Medicines Agency.
