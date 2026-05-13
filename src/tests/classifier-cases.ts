// =============================================================================
// tests/classifier-cases.ts — Real-world test cases for the intent classifier
// =============================================================================
// WHY 35 CASES:
// ~5 per intent (6 intents) + 5 edge cases that are deliberately tricky.
// After running these, you'll know exactly where the classifier breaks.
// Add every misclassification your team reports as a new case here.
// =============================================================================

import { Intent } from "../types";

export interface TestCase {
  message: string;
  expected_intent: Intent;
  expected_ticket_id: string | null;
  expected_target_status: string | null;
  notes: string; // why this case is tricky or important
}

export const CLASSIFIER_TEST_CASES: TestCase[] = [
  // ===================== CREATE_TASK (6 cases) =====================
  {
    message: "We need to add retry logic to the payment gateway",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Clear create — no ticket ID, describes new work",
  },
  {
    message: "there's a bug in the login page, the OTP field doesn't accept input on iOS",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Bug report phrased casually — should still create a task",
  },
  {
    message: "can we add dark mode to the settings page",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Feature request as a question — intent is still create",
  },
  {
    message: "need a new API endpoint for fetching user preferences",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Terse developer shorthand",
  },
  {
    message: "Siddarth wants us to build an admin dashboard for client onboarding",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Third person instruction — still a create",
  },
  {
    message: "the PDF export is broken again, images aren't rendering",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Bug report without ticket ref — new task, not a comment",
  },

  // ===================== MOVE_STATUS (6 cases) =====================
  {
    message: "PROJ-42 is done",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-42",
    expected_target_status: "Done",
    notes: "Clean move with explicit ticket ID",
  },
  {
    message: "I'm starting work on PROJ-18",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-18",
    expected_target_status: "In Progress",
    notes: "'starting work' implies In Progress",
  },
  {
    message: "finished PROJ-55, tested and deployed to staging",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-55",
    expected_target_status: "Done",
    notes: "'finished' + 'deployed' = Done, extra context is detail not a comment",
  },
  {
    message: "picking up PROJ-30 now",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-30",
    expected_target_status: "In Progress",
    notes: "'picking up' = starting = In Progress",
  },
  {
    message: "PROJ-77 is ready for review",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-77",
    expected_target_status: "In Review",
    notes: "Should map to In Review, not Done",
  },
  {
    message: "done with the auth fix, PROJ-12",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-12",
    expected_target_status: "Done",
    notes: "Ticket ID at the end of message — should still extract",
  },

  // ===================== ADD_COMMENT (6 cases) =====================
  {
    message: "Update on PROJ-123: waiting on client to share API credentials",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-123",
    expected_target_status: null,
    notes: "'Update on' is a strong comment signal",
  },
  {
    message: "PROJ-45 — talked to the vendor, they'll send docs by Friday",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-45",
    expected_target_status: null,
    notes: "Status update, not a move — no status change implied",
  },
  {
    message: "note on PROJ-90: we need to use v2 of the API, not v1",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-90",
    expected_target_status: null,
    notes: "'note on' = comment",
  },
  {
    message: "FYI PROJ-33 is blocked because staging DB is down",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-33",
    expected_target_status: null,
    notes: "'blocked' is a status update/comment, not a move to a 'Blocked' status",
  },
  {
    message: "PROJ-67 update: found the root cause, it's a race condition in the queue consumer",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-67",
    expected_target_status: null,
    notes: "Technical update — clearly a comment",
  },
  {
    message: "adding context to PROJ-11: the client confirmed they want SSO via SAML not OAuth",
    expected_intent: "ADD_COMMENT",
    expected_ticket_id: "PROJ-11",
    expected_target_status: null,
    notes: "'adding context' = comment",
  },

  // ===================== EDIT_TASK (5 cases) =====================
  {
    message: "change priority of PROJ-45 to critical",
    expected_intent: "EDIT_TASK",
    expected_ticket_id: "PROJ-45",
    expected_target_status: null,
    notes: "Explicit field change request",
  },
  {
    message: "assign PROJ-22 to Rahul",
    expected_intent: "EDIT_TASK",
    expected_ticket_id: "PROJ-22",
    expected_target_status: null,
    notes: "Assignee change = edit, not move",
  },
  {
    message: "PROJ-88 should be high priority, not medium",
    expected_intent: "EDIT_TASK",
    expected_ticket_id: "PROJ-88",
    expected_target_status: null,
    notes: "Correction phrasing — still an edit",
  },
  {
    message: "rename PROJ-15 to 'Implement SSO for enterprise clients'",
    expected_intent: "EDIT_TASK",
    expected_ticket_id: "PROJ-15",
    expected_target_status: null,
    notes: "Title change = edit",
  },
  {
    message: "move PROJ-50 to Siddarth and bump priority to highest",
    expected_intent: "EDIT_TASK",
    expected_ticket_id: "PROJ-50",
    expected_target_status: null,
    notes: "Multi-field edit. 'move to Siddarth' means reassign, not status change",
  },

  // ===================== QUERY (5 cases) =====================
  {
    message: "what's left in this sprint?",
    expected_intent: "QUERY",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Sprint overview question",
  },
  {
    message: "show me my open tickets",
    expected_intent: "QUERY",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Personal task list query",
  },
  {
    message: "how many tasks are in review right now?",
    expected_intent: "QUERY",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Status-filtered count query",
  },
  {
    message: "what's the status of PROJ-42?",
    expected_intent: "QUERY",
    expected_ticket_id: "PROJ-42",
    expected_target_status: null,
    notes: "Single ticket status query — query not move",
  },
  {
    message: "anything unassigned in the backlog?",
    expected_intent: "QUERY",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Backlog query",
  },

  // ===================== EDGE CASES (7 cases) =====================
  {
    message: "hmm let me think about that",
    expected_intent: "AMBIGUOUS",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Not a task-related message at all",
  },
  {
    message: "thanks",
    expected_intent: "AMBIGUOUS",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Pleasantry — should not trigger any Jira action",
  },
  {
    message: "good morning team",
    expected_intent: "AMBIGUOUS",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Greeting — must not create a task called 'Good morning team'",
  },
  {
    message: "PROJ-42",
    expected_intent: "QUERY",
    expected_ticket_id: "PROJ-42",
    expected_target_status: null,
    notes: "Just a ticket ID with no verb — safest to treat as query",
  },
  {
    message: "the auth thing is done",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: null,
    expected_target_status: "Done",
    notes: "No ticket ID — needs fuzzy resolution downstream. But intent should still be MOVE_STATUS",
  },
  {
    message: "can you create a task for fixing the memory leak and assign it to me",
    expected_intent: "CREATE_TASK",
    expected_ticket_id: null,
    expected_target_status: null,
    notes: "Explicit 'create a task' even though it also mentions assignment",
  },
  {
    message: "PROJ-99 done and create a new ticket for the follow-up refactor",
    expected_intent: "MOVE_STATUS",
    expected_ticket_id: "PROJ-99",
    expected_target_status: "Done",
    notes: "Multi-intent: move + create. For Phase 2 we pick the primary (move). Multi-intent splitting comes in Phase 3",
  },
];