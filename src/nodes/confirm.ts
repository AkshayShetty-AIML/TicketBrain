// =============================================================================
// nodes/confirm.ts — Confirmation before destructive actions
// =============================================================================
// WHY:
// "PROJ-42 is done" → bot moves it immediately → turns out user meant PROJ-43.
// Now the wrong ticket is in Done and the right one isn't. Confirmation
// prevents this. We show a preview and wait for explicit "yes".
//
// WHICH INTENTS NEED CONFIRMATION:
// - CREATE_TASK: "I'll create: [Payment Gateway] Add retry logic. Confirm?"
// - MOVE_STATUS: "I'll move PROJ-42 → Done. Confirm?"
// - EDIT_TASK: "I'll change PROJ-45 priority to Highest. Confirm?"
//
// WHICH DON'T:
// - ADD_COMMENT: Low risk, just appends text
// - QUERY: Read-only
// - AMBIGUOUS: No action to confirm
// =============================================================================

import { GraphState } from "../types";
import { ChatAnthropic } from "@langchain/anthropic";
import { config } from "../config";

const llm = new ChatAnthropic({
  model: config.anthropic.model,
  apiKey: config.anthropic.apiKey,
  temperature: 0.3,
  maxTokens: 512,
});

const NEEDS_CONFIRMATION = new Set(["CREATE_TASK", "MOVE_STATUS", "EDIT_TASK"]);

// In-memory store for pending confirmations
// Key: conversation_id, Value: the full graph state to resume
// WHY in-memory: Phase 1-3 is single-server. Phase 4 moves this to Redis.
const pendingActions = new Map<string, GraphState>();

/**
 * Check if an incoming message is a confirmation for a pending action
 */
export function hasPendingAction(conversationId: string): boolean {
  return pendingActions.has(conversationId);
}

/**
 * Get and clear a pending action
 */
export function consumePendingAction(conversationId: string): GraphState | null {
  const state = pendingActions.get(conversationId) || null;
  pendingActions.delete(conversationId);
  return state;
}

/**
 * Check if a message is a confirmation
 */
export function isConfirmation(message: string): boolean {
  const normalized = message.toLowerCase().trim();
  const YES_WORDS = [
    "yes", "y", "confirm", "do it", "go ahead", "proceed",
    "yep", "yup", "yeah", "sure", "ok", "okay", "go", "lgtm",
    "approved", "ship it", "send it", "👍",
  ];
  return YES_WORDS.includes(normalized);
}

/**
 * Check if a message is a cancellation
 */
export function isCancellation(message: string): boolean {
  const normalized = message.toLowerCase().trim();
  const NO_WORDS = [
    "no", "n", "cancel", "stop", "abort", "nope", "nah",
    "don't", "dont", "never mind", "nevermind", "skip",
  ];
  return NO_WORDS.includes(normalized);
}

/**
 * The confirm node — generates a preview and stores the pending action
 */
export async function confirmNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  // If this intent doesn't need confirmation, pass through
  if (!NEEDS_CONFIRMATION.has(c.intent)) {
    return {};
  }

  // Build a preview message based on intent
  let preview: string;

  switch (c.intent) {
    case "CREATE_TASK": {
      // Generate the title preview using LLM (same as createTaskNode does)
      const titleResponse = await llm.invoke([
        {
          role: "system" as const,
          content: `You are a Jira task writer. Given a casual description, write a concise Jira title (under 80 chars). Respond with ONLY the title, nothing else.`,
        },
        {
          role: "human" as const,
          content: state.raw_message,
        },
      ]);

      const title =
        typeof titleResponse.content === "string"
          ? titleResponse.content
          : (titleResponse.content as any[])
              .filter((b: any) => b.type === "text")
              .map((b: any) => b.text)
              .join("");

      const parts = [`📋 I'll create this task:`];
      parts.push(`  Title: ${title.trim()}`);
      if (c.priority) parts.push(`  Priority: ${c.priority}`);
      if (c.assignee) parts.push(`  Assignee: ${c.assignee}`);
      parts.push(`\n✅ Confirm or ❌ Cancel?`);
      preview = parts.join("\n");
      break;
    }

    case "MOVE_STATUS": {
      const ticketId = c.ticket_id || state.resolved_ticket_id || "unknown ticket";
      preview = `🔄 I'll move ${ticketId} → ${c.target_status || "In Progress"}\n\n✅ Confirm or ❌ Cancel?`;
      break;
    }

    case "EDIT_TASK": {
      const ticketId = c.ticket_id || state.resolved_ticket_id || "unknown ticket";
      const changes: string[] = [];
      if (c.priority) changes.push(`Priority → ${c.priority}`);
      if (c.assignee) changes.push(`Assignee → ${c.assignee}`);
      if (changes.length === 0) changes.push("(field changes detected)");
      preview = `✏️ I'll update ${ticketId}:\n  ${changes.join("\n  ")}\n\n✅ Confirm or ❌ Cancel?`;
      break;
    }

    default:
      return {};
  }

  // Store the state for when user confirms
  pendingActions.set(state.conversation_id, { ...state });

  // Return the preview as the reply — this skips the action node
  return {
    jira_response: {
      success: true,
      action: c.intent,
      ticket_key: null,
      ticket_url: null,
      message: preview,
    },
  };
}