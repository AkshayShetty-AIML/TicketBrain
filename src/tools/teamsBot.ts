// =============================================================================
// tools/teamsBot.ts — Microsoft Teams Bot Handler
// =============================================================================
// WHY BOT FRAMEWORK (NOT A RAW WEBHOOK):
// Teams doesn't let you just POST to a URL. It uses the Bot Framework protocol:
//   1. You register a Bot in Azure AD → get App ID + Password
//   2. Teams sends activities (messages) to your endpoint as signed HTTP POSTs
//   3. BotFrameworkAdapter validates the signature using your credentials
//   4. You process the message and reply via the adapter's context
//
// The adapter handles all the auth, signature validation, and message routing.
// Without it, you'd be implementing OAuth, JWT validation, and connector
// protocols from scratch.
//
// SETUP STEPS (you need to do these manually):
// 1. Go to https://portal.azure.com → Create "Azure Bot" resource
// 2. Under Configuration → set Messaging Endpoint to your ngrok URL + /api/messages
//    e.g. https://abc123.ngrok.io/api/messages
// 3. Under Channels → Add "Microsoft Teams"
// 4. Copy the App ID + generate a Password → put in .env
// 5. Create a Teams App manifest (see manifest.json template below)
// 6. Sideload the manifest in Teams Admin Center or upload as custom app
// =============================================================================

import {
  ActivityHandler,
  TurnContext,
  BotFrameworkAdapter,
} from "botbuilder";
import { buildGraph } from "../nodes/graph";

// Build the LangGraph once at module load (stateless, reusable)
const graph = buildGraph();

export class ScrumBot extends ActivityHandler {
  constructor() {
    super();

    // ==========================================================================
    // onMessage — fires for every message sent to the bot in Teams
    // ==========================================================================
    // HOW THE FLOW WORKS:
    // 1. User types "PROJ-42 is done" in Teams chat with the bot
    // 2. Teams sends an Activity to our /api/messages endpoint
    // 3. BotFrameworkAdapter routes it here
    // 4. We extract the message text + user info
    // 5. Feed it into the LangGraph pipeline
    // 6. Send the reply back through the Teams conversation
    // ==========================================================================

    this.onMessage(async (context: TurnContext, next) => {
      const text = context.activity.text?.trim();

      // Ignore empty messages, @mention-only pings, etc.
      if (!text) {
        await next();
        return;
      }

      // Strip the bot @mention if present (Teams includes it in the text)
      // WHY: In group chats, Teams sends "@ScrumBot PROJ-42 is done"
      // We need just "PROJ-42 is done" for classification
      const cleanedText = removeBotMention(text, context);

      console.log(
        `📩 Message from ${context.activity.from.name}: "${cleanedText}"`
      );

      // Show typing indicator while processing
      // WHY: LLM calls take 1-3 seconds. Without typing indicator,
      // the user thinks the bot is broken.
      await context.sendActivity({ type: "typing" });

      try {
        // Run the full LangGraph pipeline
        const result = await graph.invoke({
          raw_message: cleanedText,
          user_id: context.activity.from.id,
          user_name: context.activity.from.name || "Unknown",
          conversation_id: context.activity.conversation.id,
        });

        // Send the reply back to Teams
        const reply = result.reply_message || "Something went wrong. Try again?";
        await context.sendActivity(reply);
      } catch (err: any) {
        console.error("Graph execution failed:", err);
        await context.sendActivity(
          `❌ Something went wrong: ${err.message}. Try again or rephrase?`
        );
      }

      await next();
    });

    // ==========================================================================
    // onMembersAdded — fires when bot is added to a chat/channel
    // ==========================================================================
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

/**
 * Remove the @bot mention from the message text.
 * Teams includes `<at>BotName</at>` in the raw text for group chats.
 */
function removeBotMention(text: string, context: TurnContext): string {
  // Remove any <at>...</at> XML tags
  let cleaned = text.replace(/<at>.*?<\/at>/gi, "").trim();

  // Also remove the bot's name if it appears at the start without tags
  const botName = context.activity.recipient.name;
  if (botName && cleaned.toLowerCase().startsWith(botName.toLowerCase())) {
    cleaned = cleaned.substring(botName.length).trim();
  }

  return cleaned || text; // fallback to original if cleaning emptied it
}
