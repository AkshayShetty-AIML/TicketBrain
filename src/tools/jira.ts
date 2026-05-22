import { config } from "../config";
import { JiraActionResult, JiraTransition, Priority } from "../types";

const getAuthHeader = () =>
  `Basic ${Buffer.from(`${config.jira.email}:${config.jira.apiToken}`).toString("base64")}`;

const baseHeaders = () => ({
  Authorization: getAuthHeader(),
  "Content-Type": "application/json",
  Accept: "application/json",
});

function formatJiraError(err: any, action: string): string {
  const msg = err.message || String(err);

  if (msg.includes("401") || msg.includes("Unauthorized")) {
    return `Authentication failed. Check your JIRA_EMAIL and JIRA_API_TOKEN in .env`;
  }
  if (msg.includes("403") || msg.includes("Forbidden")) {
    return `Permission denied. Your Jira account may not have access to this project or action.`;
  }
  if (msg.includes("404") || msg.includes("not found") || msg.includes("does not exist")) {
    return `Ticket not found. Double-check the ticket ID.`;
  }
  if (msg.includes("400") || msg.includes("Bad Request")) {
    try {
      const parsed = JSON.parse(msg);
      const errors = parsed.errors || parsed.errorMessages || [];
      if (Array.isArray(errors) && errors.length > 0) {
        return `Jira rejected the request: ${errors.join(", ")}`;
      }
      if (typeof errors === "object") {
        return `Jira rejected the request: ${Object.values(errors).join(", ")}`;
      }
    } catch {}
    return `Jira rejected the request. The field values might be invalid.`;
  }
  if (msg.includes("ECONNREFUSED") || msg.includes("ETIMEDOUT") || msg.includes("ENOTFOUND")) {
    return `Can't reach Jira. Check your JIRA_HOST and network connection.`;
  }

  return `${action} failed: ${msg}`;
}

// =============================================================================
// CREATE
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

    if (params.priority) {
      fields.priority = { name: params.priority };
    }

    if (params.assigneeAccountId) {
      fields.assignee = { accountId: params.assigneeAccountId };
    }

    const response = await fetch(`${config.jira.host}/rest/api/3/issue`, {
      method: "POST",
      headers: baseHeaders(),
      body: JSON.stringify({ fields }),
    });

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as any;
      throw new Error(
        errData.errorMessages?.join(", ") ||
          JSON.stringify(errData.errors) ||
          `HTTP ${response.status}`
      );
    }

    const data = (await response.json()) as any;

    return {
      success: true,
      action: "CREATE_TASK",
      ticket_key: data.key,
      ticket_url: `${config.jira.host}/browse/${data.key}`,
      message: `Created ${data.key}: ${params.summary}`,
    };
  } catch (err: any) {
    return {
      success: false,
      action: "CREATE_TASK",
      ticket_key: null,
      ticket_url: null,
      message: formatJiraError(err, "Create issue"),
    };
  }
}

// =============================================================================
// TRANSITION
// =============================================================================

export async function getAvailableTransitions(
  issueKey: string
): Promise<JiraTransition[]> {
  try {
    const response = await fetch(
      `${config.jira.host}/rest/api/3/issue/${issueKey}/transitions`,
      { method: "GET", headers: baseHeaders() }
    );

    if (!response.ok) return [];

    const data = (await response.json()) as any;
    return (data.transitions || []).map((t: any) => ({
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
    const transitions = await getAvailableTransitions(params.issueKey);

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

    const response = await fetch(
      `${config.jira.host}/rest/api/3/issue/${params.issueKey}/transitions`,
      {
        method: "POST",
        headers: baseHeaders(),
        body: JSON.stringify({ transition: { id: match.id } }),
      }
    );

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as any;
      throw new Error(
        errData.errorMessages?.join(", ") || `HTTP ${response.status}`
      );
    }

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
      message: formatJiraError(err, "Transition issue"),
    };
  }
}

// =============================================================================
// COMMENT
// =============================================================================

export async function addComment(params: {
  issueKey: string;
  body: string;
}): Promise<JiraActionResult> {
  try {
    const response = await fetch(
      `${config.jira.host}/rest/api/3/issue/${params.issueKey}/comment`,
      {
        method: "POST",
        headers: baseHeaders(),
        body: JSON.stringify({
          body: {
            type: "doc",
            version: 1,
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: params.body }],
              },
            ],
          },
        }),
      }
    );

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as any;
      throw new Error(
        errData.errorMessages?.join(", ") || `HTTP ${response.status}`
      );
    }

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
      message: formatJiraError(err, "Add comment"),
    };
  }
}

// =============================================================================
// EDIT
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

    const response = await fetch(
      `${config.jira.host}/rest/api/3/issue/${params.issueKey}`,
      {
        method: "PUT",
        headers: baseHeaders(),
        body: JSON.stringify({ fields }),
      }
    );

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as any;
      throw new Error(
        errData.errorMessages?.join(", ") ||
          JSON.stringify(errData.errors) ||
          `HTTP ${response.status}`
      );
    }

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
      message: formatJiraError(err, "Edit issue"),
    };
  }
}

// =============================================================================
// SEARCH
// =============================================================================

export async function searchIssues(jql: string, maxResults = 10) {
  try {
    const fields = ["summary", "status", "priority", "assignee", "created"];
    const fieldParams = fields.map((f) => `fields=${f}`).join("&");
    const url = `${config.jira.host}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&${fieldParams}`;

    console.log(`🔍 Jira API call: ${url.substring(0, 200)}`);

    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: getAuthHeader(), Accept: "application/json" },
    });

    console.log(`🔍 Jira response status: ${response.status}`);

    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as any;
      const errMsg = errData.errorMessages?.join(", ") || `HTTP ${response.status}`;
      console.error(`🔍 Jira error: ${errMsg}`);
      throw new Error(errMsg);
    }

    const data = (await response.json()) as any;
    console.log(`🔍 Raw response:`, JSON.stringify(data).substring(0, 500));
    console.log(`🔍 Jira returned ${data.issues?.length || 0} issues`);

    return (data.issues || []).map((issue: any) => ({
      key: issue.key,
      summary: issue.fields?.summary,
      status: issue.fields?.status?.name,
      priority: issue.fields?.priority?.name,
      assignee: issue.fields?.assignee?.displayName || "Unassigned",
    }));
  } catch (err: any) {
    console.error("Jira search failed:", formatJiraError(err, "Search"));
    return [];
  }
}
