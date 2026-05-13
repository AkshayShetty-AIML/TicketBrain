// =============================================================================
// nodes/resolve.ts — Fuzzy Ticket Resolution
// =============================================================================
// WHEN THIS RUNS:
// Only when the classifier returned an intent that needs a ticket
// (MOVE_STATUS, ADD_COMMENT, EDIT_TASK) but ticket_id is null.
// If ticket_id is already set, this node is a no-op passthrough.
//
// HOW IT RESOLVES:
// 1. Extract keywords from the classifier's summary
// 2. Search Jira with JQL text match
// 3. If exactly 1 result → auto-resolve
// 4. If 2-5 results → ask user to pick
// 5. If 0 results → ask user for ticket ID
// =============================================================================

import { GraphState } from "../types";
import { searchIssues } from "../tools/jira";
import { config } from "../config";

// Intents that require a ticket ID to execute
const NEEDS_TICKET: string[] = ["MOVE_STATUS", "ADD_COMMENT", "EDIT_TASK"];

export async function resolveNode(
  state: GraphState
): Promise<Partial<GraphState>> {
  const c = state.classification;

  // If no classification or intent doesn't need a ticket, pass through
  if (!c || !NEEDS_TICKET.includes(c.intent)) {
    return {};
  }

  // If ticket ID already extracted by classifier, pass through
  if (c.ticket_id) {
    return { resolved_ticket_id: c.ticket_id };
  }

  // No ticket ID — try to resolve from summary keywords
  const keywords = extractKeywords(c.summary);

  if (keywords.length === 0) {
    return {
      jira_response: {
        success: false,
        action: c.intent,
        ticket_key: null,
        ticket_url: null,
        message:
          "I couldn't figure out which ticket you mean. Can you include the ticket ID? (e.g. PROJ-42)",
      },
      // Setting jira_response here will make the graph skip the action node
      // and go straight to respond. We handle this in the router.
    };
  }

  // Build JQL: search by text match in summary
  // WHY summary ~: Jira's text search operator (~) does fuzzy matching
  // on the summary field. "auth bug" will match "Fix auth bug in login"
  const textQuery = keywords.join(" ");
  const jql = `project = ${config.jira.projectKey} AND summary ~ "${textQuery}" ORDER BY updated DESC`;

  console.log(`🔍 Resolving ticket — JQL: ${jql}`);

  const results = await searchIssues(jql, 5);

  if (results.length === 0) {
    // Try broader search: individual keywords with OR
    const broadJql = `project = ${config.jira.projectKey} AND (${keywords
      .map((k) => `summary ~ "${k}"`)
      .join(" OR ")}) ORDER BY updated DESC`;

    console.log(`🔍 Broad search — JQL: ${broadJql}`);
    const broadResults = await searchIssues(broadJql, 5);

    if (broadResults.length === 0) {
      return {
        jira_response: {
          success: false,
          action: c.intent,
          ticket_key: null,
          ticket_url: null,
          message: `Couldn't find a ticket matching "${textQuery}". Can you provide the ticket ID?`,
        },
      };
    }

    return handleResults(broadResults, c.intent, state);
  }

  return handleResults(results, c.intent, state);
}

function handleResults(
  results: Array<{
    key: string;
    summary: string;
    status: string;
    priority: string;
    assignee: string;
  }>,
  intent: string,
  state: GraphState
): Partial<GraphState> {
  if (results.length === 1) {
    // Exact match — auto-resolve
    console.log(`✅ Auto-resolved to ${results[0].key}: ${results[0].summary}`);
    return { resolved_ticket_id: results[0].key };
  }

  // Multiple matches — ask user to pick
  const options = results
    .map(
      (r) =>
        `• ${r.key}: ${r.summary} [${r.status}] (${r.assignee})`
    )
    .join("\n");

  return {
    jira_response: {
      success: false,
      action: intent as any,
      ticket_key: null,
      ticket_url: null,
      message: `I found ${results.length} tickets that could match. Which one?\n\n${options}\n\nReply with the ticket ID (e.g. ${results[0].key})`,
    },
  };
}

// =============================================================================
// Keyword extraction
// =============================================================================
// WHY NOT JUST USE THE FULL SUMMARY:
// The classifier's summary might be "Auth task completed" — searching Jira
// for that exact phrase won't match "Implement OAuth2 authentication".
// We strip common filler words and search with the meaningful terms.
// =============================================================================

const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "need", "must",
  "to", "of", "in", "for", "on", "with", "at", "by", "from", "into",
  "that", "this", "it", "its", "and", "or", "but", "not", "no",
  "task", "ticket", "issue", "bug", "feature", "work", "thing",
  "done", "finished", "completed", "started", "starting", "update",
  "updated", "status", "change", "changed", "move", "moved",
  "please", "can", "you", "me", "my", "our", "we", "i",
]);

function extractKeywords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ") // strip punctuation
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .slice(0, 4); // max 4 keywords to keep JQL focused
}