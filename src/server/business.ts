import { cache } from "react";
import { getDb } from "@/server/db";
import { getSettings, type Settings } from "@/server/services/documents";

/** Business profile settings, read once per request. */
export const settings = cache((): Settings => getSettings(getDb()));

export const businessName = (): string => settings().business_name || "Property Management";
