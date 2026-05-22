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
import { parseTaskFile, ParsedTask } from "./fileParser";
import { batchCreateTasks, formatBatchResult } from "./batchCreate";

const graph = buildGraph();
const executionGraph = buildExecutionGraph();

const twilioClient = twilio(config.twilio.accountSid, config.twilio.authToken);

// Store pending batch creates (waiting for confirmation)
const pendingBatches = new Map<string, ParsedTask[]>();

async function sendWhatsAppReply(to: string, message: string) {
  console.log(`📤 Sending WhatsApp reply to ${to}: "${message.substring(0, 100)}..."`);
  try {
    if (message.length > 1500) {
      const chunks = splitMessage(message, 1500);
      for (const chunk of chunks) {
        await twilioClient.messages.create({
          body: chunk,
          from: config.twilio.whatsappNumber,
          to: to,
        });
        await new Promise((r) => setTimeout(r, 500));
      }
    } else {
      await twilioClient.messages.create({
        body: message,
        from: config.twilio.whatsappNumber,
        to: to,
      });
    }
    console.log(`✅ Message sent`);
  } catch (err: any) {
    console.error(`❌ Failed to send WhatsApp reply:`, err.message);
  }
}

function splitMessage(text: string, maxLen: number): string[] {
  const chunks: string[] = [];
  const lines = text.split("\n");
  let current = "";

  for (const line of lines) {
    if (current.length + line.length + 1 > maxLen) {
      chunks.push(current.trim());
      current = line;
    } else {
      current += (current ? "\n" : "") + line;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

function getDisplayName(from: string): string {
  const mapping = USER_MAPPINGS.find((u) => u.teams_id === from);
  return mapping?.teams_name || from.replace("whatsapp:", "");
}

async function downloadTwilioMedia(mediaUrl: string): Promise<Buffer> {
  const response = await fetch(mediaUrl, {
    headers: {
      Authorization: `Basic ${Buffer.from(
        `${config.twilio.accountSid}:${config.twilio.authToken}`
      ).toString("base64")}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to download file: HTTP ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function whatsappWebhook(req: Request, res: Response) {
  const body = req.body.Body?.trim() || "";
  const from = req.body.From;
  const numMedia = parseInt(req.body.NumMedia || "0", 10);

  if (!from) {
    res.status(200).send("");
    return;
  }

  // Respond to Twilio immediately
  res.status(200).send("");

  const conversationId = from;
  const userName = getDisplayName(from);

  try {
    // ============================================
    // HANDLE FILE UPLOADS
    // ============================================
    if (numMedia > 0) {
      const mediaUrl = req.body.MediaUrl0;
      const mediaType = req.body.MediaContentType0 || "";
      const filename = `upload.${
        mediaType.includes("spreadsheet") || mediaType.includes("excel")
          ? "xlsx"
          : mediaType.includes("csv")
          ? "csv"
          : "xlsx"
      }`;

      console.log(`📎 File received from ${from}: ${mediaType}`);

      const isSpreadsheet =
        mediaType.includes("spreadsheet") ||
        mediaType.includes("excel") ||
        mediaType.includes("csv") ||
        mediaType.includes("application/vnd.openxmlformats-officedocument.spreadsheetml") ||
        mediaType.includes("application/vnd.ms-excel") ||
        mediaType.includes("text/csv");

      if (!isSpreadsheet) {
        await sendWhatsAppReply(
          from,
          "📎 I can only process Excel (.xlsx) or CSV files for bulk task creation. Send me a spreadsheet with a column for task titles."
        );
        return;
      }

      try {
        const fileBuffer = await downloadTwilioMedia(mediaUrl);
        const tasks = parseTaskFile(fileBuffer, filename);

        if (tasks.length === 0) {
          await sendWhatsAppReply(
            from,
            "⚠️ No tasks found in the file. Make sure there's a column with task titles."
          );
          return;
        }

        const preview = tasks
          .slice(0, 10)
          .map(
            (t, i) =>
              `${i + 1}. ${t.summary}${t.priority ? ` [${t.priority}]` : ""}${t.assignee ? ` → ${t.assignee}` : ""}`
          )
          .join("\n");

        const moreText = tasks.length > 10 ? `\n... and ${tasks.length - 10} more` : "";

        pendingBatches.set(conversationId, tasks);

        await sendWhatsAppReply(
          from,
          `📋 Found ${tasks.length} tasks to create:\n\n${preview}${moreText}\n\n✅ Reply "yes" to create all, or ❌ "cancel" to abort.`
        );
      } catch (err: any) {
        console.error("File parsing failed:", err.message);
        await sendWhatsAppReply(
          from,
          `⚠️ Couldn't parse the file: ${err.message}. Make sure it's a valid Excel or CSV with a header row.`
        );
      }
      return;
    }

    // ============================================
    // HANDLE PENDING BATCH CONFIRMATION
    // ============================================
    if (pendingBatches.has(conversationId)) {
      if (isConfirmation(body)) {
        const tasks = pendingBatches.get(conversationId)!;
        pendingBatches.delete(conversationId);

        await sendWhatsAppReply(from, `⏳ Creating ${tasks.length} tasks... this may take a moment.`);

        const result = await batchCreateTasks(tasks);
        await sendWhatsAppReply(from, formatBatchResult(result));
        return;
      } else if (isCancellation(body)) {
        pendingBatches.delete(conversationId);
        await sendWhatsAppReply(from, "❌ Batch create cancelled.");
        return;
      } else {
        // New message — discard pending batch and fall through
        pendingBatches.delete(conversationId);
      }
    }

    // ============================================
    // HANDLE PENDING ACTION CONFIRMATION
    // ============================================
    if (!body) return;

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

    // ============================================
    // NORMAL MESSAGE FLOW
    // ============================================
    console.log(`📩 WhatsApp from ${from}: "${body}"`);

    const result = await graph.invoke({
      raw_message: body,
      user_id: from,
      user_name: userName,
      conversation_id: conversationId,
    });

    const reply = result.reply_message || "Something went wrong. Try again?";
    await sendWhatsAppReply(from, reply);
  } catch (err: any) {
    console.error("WhatsApp handler failed:", err);
    await sendWhatsAppReply(from, `❌ Something went wrong: ${err.message}`);
  }
}
