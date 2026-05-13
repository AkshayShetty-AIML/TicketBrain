import { StateGraph, END, Annotation } from "@langchain/langgraph";
import { GraphState } from "../types";
import { classifyNode } from "./classify";
import { resolveNode } from "./resolve";
import {
  createTaskNode,
  moveStatusNode,
  addCommentNode,
  editTaskNode,
  queryNode,
  ambiguousNode,
} from "./actions";
import { respondNode } from "./respond";

const GraphAnnotation = Annotation.Root({
  raw_message: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  user_id: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  user_name: Annotation<string>({ reducer: (_, b) => b, default: () => "" }),
  conversation_id: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  classification: Annotation<GraphState["classification"]>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  resolved_ticket_id: Annotation<string | null>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  resolved_assignee: Annotation<string | null>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  available_transitions: Annotation<GraphState["available_transitions"]>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  jira_response: Annotation<GraphState["jira_response"]>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  reply_message: Annotation<string | null>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  error: Annotation<string | null>({
    reducer: (_, b) => b,
    default: () => null,
  }),
});

// =============================================================================
// Router: after resolve, check if we have a jira_response already
// (meaning resolve failed and wants to ask the user something)
// or if we should proceed to the action node
// =============================================================================

function routeAfterResolve(
  state: GraphState
): "create_task" | "move_status" | "add_comment" | "edit_task" | "query" | "ambiguous" | "respond" {
  // If resolve already set a jira_response (couldn't find ticket, or
  // multiple matches), skip the action node and go straight to respond
  if (state.jira_response) {
    return "respond";
  }

  const intent = state.classification?.intent || "AMBIGUOUS";

  switch (intent) {
    case "CREATE_TASK":
      return "create_task";
    case "MOVE_STATUS":
      return "move_status";
    case "ADD_COMMENT":
      return "add_comment";
    case "EDIT_TASK":
      return "edit_task";
    case "QUERY":
      return "query";
    default:
      return "ambiguous";
  }
}

export function buildGraph() {
  const graph = new StateGraph(GraphAnnotation)
    .addNode("classify", classifyNode)
    .addNode("resolve", resolveNode)
    .addNode("create_task", createTaskNode)
    .addNode("move_status", moveStatusNode)
    .addNode("add_comment", addCommentNode)
    .addNode("edit_task", editTaskNode)
    .addNode("query", queryNode)
    .addNode("ambiguous", ambiguousNode)
    .addNode("respond", respondNode)

    // START → classify → resolve → router → action → respond → END
    .addEdge("__start__", "classify")
    .addEdge("classify", "resolve")

    // After resolve: either go to action or straight to respond
    .addConditionalEdges("resolve", routeAfterResolve, {
      create_task: "create_task",
      move_status: "move_status",
      add_comment: "add_comment",
      edit_task: "edit_task",
      query: "query",
      ambiguous: "ambiguous",
      respond: "respond",
    })

    .addEdge("create_task", "respond")
    .addEdge("move_status", "respond")
    .addEdge("add_comment", "respond")
    .addEdge("edit_task", "respond")
    .addEdge("query", "respond")
    .addEdge("ambiguous", "respond")
    .addEdge("respond", END);

  return graph.compile();
}