"use server";

import { redirect } from "next/navigation";
import { clearFailures, clientIp, isLockedOut, recordFailure, verifyLogin } from "@/server/auth";
import { type ActionState, str } from "@/server/form";
import { startSession } from "@/server/session";

/** Only same-site relative paths, so a crafted ?next= can't send users elsewhere. */
function safeNext(v: string): string {
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

export async function loginAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const username = str(fd, "username");
  const raw = fd.get("password");
  const password = typeof raw === "string" ? raw : "";
  const key = `${await clientIp()}|${username.toLowerCase()}`;
  if (isLockedOut(key)) return { error: "Too many failed attempts. Try again in 15 minutes." };
  const user = username && password ? verifyLogin(username, password) : null;
  if (!user) {
    recordFailure(key);
    return { error: "Wrong username or password." };
  }
  clearFailures(key);
  await startSession(user.id);
  redirect(safeNext(str(fd, "next")));
}
