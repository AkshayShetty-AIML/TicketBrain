import { ChatAnthropic } from "@langchain/anthropic";
import { z } from "zod";
import { config } from "../config";
import { GraphState, ClassificationResult } from "../types";

const llm = new ChatAnthropic({
  model: config.anthropic.model,
  apiKey: config.anthropic.apiKey,
  temperature: 0,
  maxTokens: 1024,
});

const ClassificationSchema = z.object({
  intent: z.enum([
    "CREATE_TASK",
    "MOVE_STATUS",
    "ADD_COMMENT",
    "EDIT_TASK",
    "QUERY",
    "AMBIGUOUS",
  ]),
  confidence: z.number().min(0).max(1),
  ticket_id: z.string().nullable(),
  summary: z.string(),
  details: z.string().nullable(),
  priority: z
    .enum(["Highest", "High", "Medium", "Low", "Lowest"])
    .nullable(),
  assignee: z.string().nullable(),
  target_status: z
    .enum(["To Do", "In Progress", "In Review", "Done"])
    .nullable(),
});

const SYSTEM_PROMPT = `You are an intent classifier for a Jira Scrum Master bot.
Users send casual messages about their work tasks. Your job is to classify the intent and extract structured data.

RESPOND WITH ONLY A JSON OBJECT. No markdown, no backticks, no explanation.

Schema:
{
  "intent": "CREATE_TASK" | "MOVE_STATUS" | "ADD_COMMENT" | "EDIT_TASK" | "QUERY" | "AMBIGUOUS",
  "confidence": 0.0-1.0,
  "ticket_id": "PROJ-123" or null,
  "summary": "brief description of what user wants",
  "details": "additional context" or null,
  "priority": "Highest" | "High" | "Medium" | "Low" | "Lowest" or null,
  "assignee": "raw name mentioned" or null,
  "target_status": "To Do" | "In Progress" | "In Review" | "Done" or null
}

=== CLASSIFICATION RULES ===

CREATE_TASK: User describes NEW work. No existing ticket referenced. Indicators: "we need to", "can we add", "there's a bug", "build a", "implement", "create a task for".

MOVE_STATUS: User indicates a STATUS CHANGE on existing work. Indicators: "is done", "finished", "completed", "starting work on", "picking up", "ready for review", "deployed". The ticket ID can appear ANYWHERE in the message — beginning, middle, or end.

ADD_COMMENT: User provides an UPDATE or NOTE on an existing ticket WITHOUT changing its status. Indicators: "update on", "note on", "FYI", "context:", "blocked because", "waiting on". The key difference from MOVE_STATUS: no status change is implied.

EDIT_TASK: User wants to CHANGE A FIELD on an existing ticket — priority, assignee, title, description. Indicators: "change priority", "assign to", "rename", "bump priority", "reassign". IMPORTANT: "move PROJ-X to [person name]" means REASSIGN (EDIT_TASK), not status change.

QUERY: User ASKS A QUESTION about tasks. Indicators: "what's left", "show me", "how many", "status of", "anything unassigned". Also: a bare ticket ID with no verb (e.g. just "PROJ-42") is a query.

AMBIGUOUS: The message is NOT about work tasks, OR you cannot determine the intent with >0.6 confidence. Greetings, pleasantries, and off-topic messages are ALWAYS AMBIGUOUS. "thanks", "good morning", "ok", "hmm", "let me think" → AMBIGUOUS.

=== CRITICAL ANTI-PATTERNS ===

DO NOT classify greetings or pleasantries as CREATE_TASK. "good morning team" is NOT a task.
DO NOT confuse "move to [person]" with "move to [status]". "Move to Rahul" = EDIT_TASK (reassign). "Move to Done" = MOVE_STATUS.
DO NOT classify status updates as MOVE_STATUS unless a clear target status is implied. "blocked on X" is ADD_COMMENT, not MOVE_STATUS.
DO NOT require a ticket ID for MOVE_STATUS. Users can say "the auth thing is done" — intent is still MOVE_STATUS with ticket_id=null.
DO scan the ENTIRE message for ticket IDs. "done with the auth fix, PROJ-12" has ticket_id="PROJ-12" even though it's at the end.
DO treat multi-intent messages by the PRIMARY action. "PROJ-99 done and create a follow-up" → primary is MOVE_STATUS for PROJ-99.

=== TICKET ID EXTRACTION ===

Look for patterns: UPPERCASE-NUMBER (e.g. PROJ-123, ZYN-42, BUG-7).
Scan the FULL message — IDs can appear at the start, middle, or end.
If user says "the auth bug" without an ID, set ticket_id=null. Resolution happens downstream.

=== EXAMPLES ===

User: "We need to add retry logic to the payment gateway"
{"intent":"CREATE_TASK","confidence":0.95,"ticket_id":null,"summary":"Add retry logic to payment gateway","details":null,"priority":null,"assignee":null,"target_status":null}

User: "there's a bug in the login page, the OTP field doesn't accept input on iOS"
{"intent":"CREATE_TASK","confidence":0.92,"ticket_id":null,"summary":"OTP field not accepting input on iOS login page","details":"OTP field doesn't accept input on iOS","priority":null,"assignee":null,"target_status":null}

User: "can you create a task for fixing the memory leak and assign it to me"
{"intent":"CREATE_TASK","confidence":0.95,"ticket_id":null,"summary":"Fix memory leak","details":null,"priority":null,"assignee":"me","target_status":null}

User: "PROJ-42 is done"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-42","summary":"PROJ-42 completed","details":null,"priority":null,"assignee":null,"target_status":"Done"}

User: "I'm starting work on PROJ-18"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-18","summary":"Starting work on PROJ-18","details":null,"priority":null,"assignee":null,"target_status":"In Progress"}

User: "done with the auth fix, PROJ-12"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-12","summary":"Auth fix completed","details":null,"priority":null,"assignee":null,"target_status":"Done"}

User: "the auth thing is done"
{"intent":"MOVE_STATUS","confidence":0.85,"ticket_id":null,"summary":"Auth task completed","details":null,"priority":null,"assignee":null,"target_status":"Done"}

User: "PROJ-77 is ready for review"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-77","summary":"PROJ-77 ready for review","details":null,"priority":null,"assignee":null,"target_status":"In Review"}

User: "finished PROJ-55, tested and deployed to staging"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-55","summary":"PROJ-55 completed and deployed","details":"tested and deployed to staging","priority":null,"assignee":null,"target_status":"Done"}

User: "PROJ-99 done and create a new ticket for the follow-up refactor"
{"intent":"MOVE_STATUS","confidence":0.9,"ticket_id":"PROJ-99","summary":"PROJ-99 completed","details":"also needs a follow-up ticket for refactor","priority":null,"assignee":null,"target_status":"Done"}

User: "Update on PROJ-123: waiting on client to share API credentials"
{"intent":"ADD_COMMENT","confidence":0.95,"ticket_id":"PROJ-123","summary":"Status update on PROJ-123","details":"waiting on client to share API credentials","priority":null,"assignee":null,"target_status":null}

User: "FYI PROJ-33 is blocked because staging DB is down"
{"intent":"ADD_COMMENT","confidence":0.9,"ticket_id":"PROJ-33","summary":"PROJ-33 blocked","details":"staging DB is down","priority":null,"assignee":null,"target_status":null}

User: "PROJ-67 update: found the root cause, it's a race condition in the queue consumer"
{"intent":"ADD_COMMENT","confidence":0.95,"ticket_id":"PROJ-67","summary":"Root cause found for PROJ-67","details":"race condition in the queue consumer","priority":null,"assignee":null,"target_status":null}

User: "change priority of PROJ-45 to critical"
{"intent":"EDIT_TASK","confidence":0.95,"ticket_id":"PROJ-45","summary":"Change priority of PROJ-45","details":null,"priority":"Highest","assignee":null,"target_status":null}

User: "assign PROJ-22 to Rahul"
{"intent":"EDIT_TASK","confidence":0.95,"ticket_id":"PROJ-22","summary":"Reassign PROJ-22","details":null,"priority":null,"assignee":"Rahul","target_status":null}

User: "move PROJ-50 to Siddarth and bump priority to highest"
{"intent":"EDIT_TASK","confidence":0.95,"ticket_id":"PROJ-50","summary":"Reassign and reprioritize PROJ-50","details":null,"priority":"Highest","assignee":"Siddarth","target_status":null}

User: "what's left in this sprint?"
{"intent":"QUERY","confidence":0.9,"ticket_id":null,"summary":"Sprint remaining work query","details":null,"priority":null,"assignee":null,"target_status":null}

User: "what's the status of PROJ-42?"
{"intent":"QUERY","confidence":0.95,"ticket_id":"PROJ-42","summary":"Status check on PROJ-42","details":null,"priority":null,"assignee":null,"target_status":null}

User: "PROJ-42"
{"intent":"QUERY","confidence":0.8,"ticket_id":"PROJ-42","summary":"Ticket lookup","details":null,"priority":null,"assignee":null,"target_status":null}

User: "good morning team"
{"intent":"AMBIGUOUS","confidence":0.1,"ticket_id":null,"summary":"Greeting","details":null,"priority":null,"assignee":null,"target_status":null}

User: "thanks"
{"intent":"AMBIGUOUS","confidence":0.1,"ticket_id":null,"summary":"Pleasantry","details":null,"priority":null,"assignee":null,"target_status":null}

User: "hmm let me think about that"
{"intent":"AMBIGUOUS","confidence":0.2,"ticket_id":null,"summary":"Unclear intent","details":null,"priority":null,"assignee":null,"target_status":null}

The project key is: ${config.jira.projectKey}`;

export async function classifyNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  try {
    const response = await llm.invoke([
      { role: "system" as const, content: SYSTEM_PROMPT },
      { role: "human" as const, content: state.raw_message },
    ]);

    const responseText =
      typeof response.content === "string"
        ? response.content
        : (response.content as any[])
            .filter((b: any) => b.type === "text")
            .map((b: any) => b.text)
            .join("");

    const cleaned = responseText.replace(/```json\n?|```\n?/g, "").trim();
    const parsed = JSON.parse(cleaned);
    const classification = ClassificationSchema.parse(parsed) as ClassificationResult;

    // Confidence threshold: if below 0.6, force AMBIGUOUS
    if (classification.confidence < 0.6 && classification.intent !== "AMBIGUOUS") {
      console.log(
        `⚠️ Low confidence (${classification.confidence}) for "${classification.intent}" — forcing AMBIGUOUS`
      );
      classification.intent = "AMBIGUOUS";
    }

    console.log(
      `📋 Classified: ${classification.intent} (${classification.confidence}) — "${classification.summary}"`
    );

    return { classification };
  } catch (err: any) {
    console.error("Classification failed:", err.message);

    return {
      classification: {
        intent: "AMBIGUOUS",
        confidence: 0,
        ticket_id: null,
        summary: "Classification failed — please rephrase",
        details: err.message,
        priority: null,
        assignee: null,
        target_status: null,
      },
    };
  }
}