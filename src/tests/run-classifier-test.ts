// =============================================================================
// tests/run-classifier-test.ts — Runs all test cases against the classifier
// =============================================================================
// RUN WITH: npx ts-node src/tests/run-classifier-test.ts
//
// WHY THIS EXISTS:
// Every time you tweak the classification prompt, run this. It gives you
// a scorecard: overall accuracy, per-intent accuracy, and every failure
// with the expected vs actual output so you know exactly what to fix.
// =============================================================================

import { classifyNode } from "../nodes/classify";
import { CLASSIFIER_TEST_CASES, TestCase } from "./classifier-cases";
import { GraphState } from "../types";

// Color helpers for terminal output
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

interface TestResult {
  case: TestCase;
  actual_intent: string;
  actual_ticket_id: string | null;
  actual_target_status: string | null;
  intent_pass: boolean;
  ticket_pass: boolean;
  status_pass: boolean;
  all_pass: boolean;
}

async function runTests() {
  console.log("\n🧪 CLASSIFIER TEST SUITE");
  console.log("=".repeat(70));
  console.log(`Running ${CLASSIFIER_TEST_CASES.length} test cases...\n`);

  const results: TestResult[] = [];
  let passed = 0;
  let failed = 0;

  for (let i = 0; i < CLASSIFIER_TEST_CASES.length; i++) {
    const tc = CLASSIFIER_TEST_CASES[i];

    // Build a minimal GraphState to feed the classifier
    const mockState: GraphState = {
      raw_message: tc.message,
      user_id: "test-user",
      user_name: "Test User",
      conversation_id: "test-conv",
      classification: null,
      resolved_ticket_id: null,
      resolved_assignee: null,
      available_transitions: null,
      jira_response: null,
      reply_message: null,
      error: null,
    };

    try {
      const output = await classifyNode(mockState);
      const c = output.classification!;

      const intent_pass = c.intent === tc.expected_intent;
      const ticket_pass = c.ticket_id === tc.expected_ticket_id;
      const status_pass =
        tc.expected_target_status === null
          ? true // don't check if we don't care
          : c.target_status === tc.expected_target_status;

      const all_pass = intent_pass && ticket_pass && status_pass;

      if (all_pass) {
        passed++;
        console.log(
          `${GREEN}✓${RESET} [${i + 1}/${CLASSIFIER_TEST_CASES.length}] "${tc.message.substring(0, 50)}..." → ${c.intent} ${DIM}(${c.confidence})${RESET}`
        );
      } else {
        failed++;
        console.log(
          `${RED}✗${RESET} [${i + 1}/${CLASSIFIER_TEST_CASES.length}] "${tc.message.substring(0, 50)}..."`
        );
        if (!intent_pass) {
          console.log(
            `    ${RED}Intent: expected ${tc.expected_intent}, got ${c.intent}${RESET}`
          );
        }
        if (!ticket_pass) {
          console.log(
            `    ${RED}Ticket: expected ${tc.expected_ticket_id}, got ${c.ticket_id}${RESET}`
          );
        }
        if (!status_pass) {
          console.log(
            `    ${RED}Status: expected ${tc.expected_target_status}, got ${c.target_status}${RESET}`
          );
        }
        console.log(`    ${DIM}Note: ${tc.notes}${RESET}`);
      }

      results.push({
        case: tc,
        actual_intent: c.intent,
        actual_ticket_id: c.ticket_id,
        actual_target_status: c.target_status,
        intent_pass,
        ticket_pass,
        status_pass,
        all_pass,
      });
    } catch (err: any) {
      failed++;
      console.log(
        `${RED}✗${RESET} [${i + 1}/${CLASSIFIER_TEST_CASES.length}] "${tc.message.substring(0, 50)}..." → ERROR: ${err.message}`
      );
      results.push({
        case: tc,
        actual_intent: "ERROR",
        actual_ticket_id: null,
        actual_target_status: null,
        intent_pass: false,
        ticket_pass: false,
        status_pass: false,
        all_pass: false,
      });
    }

    // Small delay to avoid rate limiting
    await new Promise((r) => setTimeout(r, 500));
  }

  // ===================== SUMMARY =====================
  console.log("\n" + "=".repeat(70));
  console.log("📊 RESULTS\n");

  const total = CLASSIFIER_TEST_CASES.length;
  const pct = ((passed / total) * 100).toFixed(1);
  const color = passed === total ? GREEN : passed / total > 0.8 ? YELLOW : RED;
  console.log(`${color}Overall: ${passed}/${total} passed (${pct}%)${RESET}\n`);

  // Per-intent breakdown
  const intents = ["CREATE_TASK", "MOVE_STATUS", "ADD_COMMENT", "EDIT_TASK", "QUERY", "AMBIGUOUS"];

  for (const intent of intents) {
    const intentCases = results.filter((r) => r.case.expected_intent === intent);
    const intentPassed = intentCases.filter((r) => r.intent_pass).length;
    const intentTotal = intentCases.length;
    const iPct =
      intentTotal > 0 ? ((intentPassed / intentTotal) * 100).toFixed(0) : "N/A";
    const iColor = intentPassed === intentTotal ? GREEN : RED;
    console.log(
      `  ${iColor}${intent.padEnd(15)} ${intentPassed}/${intentTotal} (${iPct}%)${RESET}`
    );
  }

  // List all failures for easy debugging
  const failures = results.filter((r) => !r.all_pass);
  if (failures.length > 0) {
    console.log(`\n${RED}── FAILURES ──${RESET}\n`);
    for (const f of failures) {
      console.log(`  Message:  "${f.case.message}"`);
      console.log(`  Expected: ${f.case.expected_intent} | ticket=${f.case.expected_ticket_id} | status=${f.case.expected_target_status}`);
      console.log(`  Got:      ${f.actual_intent} | ticket=${f.actual_ticket_id} | status=${f.actual_target_status}`);
      console.log(`  Note:     ${f.case.notes}`);
      console.log();
    }
  }

  console.log("=".repeat(70));
  console.log(
    `\n💡 Target: ${GREEN}90%+ overall, 85%+ per intent${RESET}`
  );
  console.log(
    `   If below target, add failing messages as few-shot examples in classify.ts\n`
  );
}

runTests().catch(console.error);