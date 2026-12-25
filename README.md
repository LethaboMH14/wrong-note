# Wrong Note
Compare printed values across languages in selected EMA product information. Inspect the source page before making a review decision. Live findings await human review.
 
Run with Node 24 from app: npm ci, then npm run dev. For a live check supply AIML_API_KEY via the server environment. The archive works without keys. Use public PDFs only. The browser reads the text layer locally and sends the selected excerpts to the server on request.
 
Deploy as Vite with app as the root directory. Use npm run build and dist. The serverless API reads the selected archived text and calls AIML API when configured.
 
The project samples 300 multilingual passages from 15 medicines. Eight printed differences were checked against the saved source pages. The sample is curated. Clinical decisions require qualified professionals.
 
Source: European Medicines Agency product information. See the application for the source page links. Original project by Lethabo. Development assistance from Claude and OpenAI Codex.
