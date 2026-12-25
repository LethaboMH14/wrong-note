# Wrong Note · Test results

| Check | Observed result |
|---|---|
| Archive | 300 selected multilingual passage groups across 15 medicines. Eight page-reviewed differences in seven groups. 128 inconclusive groups and 165 without retained alarms. |
| Live Entresto checks after the dismissal fix | Both runs returned 20 values and both known differences. Server times were 13.147 s and 7.630 s. The second run rejected two reader outputs. Both flagged the unmatched Italian digit. |
| Earlier live failure | One run was inconclusive after omitted or rejected readings. Another challenger quoted the two Italian/English values accurately and incorrectly called them equivalent. |
| Public PDF intake | Two local checks of the English and Spanish original PDFs returned the Class I difference without assigning a majority. |
| Local engineering checks | TypeScript and Vite build passed. 138 application tests, 18 Python source tests and 22 browser rehearsal checks passed. |
| Public Vercel deployment | App, archived data and sample page returned HTTP 200. The public live status flag reported off. |

The archive is curated. These counts cannot establish prevalence, recall, clinical impact or time saved. Phone-sized tests used Chromium viewport emulation.

[Live traces and screenshots](test-evidence/) contain the recorded final five-language results and browser checks. Live responses carry an unchecked human-review status.
