// =============================================================================
// nodes/graph.ts — LangGraph State Machine
// =============================================================================
// WHY LANGGRAPH OVER PLAIN LANGCHAIN:
// LangChain chains are sequential. Your bot isn't — it's a router:
//   classify → if CREATE → createTaskNode
//            → if MOVE   → moveStatusNode
//            → if COMMENT → addCommentNode
//            etc.
// LangGraph gives you conditional edges, which is exactly what a router needs.
// It also gives you state persistence (for multi-turn in Phase 4) and
// streaming (for real-time progress updates in Phase 5).
//
// GRAPH SHAPE:
//   START → classify → router (conditional) → [action node] → respond → END
//
// HOW CONDITIONAL EDGES WORK:
// The router function reads state.classification.intent and returns a string.
// That string must match one of the mapped node names. LangGraph then
// executes only that node before continuing to "respond".
// =============================================================================

import { StateGraph, END, Annotation } from "@langchain/langgraph";
import { GraphState } from "../types";
import { classifyNode } from "./classify";
import {
  createTaskNode,
  moveStatusNode,
  addCommentNode,
  editTaskNode,
  queryNode,
  ambiguousNode,
} from "./actions";
import { respondNode } from "./respond";

// =============================================================================
// State Definition for LangGraph
// =============================================================================
// WHY Annotation.Root:
// LangGraph needs to know the shape of your state and how to merge updates.
// Annotation.Root defines each field with a default value and a reducer.
// The reducer({ default: () => null }) means "last write wins" — if a node
// returns { classification: {...} }, it overwrites the previous value.
// =============================================================================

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
// Router function — reads intent, returns node name
// =============================================================================

function routeByIntent(
  state: GraphState
): "create_task" | "move_status" | "add_comment" | "edit_task" | "query" | "ambiguous" {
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

// =============================================================================
// Build the graph
// =============================================================================

export function buildGraph() {
  const graph = new StateGraph(GraphAnnotation)
    // --- Register all nodes ---
    .addNode("classify", classifyNode)
    .addNode("create_task", createTaskNode)
    .addNode("move_status", moveStatusNode)
    .addNode("add_comment", addCommentNode)
    .addNode("edit_task", editTaskNode)
    .addNode("query", queryNode)
    .addNode("ambiguous", ambiguousNode)
    .addNode("respond", respondNode)

    // --- Define edges ---
    // START → classify (always runs first)
    .addEdge("__start__", "classify")

    // classify → router (conditional edge based on intent)
    .addConditionalEdges("classify", routeByIntent, {
      create_task: "create_task",
      move_status: "move_status",
      add_comment: "add_comment",
      edit_task: "edit_task",
      query: "query",
      ambiguous: "ambiguous",
    })

    // All action nodes → respond (converge back to single output)
    .addEdge("create_task", "respond")
    .addEdge("move_status", "respond")
    .addEdge("add_comment", "respond")
    .addEdge("edit_task", "respond")
    .addEdge("query", "respond")
    .addEdge("ambiguous", "respond")

    // respond → END
    .addEdge("respond", END);

  // Compile the graph into a runnable
  // WHY compile(): LangGraph validates all edges and nodes at compile time.
  // If you have a typo in an edge name, it fails here, not at runtime.
  return graph.compile();
}
