import {
  ActivityHandler,
  TurnContext,
} from "botbuilder";
import { buildGraph, buildExecutionGraph } from "../nodes/graph";
import {
  hasPendingAction,
  consumePendingAction,
  isConfirmation,
  isCancellation,
} from "../nodes/confirm";

const graph = buildGraph();
const executionGraph = buildExecutionGraph();

export class ScrumBot extends ActivityHandler {
  constructor() {
    super();

    this.onMessage(async (context: TurnContext, next) => {
      const text = context.activity.text?.trim();

      if (!text) {
        await next();
        return;
      }

      const cleanedText = removeBotMention(text, context);
      const conversationId = context.activity.conversation.id;

      console.log(
        `📩 Message from ${context.activity.from.name}: "${cleanedText}"`
      );

      await context.sendActivity({ type: "typing" });

      try {
        // Check if there's a pending confirmation for this conversation
        if (hasPendingAction(conversationId)) {
          if (isConfirmation(cleanedText)) {
            // User confirmed — execute the pending action
            const pendingState = consumePendingAction(conversationId)!;
            // Clear the jira_response that confirm node set (the preview)
            pendingState.jira_response = null;

            console.log(`✅ User confirmed — executing ${pendingState.classification?.intent}`);

            const result = await executionGraph.invoke(pendingState);
            const reply = result.reply_message || "Done!";
            await context.sendActivity(reply);
          } else if (isCancellation(cleanedText)) {
            // User cancelled
            consumePendingAction(conversationId);
            await context.sendActivity("❌ Cancelled. What else can I help with?");
          } else {
            // User sent something else — treat as a new message,
            // discard the pending action
            consumePendingAction(conversationId);
            console.log("⚠️ New message while pending — discarding old action");

            const result = await graph.invoke({
              raw_message: cleanedText,
              user_id: context.activity.from.id,
              user_name: context.activity.from.name || "Unknown",
              conversation_id: conversationId,
            });

            const reply = result.reply_message || "Something went wrong. Try again?";
            await context.sendActivity(reply);
          }
        } else {
          // Normal flow — no pending action
          const result = await graph.invoke({
            raw_message: cleanedText,
            user_id: context.activity.from.id,
            user_name: context.activity.from.name || "Unknown",
            conversation_id: conversationId,
          });

          const reply = result.reply_message || "Something went wrong. Try again?";
          await context.sendActivity(reply);
        }
      } catch (err: any) {
        console.error("Graph execution failed:", err);
        await context.sendActivity(
          `❌ Something went wrong: ${err.message}. Try again or rephrase?`
        );
      }

      await next();
    });

    this.onMembersAdded(async (context, next) => {
      for (const member of context.activity.membersAdded || []) {
        if (member.id !== context.activity.recipient.id) {
          await context.sendActivity(
            `👋 Hey! I'm your AI Scrum Master. Send me messages like:\n\n` +
              `• "We need to add auth to the API" → Creates a Jira task\n` +
              `• "PROJ-42 is done" → Moves the ticket\n` +
              `• "Update on PROJ-42: blocked on API keys" → Adds a comment\n` +
              `• "What's in my sprint?" → Shows your tasks\n\n` +
              `Just chat naturally — I'll figure out what to do!`
          );
        }
      }
      await next();
    });
  }
}

function removeBotMention(text: string, context: TurnContext): string {
  let cleaned = text.replace(/<at>.*?<\/at>/gi, "").trim();

  const botName = context.activity.recipient.name;
  if (botName && cleaned.toLowerCase().startsWith(botName.toLowerCase())) {
    cleaned = cleaned.substring(botName.length).trim();
  }

  return cleaned || text;
}