import "cookie-session";
import type { SessionUser } from "./lib/auth.ts";

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser | null;
    }
  }
}

export {};
