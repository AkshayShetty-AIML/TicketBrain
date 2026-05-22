import { createIssue } from "./jira";
import { resolveAssignee } from "../config";
import { ParsedTask } from "./fileParser";
import { JiraActionResult } from "../types";

export interface BatchResult {
  total: number;
  success: number;
  failed: number;
  results: Array<{
    task: string;
    result: JiraActionResult;
  }>;
}

export async function batchCreateTasks(tasks: ParsedTask[]): Promise<BatchResult> {
  const results: BatchResult = {
    total: tasks.length,
    success: 0,
    failed: 0,
    results: [],
  };

  for (const task of tasks) {
    const assigneeMapping = task.assignee
      ? resolveAssignee(task.assignee)
      : null;

    const result = await createIssue({
      summary: task.summary,
      description: task.description,
      priority: task.priority as any,
      assigneeAccountId: assigneeMapping?.jira_account_id,
      issueType: task.issueType,
    });

    if (result.success) {
      results.success++;
    } else {
      results.failed++;
    }

    results.results.push({ task: task.summary, result });

    await new Promise((r) => setTimeout(r, 300));
  }

  return results;
}

export function formatBatchResult(result: BatchResult): string {
  const lines: string[] = [];

  lines.push(`📦 Batch create: ${result.success}/${result.total} tasks created`);

  if (result.failed > 0) {
    lines.push(`⚠️ ${result.failed} failed`);
  }

  lines.push("");

  for (const r of result.results) {
    if (r.result.success) {
      lines.push(`✅ ${r.result.ticket_key}: ${r.task}`);
    } else {
      lines.push(`❌ ${r.task} — ${r.result.message}`);
    }
  }

  return lines.join("\n");
}
