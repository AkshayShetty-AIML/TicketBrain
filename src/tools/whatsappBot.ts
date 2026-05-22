import { Request, Response } from "express";
import twilio from "twilio";
import { config, USER_MAPPINGS } from "../config";
import { buildGraph, buildExecutionGraph } from "../nodes/graph";
import {
  hasPendingAction,
  consumePendingAction,
  isConfirmation,
  isCancellation,
} from "../nodes/confirm";

const graph = buildGraph();
const executionGraph = buildExecutionGraph();

const twilioClient = twilio(config.twilio.accountSid, config.twilio.authToken);

async function sendWhatsAppReply(to: string, message: string) {
  console.log(`📤 Sending WhatsApp reply to ${to}: "${message.substring(0, 100)}..."`);
  try {
    const result = await twilioClient.messages.create({
      body: message,
      from: config.twilio.whatsappNumber,
      to: to,
    });
    console.log(`✅ Message sent: SID=${result.sid}`);
  } catch (err: any) {
    console.error(`❌ Failed to send WhatsApp reply:`, err.message);
    console.error(`   Status: ${err.status}, Code: ${err.code}`);
  }
}

function getDisplayName(from: string): string {
  const mapping = USER_MAPPINGS.find((u) => u.teams_id === from);
  return mapping?.teams_name || from.replace("whatsapp:", "");
}

export async function whatsappWebhook(req: Request, res: Response) {
  const body = req.body.Body?.trim();
  const from = req.body.From;

  if (!body || !from) {
    res.status(200).send("");
    return;
  }

  console.log(`📩 WhatsApp from ${from}: "${body}"`);

  // Respond to Twilio immediately so it doesn't timeout
  res.status(200).send("");

  try {
    const conversationId = from;
    const userName = getDisplayName(from);

    if (hasPendingAction(conversationId)) {
      if (isConfirmation(body)) {
        const pendingState = consumePendingAction(conversationId)!;
        pendingState.jira_response = null;

        console.log(`✅ User confirmed — executing ${pendingState.classification?.intent}`);
        const result = await executionGraph.invoke(pendingState);
        await sendWhatsAppReply(from, result.reply_message || "Done!");
        return;
      } else if (isCancellation(body)) {
        consumePendingAction(conversationId);
        await sendWhatsAppReply(from, "❌ Cancelled. What else can I help with?");
        return;
      } else {
        consumePendingAction(conversationId);
      }
    }

    const result = await graph.invoke({
      raw_message: body,
      user_id: from,
      user_name: userName,
      conversation_id: conversationId,
    });

    const reply = result.reply_message || "Something went wrong. Try again?";
    await sendWhatsAppReply(from, reply);
  } catch (err: any) {
    console.error("Graph execution failed:", err);
    await sendWhatsAppReply(from, `❌ Something went wrong: ${err.message}`);
  }
}