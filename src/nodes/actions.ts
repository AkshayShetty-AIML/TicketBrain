// =============================================================================
// nodes/actions.ts — Jira Action Nodes (one per intent)
// =============================================================================
// WHY SEPARATE NODES PER INTENT:
// LangGraph routes to exactly one of these based on the classified intent.
// Each node knows what fields to extract from classification and which Jira
// tool to call. Keeping them separate means:
// - Easy to test individually
// - Easy to add pre/post hooks (like confirmation in Phase 3)
// - Clear ownership: if createTask breaks, you look here
// =============================================================================

import { GraphState } from "../types";
import { resolveAssignee } from "../config";
import {
  createIssue,
  transitionIssue,
  addComment,
  editIssue,
  searchIssues,
} from "../tools/jira";
import { ChatAnthropic } from "@langchain/anthropic";
import { config } from "../config";

const llm = new ChatAnthropic({
  model: config.anthropic.model,
  apiKey: config.anthropic.apiKey,
  temperature: 0.3, // slightly creative for title generation
  maxTokens: 512,
});

// =============================================================================
// CREATE TASK NODE
// =============================================================================
// WHY AI-GENERATED TITLES:
// Users say "we need retry logic for payments" but a good Jira title is
// "[Payment Gateway] Implement retry logic with exponential backoff"
// The LLM refines the casual message into a structured, searchable title.
// =============================================================================

export async function createTaskNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  try {
    // Use LLM to generate a proper Jira title + description from the raw message
    const refinementResponse = await llm.invoke([
      {
        role: "system" as const,
        content: `You are a Jira task writer. Given a casual task description, produce a clean JSON object.
RESPOND WITH ONLY JSON. No markdown, no backticks.
{
  "title": "Concise, searchable Jira summary (under 80 chars). Use [Module] prefix if a module is obvious.",
  "description": "2-3 sentence description with acceptance criteria if inferable."
}`,
      },
      {
        role: "human" as const,
        content: `Raw message: "${state.raw_message}"\nExtracted summary: "${c.summary}"`,
      },
    ]);

    const text =
      typeof refinementResponse.content === "string"
        ? refinementResponse.content
        : (refinementResponse.content as any[])
            .filter((b: any) => b.type === "text")
            .map((b: any) => b.text)
            .join("");

    const cleaned = text.replace(/```json\n?|```\n?/g, "").trim();
    const refined = JSON.parse(cleaned);

    // Resolve assignee if mentioned
    const assigneeMapping = c.assignee
      ? resolveAssignee(c.assignee)
      : null;

    const result = await createIssue({
      summary: refined.title || c.summary,
      description: refined.description || c.details || undefined,
      priority: c.priority || undefined,
      assigneeAccountId: assigneeMapping?.jira_account_id,
    });

    return { jira_response: result };
  } catch (err: any) {
    return {
      jira_response: {
        success: false,
        action: "CREATE_TASK",
        ticket_key: null,
        ticket_url: null,
        message: `Error creating task: ${err.message}`,
      },
    };
  }
}

// =============================================================================
// MOVE STATUS NODE
// =============================================================================
// WHY TICKET ID IS CRITICAL HERE:
// Unlike CREATE, all other actions need an existing ticket. If the classifier
// extracted a ticket_id (e.g. "PROJ-42"), we use it directly. If not
// (user said "the auth bug"), we fall back to searching. In Phase 4, the
// Redis context store will remember the last-mentioned ticket.
// =============================================================================

export async function moveStatusNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  // Try to resolve ticket ID
  let ticketKey = c.ticket_id || state.resolved_ticket_id;

  if (!ticketKey) {
    // Fallback: search by summary text
    const results = await searchIssues(
      `project = ${config.jira.projectKey} AND summary ~ "${c.summary}" ORDER BY updated DESC`,
      3
    );
    if (results.length === 1) {
      ticketKey = results[0].key;
    } else if (results.length > 1) {
      // Multiple matches — can't auto-resolve, ask user
      const options = results
        .map((r: { key: string; summary: string }) => `${r.key}: ${r.summary}`)
        .join("\n");
      return {
        jira_response: {
          success: false,
          action: "MOVE_STATUS",
          ticket_key: null,
          ticket_url: null,
          message: `I found multiple matching tickets. Which one?\n${options}`,
        },
      };
    } else {
      return {
        jira_response: {
          success: false,
          action: "MOVE_STATUS",
          ticket_key: null,
          ticket_url: null,
          message: `Couldn't find a matching ticket. Can you provide the ticket ID?`,
        },
      };
    }
  }

  const targetStatus = c.target_status || "In Progress";
  const result = await transitionIssue({
    issueKey: ticketKey!,
    targetStatus,
  });

  return { jira_response: result, resolved_ticket_id: ticketKey };
}

// =============================================================================
// ADD COMMENT NODE
// =============================================================================

export async function addCommentNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  const ticketKey = c.ticket_id || state.resolved_ticket_id;

  if (!ticketKey) {
    return {
      jira_response: {
        success: false,
        action: "ADD_COMMENT",
        ticket_key: null,
        ticket_url: null,
        message: "Which ticket should I add this comment to? Please provide the ticket ID.",
      },
    };
  }

  // Use the details or the full raw message as the comment body
  const commentBody = c.details || state.raw_message;

  const result = await addComment({
    issueKey: ticketKey,
    body: `💬 [via Scrum Bot — ${state.user_name}]\n\n${commentBody}`,
  });

  return { jira_response: result };
}

// =============================================================================
// EDIT TASK NODE
// =============================================================================

export async function editTaskNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  const ticketKey = c.ticket_id || state.resolved_ticket_id;

  if (!ticketKey) {
    return {
      jira_response: {
        success: false,
        action: "EDIT_TASK",
        ticket_key: null,
        ticket_url: null,
        message: "Which ticket should I edit? Please provide the ticket ID.",
      },
    };
  }

  const assigneeMapping = c.assignee
    ? resolveAssignee(c.assignee)
    : null;

  const result = await editIssue({
    issueKey: ticketKey,
    priority: c.priority || undefined,
    assigneeAccountId: assigneeMapping?.jira_account_id,
  });

  return { jira_response: result };
}

// =============================================================================
// QUERY NODE
// =============================================================================
// WHY LLM SUMMARIZATION:
// Raw Jira search results are noisy. The LLM turns:
//   [{ key: "PROJ-1", summary: "...", status: "To Do" }, ...]
// into:
//   "You have 3 tasks in your sprint: 1 To Do, 1 In Progress, 1 In Review"
// =============================================================================

export async function queryNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification!;

  // Build a JQL query based on what the user asked
  // WHY dynamic JQL: Different queries need different filters.
  // "What's in my sprint?" → sprint filter
  // "What's assigned to me?" → assignee filter
  // "Show blocked tasks" → status filter
  let jql = `project = ${config.jira.projectKey}`;

  const msg = state.raw_message.toLowerCase();
  if (msg.includes("sprint")) {
    jql += " AND sprint in openSprints()";
  }
  if (msg.includes("my") || msg.includes("assigned to me")) {
    // In Phase 4, resolve Teams user to Jira user for proper filtering
    jql += " AND assignee = currentUser()";
  }
  if (msg.includes("blocked") || msg.includes("stuck")) {
    jql += ' AND status = "In Progress"';
  }
  jql += " ORDER BY priority DESC, updated DESC";

  const issues = await searchIssues(jql, 15);

  if (issues.length === 0) {
    return {
      jira_response: {
        success: true,
        action: "QUERY",
        ticket_key: null,
        ticket_url: null,
        message: "No matching issues found.",
      },
    };
  }

  // Summarize with LLM
  const summaryResponse = await llm.invoke([
    {
      role: "system" as const,
      content: `Summarize these Jira issues for a quick Teams chat reply. 
Be concise. Group by status. Use ticket keys. No markdown headers — just clean text with line breaks.`,
    },
    {
      role: "human" as const,
      content: `User asked: "${state.raw_message}"\n\nIssues:\n${JSON.stringify(issues, null, 2)}`,
    },
  ]);

  const summaryText =
    typeof summaryResponse.content === "string"
      ? summaryResponse.content
      : (summaryResponse.content as any[])
          .filter((b: any) => b.type === "text")
          .map((b: any) => b.text)
          .join("");

  return {
    jira_response: {
      success: true,
      action: "QUERY",
      ticket_key: null,
      ticket_url: null,
      message: summaryText,
    },
  };
}

// =============================================================================
// AMBIGUOUS NODE — Ask for clarification
// =============================================================================

export async function ambiguousNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  return {
    jira_response: {
      success: true,
      action: "AMBIGUOUS",
      ticket_key: null,
      ticket_url: null,
      message: `I'm not sure what you'd like me to do. You can:\n• Create a new task\n• Move a ticket (e.g. "PROJ-42 is done")\n• Add a comment (e.g. "Update on PROJ-42: ...")\n• Edit a ticket (e.g. "Change priority of PROJ-42 to high")\n• Ask about your sprint (e.g. "What's left in this sprint?")`,
    },
  };
}
