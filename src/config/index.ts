import dotenv from "dotenv";
dotenv.config();
import { UserMapping } from "../types";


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
  microsoft: {
    appId: process.env.MICROSOFT_APP_ID || "",
    appPassword: process.env.MICROSOFT_APP_PASSWORD || "",
  },

  anthropic: {
    apiKey: requireEnv("ANTHROPIC_API_KEY"),
    model: "claude-sonnet-4-20250514",
  },

  jira: {
    host: process.env.JIRA_HOST || "https://placeholder.atlassian.net",
    email: process.env.JIRA_EMAIL || "",
    apiToken: process.env.JIRA_API_TOKEN || "",
    projectKey: process.env.JIRA_PROJECT_KEY || "PROJ",
  },

  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || "",
    authToken: process.env.TWILIO_AUTH_TOKEN || "",
    whatsappNumber: process.env.TWILIO_WHATSAPP_NUMBER || "",
  },

  redis: {
    url: process.env.REDIS_URL || "redis://localhost:6379",
  },

  port: parseInt(process.env.PORT || "3978", 10),
} as const;

export const USER_MAPPINGS: UserMapping[] = [
  {
    teams_id: "whatsapp:+91XXXXXXXXXX", // your WhatsApp number with country code
    teams_name: "Akshay",
    jira_account_id: "JIRA_ACCOUNT_ID_HERE",
    jira_display_name: "Akshay",
    aliases: ["akshay", "me", "myself"],
  },
];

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

