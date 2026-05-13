// =============================================================================
// nodes/respond.ts — Response Formatter
// =============================================================================
// WHY A SEPARATE RESPOND NODE:
// Decouples Jira logic from message formatting. Tomorrow you might want to
// add Slack support — you'd only change this node + the webhook, not the
// action nodes. Also lets you add features like:
// - Emoji status indicators
// - Clickable Jira links
// - Adaptive Cards (Phase 3)
// =============================================================================

import { GraphState } from "../types";

export async function respondNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const result = state.jira_response;

  if (!result) {
    return {
      reply_message: "❌ Something went wrong — no result from Jira action.",
    };
  }

  if (state.error) {
    return {
      reply_message: `❌ Error: ${state.error}`,
    };
  }

  // Format based on action type and success/failure
  let reply: string;

  if (!result.success) {
    reply = `⚠️ ${result.message}`;
  } else {
    switch (result.action) {
      case "CREATE_TASK":
        reply = `✅ Created: **${result.ticket_key}**\n${result.message}\n🔗 ${result.ticket_url}`;
        break;

      case "MOVE_STATUS":
        reply = `🔄 ${result.message}\n🔗 ${result.ticket_url}`;
        break;

      case "ADD_COMMENT":
        reply = `💬 ${result.message}\n🔗 ${result.ticket_url}`;
        break;

      case "EDIT_TASK":
        reply = `✏️ ${result.message}\n🔗 ${result.ticket_url}`;
        break;

      case "QUERY":
        reply = `📋 ${result.message}`;
        break;

      case "AMBIGUOUS":
        reply = result.message;
        break;

      default:
        reply = result.message;
    }
  }

  return { reply_message: reply };
}
