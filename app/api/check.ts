/** Live check. The logic is in src/server. Time limit, cancelling and the saved data file are set in vercel.json. */
import { createCheck, status } from '../src/server/handler.ts';

const check = createCheck();
/** Says only whether the live check is on: {"live": true} or {"live": false}. */
export function GET(): Response { return status(); }
export function POST(request: Request): Promise<Response> { return check(request); }
