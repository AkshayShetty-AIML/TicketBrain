// =============================================================================
// config/index.ts — Centralized configuration
// =============================================================================
// WHY: Never scatter process.env calls across files. Load once, validate once,
// fail fast at startup if something's missing rather than at runtime.
// =============================================================================

import dotenv from "dotenv";
dotenv.config();

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(
      `❌ Missing required env var: ${key}. Check your .env file.`
    );
  }
  return value;
}

export const config = {
  // Microsoft Bot Framework
  microsoft: {
    appId: requireEnv("MICROSOFT_APP_ID"),
    appPassword: requireEnv("MICROSOFT_APP_PASSWORD"),
  },

  // Anthropic Claude
  anthropic: {
    apiKey: requireEnv("ANTHROPIC_API_KEY"),
    model: "claude-sonnet-4-20250514", // fast + smart enough for classification
  },

  // Jira
  jira: {
    host: requireEnv("JIRA_HOST"),
    email: requireEnv("JIRA_EMAIL"),
    apiToken: requireEnv("JIRA_API_TOKEN"),
    projectKey: process.env.JIRA_PROJECT_KEY || "PROJ",
  },

  // Redis (optional in Phase 1)
  redis: {
    url: process.env.REDIS_URL || "redis://localhost:6379",
  },

  // Server
  port: parseInt(process.env.PORT || "3978", 10),
} as const;

// =============================================================================
// User Mapping Table
// =============================================================================
// WHY: Teams users and Jira users are different identity systems.
// When someone says "assign to Rahul", we need to resolve that to a Jira
// accountId. In Phase 1, this is a static lookup table. In Phase 4+, you'd
// move this to Redis/DB and add a /register command for self-service mapping.
//
// HOW TO GET JIRA ACCOUNT IDS:
//   GET https://your-domain.atlassian.net/rest/api/3/user/search?query=rahul
//   The accountId field in the response is what you need.
// =============================================================================

import { UserMapping } from "../types";

export const USER_MAPPINGS: UserMapping[] = [
  {
    teams_id: "TEAMS_USER_ID_HERE", // from Teams activity.from.id
    teams_name: "Akshay",
    jira_account_id: "JIRA_ACCOUNT_ID_HERE", // from Jira user search
    jira_display_name: "Akshay",
    aliases: ["akshay", "me", "myself"],
  },
  // Add your team members here:
  // {
  //   teams_id: "...",
  //   teams_name: "Siddarth",
  //   jira_account_id: "...",
  //   jira_display_name: "Siddarth Shetty",
  //   aliases: ["siddarth", "sid", "shetty"],
  // },
];

/**
 * Resolve a raw name/alias to a Jira account ID.
 * Returns null if no match found — the bot will ask for clarification.
 */
export function resolveAssignee(rawName: string): UserMapping | null {
  const normalized = rawName.toLowerCase().trim();
  return (
    USER_MAPPINGS.find(
      (u) =>
        u.teams_name.toLowerCase() === normalized ||
        u.aliases.some((a) => a.toLowerCase() === normalized)
    ) || null
  );
}
