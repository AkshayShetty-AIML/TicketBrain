// =============================================================================
// tools/jira.ts — Jira API wrapper
// =============================================================================
// WHY DIRECT API OVER MCP FOR PHASE 1:
// MCP adds a protocol layer (JSON-RPC over stdio/HTTP) between your code and
// the API. That's great for reusability across agents, but in Phase 1 you want
// to move fast and debug easily. jira.js gives you typed methods, proper error
// messages, and zero serialization overhead. You can wrap this as MCP in Phase 5.
//
// IMPORTANT JIRA CONCEPTS:
// - Issues have a KEY (e.g. PROJ-123) and an internal ID (e.g. "10042")
// - Status changes require TRANSITIONS, not direct status writes
// - Each issue has different available transitions based on current status
// - Fields like priority and assignee use internal IDs, not display names
// =============================================================================

import { Version3Client } from "jira.js";
import { config } from "../config";
import { JiraActionResult, JiraTransition, Priority } from "../types";

// Initialize the Jira client with Basic Auth (email + API token)
const jira = new Version3Client({
  host: config.jira.host,
  authentication: {
    basic: {
      email: config.jira.email,
      apiToken: config.jira.apiToken,
    },
  },
});

// =============================================================================
// CREATE — Make a new Jira issue
// =============================================================================
// WHY the field mapping matters:
// Jira's REST API expects specific field structures. "summary" is the title,
// "description" uses Atlassian Document Format (ADF) not plain text,
// "priority" needs { name: "High" } not just "High".
// =============================================================================

export async function createIssue(params: {
  summary: string;
  description?: string;
  priority?: Priority;
  assigneeAccountId?: string;
  issueType?: string;
}): Promise<JiraActionResult> {
  try {
    const fields: Record<string, any> = {
      project: { key: config.jira.projectKey },
      summary: params.summary,
      issuetype: { name: params.issueType || "Task" },
    };

    // Jira Cloud uses ADF (Atlassian Document Format) for descriptions
    // WHY ADF: Plain text strings are rejected by Jira Cloud API v3.
    // This is the minimal valid ADF structure.
    if (params.description) {
      fields.description = {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: params.description,
              },
            ],
          },
        ],
      };
    }

    if (params.priority) {
      fields.priority = { name: params.priority };
    }

    if (params.assigneeAccountId) {
      fields.assignee = { accountId: params.assigneeAccountId };
    }

    const response = await jira.issues.createIssue({ fields });

    return {
      success: true,
      action: "CREATE_TASK",
      ticket_key: response.key,
      ticket_url: `${config.jira.host}/browse/${response.key}`,
      message: `Created ${response.key}: ${params.summary}`,
    };
  } catch (err: any) {
    return {
      success: false,
      action: "CREATE_TASK",
      ticket_key: null,
      ticket_url: null,
      message: `Failed to create issue: ${err.message || err}`,
    };
  }
}

// =============================================================================
// TRANSITION — Move an issue to a different status
// =============================================================================
// WHY this is a 2-step process:
// Step 1: Fetch available transitions for the issue (GET /transitions)
// Step 2: Execute the matching transition by ID (POST /transitions)
//
// You can't skip step 1 because:
// - Transition IDs are workflow-specific (not universal)
// - An issue in "To Do" might not have a direct path to "Done"
// - Your Jira admin may have added validators/conditions on transitions
// =============================================================================

export async function getAvailableTransitions(
  issueKey: string
): Promise<JiraTransition[]> {
  try {
    const response = await jira.issues.getTransitions({
      issueIdOrKey: issueKey,
    });
    return (response.transitions || []).map((t: any) => ({
      id: t.id,
      name: t.name,
      to: { name: t.to?.name || "Unknown" },
    }));
  } catch (err: any) {
    console.error(`Failed to fetch transitions for ${issueKey}:`, err.message);
    return [];
  }
}

export async function transitionIssue(params: {
  issueKey: string;
  targetStatus: string;
}): Promise<JiraActionResult> {
  try {
    // Step 1: Get available transitions
    const transitions = await getAvailableTransitions(params.issueKey);

    // Step 2: Find the transition that leads to the target status
    // WHY case-insensitive + includes: Jira transition names vary.
    // "Move to In Progress" vs "In Progress" vs "Start Progress"
    const match = transitions.find(
      (t) =>
        t.to.name.toLowerCase() === params.targetStatus.toLowerCase() ||
        t.name.toLowerCase().includes(params.targetStatus.toLowerCase())
    );

    if (!match) {
      const available = transitions.map((t) => t.to.name).join(", ");
      return {
        success: false,
        action: "MOVE_STATUS",
        ticket_key: params.issueKey,
        ticket_url: `${config.jira.host}/browse/${params.issueKey}`,
        message: `Can't move to "${params.targetStatus}". Available transitions: ${available}`,
      };
    }

    // Step 3: Execute the transition
    await jira.issues.doTransition({
      issueIdOrKey: params.issueKey,
      transition: { id: match.id },
    });

    return {
      success: true,
      action: "MOVE_STATUS",
      ticket_key: params.issueKey,
      ticket_url: `${config.jira.host}/browse/${params.issueKey}`,
      message: `Moved ${params.issueKey} → ${match.to.name}`,
    };
  } catch (err: any) {
    return {
      success: false,
      action: "MOVE_STATUS",
      ticket_key: params.issueKey,
      ticket_url: null,
      message: `Failed to transition ${params.issueKey}: ${err.message || err}`,
    };
  }
}

// =============================================================================
// COMMENT — Add a comment to an existing issue
// =============================================================================

export async function addComment(params: {
  issueKey: string;
  body: string;
}): Promise<JiraActionResult> {
  try {
    await jira.issueComments.addComment({
      issueIdOrKey: params.issueKey,
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: params.body }],
          },
        ],
      } as any,
    });

    return {
      success: true,
      action: "ADD_COMMENT",
      ticket_key: params.issueKey,
      ticket_url: `${config.jira.host}/browse/${params.issueKey}`,
      message: `Added comment to ${params.issueKey}`,
    };
  } catch (err: any) {
    return {
      success: false,
      action: "ADD_COMMENT",
      ticket_key: params.issueKey,
      ticket_url: null,
      message: `Failed to comment on ${params.issueKey}: ${err.message || err}`,
    };
  }
}

// =============================================================================
// EDIT — Update fields on an existing issue
// =============================================================================

export async function editIssue(params: {
  issueKey: string;
  summary?: string;
  description?: string;
  priority?: Priority;
  assigneeAccountId?: string;
}): Promise<JiraActionResult> {
  try {
    const fields: Record<string, any> = {};

    if (params.summary) fields.summary = params.summary;
    if (params.priority) fields.priority = { name: params.priority };
    if (params.assigneeAccountId) {
      fields.assignee = { accountId: params.assigneeAccountId };
    }
    if (params.description) {
      fields.description = {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: params.description }],
          },
        ],
      };
    }

    await jira.issues.editIssue({
      issueIdOrKey: params.issueKey,
      fields,
    });

    return {
      success: true,
      action: "EDIT_TASK",
      ticket_key: params.issueKey,
      ticket_url: `${config.jira.host}/browse/${params.issueKey}`,
      message: `Updated ${params.issueKey}: ${Object.keys(fields).join(", ")}`,
    };
  } catch (err: any) {
    return {
      success: false,
      action: "EDIT_TASK",
      ticket_key: params.issueKey,
      ticket_url: null,
      message: `Failed to update ${params.issueKey}: ${err.message || err}`,
    };
  }
}

// =============================================================================
// SEARCH — Find issues by JQL (used for ticket resolution + queries)
// =============================================================================
// WHY JQL: Jira Query Language is the only way to search issues.
// Common patterns:
//   - By key: "key = PROJ-123"
//   - By text: "summary ~ 'auth bug'"
//   - Current sprint: "sprint in openSprints()"
//   - Assigned to me: "assignee = currentUser()"
// =============================================================================

export async function searchIssues(jql: string, maxResults = 10) {
  try {
    const response = await jira.issueSearch.searchForIssuesUsingJql({
      jql,
      maxResults,
      fields: ["summary", "status", "priority", "assignee", "created"],
    });
    return (response.issues || []).map((issue: any) => ({
      key: issue.key,
      summary: issue.fields.summary,
      status: issue.fields.status?.name,
      priority: issue.fields.priority?.name,
      assignee: issue.fields.assignee?.displayName || "Unassigned",
    }));
  } catch (err: any) {
    console.error("Jira search failed:", err.message);
    return [];
  }
}
