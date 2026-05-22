import { searchIssues } from "../tools/jira";
import { config } from "../config";

async function testJira() {
  console.log(`\n🔌 Testing Jira connection to ${config.jira.host}...`);
  console.log(`   Project: ${config.jira.projectKey}`);
  console.log(`   Email: ${config.jira.email}\n`);

  try {
    const issues = await searchIssues(
      `project = ${config.jira.projectKey} ORDER BY updated DESC`,
      5
    );

    if (issues.length === 0) {
      console.log("⚠️ Connected but no issues found. Is the project key correct?");
    } else {
      console.log(`✅ Connected! Found ${issues.length} issues:\n`);
      for (const issue of issues) {
        console.log(`   ${issue.key}: ${issue.summary} [${issue.status}] (${issue.assignee})`);
      }
    }
  } catch (err: any) {
    console.error(`❌ Failed: ${err.message}`);
  }
}

testJira();