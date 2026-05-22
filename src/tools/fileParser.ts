import * as XLSX from "xlsx";

export interface ParsedTask {
  summary: string;
  description?: string;
  priority?: string;
  assignee?: string;
  issueType?: string;
}

/**
 * Parse an Excel or CSV buffer into a list of tasks.
 *
 * Supports flexible column names:
 *   summary/title/task/name → summary
 *   description/details/desc → description
 *   priority → priority
 *   assignee/assigned/owner → assignee
 *   type/issue type → issueType
 *
 * If no recognized columns found, treats the first column as summary.
 */
export function parseTaskFile(buffer: Buffer, filename: string): ParsedTask[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("Empty file — no sheets found");

  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet);

  if (rows.length === 0) throw new Error("No data rows found in the file");

  const columnMap = buildColumnMap(Object.keys(rows[0]));

  if (!columnMap.summary) {
    const firstCol = Object.keys(rows[0])[0];
    if (firstCol) {
      columnMap.summary = firstCol;
    } else {
      throw new Error("Couldn't find a task title/summary column");
    }
  }

  const tasks: ParsedTask[] = [];

  for (const row of rows) {
    const summary = String(row[columnMap.summary] || "").trim();
    if (!summary) continue;

    const task: ParsedTask = { summary };

    if (columnMap.description && row[columnMap.description]) {
      task.description = String(row[columnMap.description]).trim();
    }
    if (columnMap.priority && row[columnMap.priority]) {
      task.priority = normalizePriority(String(row[columnMap.priority]).trim());
    }
    if (columnMap.assignee && row[columnMap.assignee]) {
      task.assignee = String(row[columnMap.assignee]).trim();
    }
    if (columnMap.issueType && row[columnMap.issueType]) {
      task.issueType = String(row[columnMap.issueType]).trim();
    }

    tasks.push(task);
  }

  return tasks;
}

interface ColumnMapping {
  summary: string | null;
  description: string | null;
  priority: string | null;
  assignee: string | null;
  issueType: string | null;
}

function buildColumnMap(headers: string[]): ColumnMapping {
  const map: ColumnMapping = {
    summary: null,
    description: null,
    priority: null,
    assignee: null,
    issueType: null,
  };

  for (const header of headers) {
    const h = header.toLowerCase().trim();

    if (!map.summary && ["summary", "title", "task", "name", "task name", "task title"].includes(h)) {
      map.summary = header;
    }
    if (!map.description && ["description", "details", "desc", "notes", "detail"].includes(h)) {
      map.description = header;
    }
    if (!map.priority && ["priority", "prio", "urgency", "importance"].includes(h)) {
      map.priority = header;
    }
    if (!map.assignee && ["assignee", "assigned", "owner", "assigned to", "person"].includes(h)) {
      map.assignee = header;
    }
    if (!map.issueType && ["type", "issue type", "issuetype", "task type"].includes(h)) {
      map.issueType = header;
    }
  }

  return map;
}

function normalizePriority(raw: string): string {
  const r = raw.toLowerCase();
  if (["highest", "critical", "urgent", "p0", "p1"].includes(r)) return "Highest";
  if (["high", "important", "p2"].includes(r)) return "High";
  if (["medium", "normal", "moderate", "p3"].includes(r)) return "Medium";
  if (["low", "minor", "p4"].includes(r)) return "Low";
  if (["lowest", "trivial", "p5"].includes(r)) return "Lowest";
  return "Medium";
}
