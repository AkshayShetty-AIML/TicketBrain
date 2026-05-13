// =============================================================================
// types/index.ts — Shared type definitions for the entire bot
// =============================================================================
// WHY THIS FILE MATTERS:
// LangGraph is a state machine. Every node receives the full state object,
// does its work, and returns a partial update. These types define that state.
// Getting this right upfront saves you from refactoring every node later.
// =============================================================================

/**
 * All possible intents the classifier can produce.
 *
 * WHY these specific intents:
 * - CREATE_TASK: "We need to add retry logic to payments" → new Jira issue
 * - MOVE_STATUS: "Started working on the auth bug" → transition issue
 * - ADD_COMMENT: "Update on PROJ-123: blocked on credentials" → add comment
 * - EDIT_TASK: "Change priority of PROJ-45 to critical" → update fields
 * - QUERY: "What's in my sprint?" → read-only fetch + summarize
 * - AMBIGUOUS: Classifier isn't confident → ask user to clarify
 */
export type Intent =
  | "CREATE_TASK"
  | "MOVE_STATUS"
  | "ADD_COMMENT"
  | "EDIT_TASK"
  | "QUERY"
  | "AMBIGUOUS";

/**
 * Jira priority levels mapped to Jira's internal IDs.
 * Your Jira instance may use different IDs — check via:
 *   GET /rest/api/3/priority
 */
export type Priority = "Highest" | "High" | "Medium" | "Low" | "Lowest";

/**
 * Standard Jira board statuses.
 * WHY: Jira transitions are ID-based, not name-based. But we classify
 * by name first, then resolve to transition IDs at execution time.
 * Your board may have different column names — adjust accordingly.
 */
export type JiraStatus = "To Do" | "In Progress" | "In Review" | "Done";

/**
 * Structured output from the intent classifier node.
 * The LLM returns this as JSON — we validate with Zod before using.
 */
export interface ClassificationResult {
  intent: Intent;
  confidence: number; // 0-1, used to decide if we need confirmation
  ticket_id: string | null; // e.g. "PROJ-123" if mentioned
  summary: string; // brief description of what user wants
  details: string | null; // additional context extracted
  priority: Priority | null; // if user mentioned urgency
  assignee: string | null; // raw name/alias from message
  target_status: JiraStatus | null; // for MOVE_STATUS intent
}

/**
 * The full graph state object.
 *
 * HOW LANGGRAPH USES THIS:
 * 1. Teams webhook creates initial state with raw_message + user_id
 * 2. Each node reads what it needs, returns partial updates
 * 3. LangGraph merges updates into state before passing to next node
 *
 * Example flow:
 *   classify_node reads raw_message → returns { classification }
 *   router_node reads classification.intent → routes to correct action node
 *   create_task_node reads classification → returns { jira_response }
 *   respond_node reads jira_response → returns { reply_message }
 */
export interface GraphState {
  // --- Input (set by webhook handler) ---
  raw_message: string; // the exact text the user sent in Teams
  user_id: string; // Teams user ID (mapped to Jira user later)
  user_name: string; // display name for friendly replies
  conversation_id: string; // Teams conversation ref for replying

  // --- Classification (set by classify node) ---
  classification: ClassificationResult | null;

  // --- Resolution (set by resolve node) ---
  resolved_ticket_id: string | null; // confirmed Jira issue key
  resolved_assignee: string | null; // mapped to Jira account ID
  available_transitions: JiraTransition[] | null; // for MOVE_STATUS

  // --- Execution (set by action nodes) ---
  jira_response: JiraActionResult | null;

  // --- Output (set by respond node) ---
  reply_message: string | null;

  // --- Error handling ---
  error: string | null;
}

/**
 * Jira transition object — fetched from /rest/api/3/issue/{key}/transitions
 * WHY: You can't just set status="Done". Jira requires you to call a specific
 * transition by ID. Each issue may have different available transitions based
 * on its current status and your workflow configuration.
 */
export interface JiraTransition {
  id: string;
  name: string;
  to: {
    name: string;
  };
}

/**
 * Standardized result from any Jira action.
 * Every action node (create, move, comment, edit) returns this shape
 * so the respond node can format a reply without caring which action ran.
 */
export interface JiraActionResult {
  success: boolean;
  action: Intent;
  ticket_key: string | null; // e.g. "PROJ-123"
  ticket_url: string | null; // e.g. "https://your-domain.atlassian.net/browse/PROJ-123"
  message: string; // human-readable result description
}

/**
 * Teams user → Jira user mapping.
 * WHY: When someone says "assign to Rahul", you need to resolve that
 * to a Jira accountId. This mapping lives in config initially,
 * later can move to Redis/DB.
 */
export interface UserMapping {
  teams_id: string;
  teams_name: string;
  jira_account_id: string;
  jira_display_name: string;
  aliases: string[]; // ["rahul", "rahul s", "RS"] for fuzzy matching
}
