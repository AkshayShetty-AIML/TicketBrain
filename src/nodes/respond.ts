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

  // Detect multi-intent: classifier may have noted a secondary action in details
  const details = state.classification?.details || "";
  const hasSecondary =
    details.includes("follow-up") ||
    details.includes("also needs") ||
    details.includes("and create") ||
    details.includes("and assign");

  if (hasSecondary && result.success) {
    reply += `\n\n💡 I noticed you also mentioned: "${details}". Send that as a separate message and I'll handle it.`;
  }

  return { reply_message: reply };
}