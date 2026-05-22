import { config } from "../config";

async function testRaw() {
  const auth = Buffer.from(
    `${config.jira.email}:${config.jira.apiToken}`
  ).toString("base64");

  const headers = {
    Authorization: `Basic ${auth}`,
    Accept: "application/json",
  };

  const jql = `project = ${config.jira.projectKey} ORDER BY updated DESC`;

  // Test: fields as comma-separated string
  console.log("\n--- Test 1: fields as string ---");
  try {
    const params = new URLSearchParams({
      jql,
      maxResults: "3",
      fields: "summary,status,priority,assignee",
    });
    const url = `${config.jira.host}/rest/api/3/search/jql?${params}`;
    const res = await fetch(url, { method: "GET", headers });
    console.log(`Status: ${res.status}`);
    const data = await res.json();
    console.log(JSON.stringify(data, null, 2).substring(0, 800));
  } catch (e: any) {
    console.log(`Failed: ${e.message}`);
  }

  // Test: fields as repeated params
  console.log("\n--- Test 2: fields as repeated params ---");
  try {
    const url = `${config.jira.host}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=3&fields=summary&fields=status&fields=priority&fields=assignee`;
    const res = await fetch(url, { method: "GET", headers });
    console.log(`Status: ${res.status}`);
    const data = await res.json();
    console.log(JSON.stringify(data, null, 2).substring(0, 800));
  } catch (e: any) {
    console.log(`Failed: ${e.message}`);
  }

  // Test: no fields param at all (get everything)
  console.log("\n--- Test 3: no fields param ---");
  try {
    const url = `${config.jira.host}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=1`;
    const res = await fetch(url, { method: "GET", headers });
    console.log(`Status: ${res.status}`);
    const data = await res.json();
    console.log(JSON.stringify(data, null, 2).substring(0, 1200));
  } catch (e: any) {
    console.log(`Failed: ${e.message}`);
  }
}

testRaw();