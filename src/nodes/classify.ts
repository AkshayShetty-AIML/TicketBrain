// =============================================================================
// nodes/classify.ts — Intent Classification + Entity Extraction
// =============================================================================
// WHY THIS IS THE MOST IMPORTANT NODE:
// Everything downstream depends on this node getting it right. A misclassified
// intent means the wrong Jira action runs. A missed ticket ID means we can't
// find the issue.
//
// HOW IT WORKS:
// 1. Takes the raw Teams message
// 2. Sends it to Claude with a structured output prompt
// 3. Validates the JSON response with Zod
// 4. Returns ClassificationResult as part of graph state
//
// WHY CLAUDE OVER A FINE-TUNED CLASSIFIER:
// - You don't have training data yet (Phase 1)
// - Claude handles edge cases and ambiguity naturally
// - Structured output via system prompt is reliable for this schema size
// - You can fine-tune a smaller model later when you have labeled data from logs
// =============================================================================

import { ChatAnthropic } from "@langchain/anthropic";
import { z } from "zod";
import { config } from "../config";
import { GraphState, ClassificationResult } from "../types";

const llm = new ChatAnthropic({
  model: config.anthropic.model,
  apiKey: config.anthropic.apiKey,
  temperature: 0, // WHY 0: Classification needs determinism, not creativity
  maxTokens: 1024,
});

// =============================================================================
// Zod Schema — validates LLM output before we trust it
// =============================================================================
// WHY ZOD:
// LLMs can hallucinate field names, return wrong types, or omit required fields.
// Zod catches all of this at parse time. If validation fails, we classify as
// AMBIGUOUS rather than executing a wrong action.
// =============================================================================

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

// =============================================================================
// System Prompt — the classification instructions
// =============================================================================
// WHY FEW-SHOT EXAMPLES:
// LLMs perform significantly better on classification when given examples.
// These examples also encode edge cases:
//   - "I'm starting on X" → MOVE_STATUS (not CREATE_TASK)
//   - "Update on PROJ-123: ..." → ADD_COMMENT (not EDIT_TASK)
//   - "Change priority of X" → EDIT_TASK (not MOVE_STATUS)
// =============================================================================

const SYSTEM_PROMPT = `You are an intent classifier for a Jira Scrum Master bot. 
Users send casual messages about their work tasks. Your job is to classify the intent 
and extract structured data.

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

CLASSIFICATION RULES:
- CREATE_TASK: User describes new work that needs to be done. No existing ticket referenced.
- MOVE_STATUS: User indicates starting, completing, or changing the stage of existing work.
- ADD_COMMENT: User provides an update, note, or status report on an existing ticket.
- EDIT_TASK: User wants to change a field (priority, assignee, title, description) on an existing ticket.
- QUERY: User asks a question about tasks, sprint status, or workload.
- AMBIGUOUS: You can't determine the intent with >0.6 confidence.

TICKET ID EXTRACTION:
- Look for patterns like PROJ-123, PROJECT-45, or any UPPERCASE-NUMBER pattern.
- If user says "the auth bug" without an ID, set ticket_id to null (resolution happens later).

EXAMPLES:

User: "We need to add retry logic to the payment gateway"
{"intent":"CREATE_TASK","confidence":0.95,"ticket_id":null,"summary":"Add retry logic to payment gateway","details":null,"priority":null,"assignee":null,"target_status":null}

User: "I'm starting work on PROJ-42"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-42","summary":"Starting work on PROJ-42","details":null,"priority":null,"assignee":null,"target_status":"In Progress"}

User: "PROJ-78 is done, tested and deployed"
{"intent":"MOVE_STATUS","confidence":0.95,"ticket_id":"PROJ-78","summary":"PROJ-78 completed","details":"tested and deployed","priority":null,"assignee":null,"target_status":"Done"}

User: "Update on PROJ-123: waiting on client to share API credentials"
{"intent":"ADD_COMMENT","confidence":0.95,"ticket_id":"PROJ-123","summary":"Status update on PROJ-123","details":"waiting on client to share API credentials","priority":null,"assignee":null,"target_status":null}

User: "Change priority of PROJ-45 to critical and assign to Rahul"
{"intent":"EDIT_TASK","confidence":0.95,"ticket_id":"PROJ-45","summary":"Update priority and assignee for PROJ-45","details":null,"priority":"Highest","assignee":"Rahul","target_status":null}

User: "What's left in this sprint?"
{"intent":"QUERY","confidence":0.9,"ticket_id":null,"summary":"Sprint remaining work query","details":null,"priority":null,"assignee":null,"target_status":null}

User: "hmm let me think about that"
{"intent":"AMBIGUOUS","confidence":0.3,"ticket_id":null,"summary":"Unclear intent","details":null,"priority":null,"assignee":null,"target_status":null}

The project key is: ${config.jira.projectKey}`;

// =============================================================================
// The classify node function
// =============================================================================

export async function classifyNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  try {
    const response = await llm.invoke([
      { role: "system" as const, content: SYSTEM_PROMPT },
      { role: "human" as const, content: state.raw_message },
    ]);

    // Extract text content from the response
    const responseText =
      typeof response.content === "string"
        ? response.content
        : (response.content as any[])
            .filter((b: any) => b.type === "text")
            .map((b: any) => b.text)
            .join("");

    // Clean up any markdown fencing the LLM might add despite instructions
    const cleaned = responseText.replace(/```json\n?|```\n?/g, "").trim();

    // Parse and validate with Zod
    const parsed = JSON.parse(cleaned);
    const classification = ClassificationSchema.parse(
      parsed
    ) as ClassificationResult;

    console.log(
      `📋 Classified: ${classification.intent} (${classification.confidence}) — "${classification.summary}"`
    );

    return { classification };
  } catch (err: any) {
    console.error("Classification failed:", err.message);

    // WHY we default to AMBIGUOUS on failure:
    // Better to ask the user to clarify than to execute the wrong action.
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
