// =============================================================================
// index.ts — Application Entry Point
// =============================================================================
// WHY EXPRESS + BOT FRAMEWORK ADAPTER:
// The Bot Framework Adapter is the bridge between HTTP and the Bot Framework
// protocol. It:
//   1. Receives incoming HTTP POST at /api/messages
//   2. Validates the auth signature from Teams
//   3. Deserializes the Activity object
//   4. Passes it to your bot's onMessage handler
//   5. Serializes and sends back the response
//
// Express is the HTTP layer underneath. You could use Fastify or Koa,
// but Express is what the Bot Framework SDK examples use, and there's
// zero benefit to switching for this use case.
//
// RUNNING LOCALLY:
//   1. npm install
//   2. cp .env.example .env → fill in your credentials
//   3. npm run dev (starts ts-node)
//   4. In another terminal: ngrok http 3978
//   5. Copy ngrok URL → Azure Bot → Settings → Messaging Endpoint
//      → https://abc123.ngrok.io/api/messages
//   6. Open Teams → Chat with your bot
// =============================================================================

import express from "express";
import {
  BotFrameworkAdapter,
  TurnContext,
} from "botbuilder";
import { config } from "./config";
import { ScrumBot } from "./tools/teamsBot";
import { buildGraph, buildExecutionGraph } from "./nodes/graph";
import {
  hasPendingAction,
  consumePendingAction,
  isConfirmation,
  isCancellation,
} from "./nodes/confirm";
import { whatsappWebhook } from "./tools/whatsappBot";

// =============================================================================
// Create the Bot Framework Adapter
// =============================================================================
// WHY these specific settings:
// - appId + appPassword: Required for Teams to trust your bot
// - Without them, the adapter runs in "emulator mode" (local testing only)
// =============================================================================

const adapter = new BotFrameworkAdapter({
  appId: config.microsoft.appId,
  appPassword: config.microsoft.appPassword,
});

// Global error handler for the adapter
// WHY: Without this, unhandled errors crash the process silently.
// Bot Framework swallows errors by default — this logs them.
adapter.onTurnError = async (context: TurnContext, error: Error) => {
  console.error(`\n❌ [onTurnError] Unhandled error: ${error.message}`);
  console.error(error.stack);

  // Send a friendly error message to the user
  await context.sendActivity(
    "🔧 Sorry, something went wrong on my end. Please try again."
  );
};

// Create the bot instance
const bot = new ScrumBot();

// =============================================================================
// Express Server
// =============================================================================

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Health check endpoint
// WHY: Useful for monitoring, load balancers, and quick "is it running?" checks
app.get("/health", (_, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    bot: "scrum-bot",
  });
});

// =============================================================================
// The main endpoint — Teams sends all messages here
// =============================================================================
// WHY /api/messages:
// This is the Bot Framework convention. When you configure your bot in Azure,
// you set the "Messaging Endpoint" to https://your-domain/api/messages.
// Every message, reaction, member-added event, etc. comes through this one
// endpoint as a POST with different Activity types.
// =============================================================================

app.post("/api/messages", async (req, res) => {
  await adapter.process(req, res, (context) => bot.run(context));
});

// WhatsApp webhook — Twilio sends form-encoded POST requests
app.post("/api/whatsapp", whatsappWebhook);

// =============================================================================
// CLI test endpoint (for development without Teams)
// =============================================================================
// WHY: Setting up Teams + ngrok + Azure Bot takes time. This endpoint lets
// you test the LangGraph pipeline directly with curl:
//
//   curl -X POST http://localhost:3978/test \
//     -H "Content-Type: application/json" \
//     -d '{"message": "we need to add retry logic to the payment gateway"}'
//
// This skips Teams auth entirely and runs the graph directly.
// REMOVE THIS IN PRODUCTION.
// =============================================================================

const graph = buildGraph();
const executionGraph = buildExecutionGraph();

app.post("/test", async (req, res) => {
  const { message, conversation_id } = req.body;
  const convId = conversation_id || "test-conv";

  if (!message) {
    return res.status(400).json({ error: "Missing 'message' field" });
  }

  console.log(`🧪 Test message: "${message}"`);

  try {
    // Handle pending confirmations
    if (hasPendingAction(convId)) {
      if (isConfirmation(message)) {
        const pendingState = consumePendingAction(convId)!;
        pendingState.jira_response = null;

        const result = await executionGraph.invoke(pendingState);
        return res.json({
          status: "confirmed_and_executed",
          classification: result.classification,
          jira_response: result.jira_response,
          reply: result.reply_message,
        });
      } else if (isCancellation(message)) {
        consumePendingAction(convId);
        return res.json({
          status: "cancelled",
          reply: "❌ Cancelled.",
        });
      } else {
        consumePendingAction(convId);
        // Fall through to normal processing
      }
    }

    const result = await graph.invoke({
      raw_message: message,
      user_id: "test-user",
      user_name: "Test User",
      conversation_id: convId,
    });

    const isPending = hasPendingAction(convId);

    res.json({
      status: isPending ? "awaiting_confirmation" : "executed",
      classification: result.classification,
      jira_response: result.jira_response,
      reply: result.reply_message,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// Start the server
// =============================================================================

app.listen(config.port, () => {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║                   🤖 SCRUM BOT — Phase 1                    ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║  Server running on port ${config.port}                            ║
║                                                              ║
║  Endpoints:                                                  ║
║    POST /api/messages  — Teams Bot Framework webhook         ║
║    POST /test          — CLI testing (dev only)              ║
║    GET  /health        — Health check                        ║
║                                                              ║
║  Next steps:                                                 ║
║    1. Run: ngrok http ${config.port}                              ║
║    2. Set ngrok URL as Messaging Endpoint in Azure Bot       ║
║    3. Chat with the bot in Teams                             ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
  `);
});
