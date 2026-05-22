import { config } from "../config";

async function test() {
  const auth = Buffer.from(
    `${config.jira.email}:${config.jira.apiToken}`
  ).toString("base64");

  const headers = {
    Authorization: `Basic ${auth}`,
    Accept: "application/json",
  };

  // Test 1: Get specific issue directly (not via search)
  console.log("\n--- Test 1: GET issue ST-22 directly ---");
  const url1 = `${config.jira.host}/rest/api/3/issue/ST-22`;
  const res1 = await fetch(url1, { method: "GET", headers });
  console.log(`Status: ${res1.status}`);
  const data1 = await res1.json();
  console.log(JSON.stringify(data1).substring(0, 500));

  // Test 2: List all projects (confirm auth works)
  console.log("\n--- Test 2: List projects ---");
  const url2 = `${config.jira.host}/rest/api/3/project`;
  const res2 = await fetch(url2, { method: "GET", headers });
  console.log(`Status: ${res2.status}`);
  const data2 = await res2.json() as any[];
  console.log(`Projects found: ${data2.length}`);
  for (const p of data2.slice(0, 5)) {
    console.log(`  ${p.key}: ${p.name}`);
  }

  // Test 3: Get myself (check who the token authenticates as)
  console.log("\n--- Test 3: Who am I? ---");
  const url3 = `${config.jira.host}/rest/api/3/myself`;
  const res3 = await fetch(url3, { method: "GET", headers });
  console.log(`Status: ${res3.status}`);
  const data3 = await res3.json() as any;
  console.log(`  Name: ${data3.displayName}`);
  console.log(`  Email: ${data3.emailAddress}`);
  console.log(`  AccountId: ${data3.accountId}`);

  // Test 4: Search with POST instead of GET
  console.log("\n--- Test 4: POST to /search/jql ---");
  const url4 = `${config.jira.host}/rest/api/3/search/jql`;
  const res4 = await fetch(url4, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      jql: "project = ST ORDER BY updated DESC",
      maxResults: 3,
      fields: ["summary", "status"],
    }),
  });
  console.log(`Status: ${res4.status}`);
  const data4 = await res4.json();
  console.log(JSON.stringify(data4).substring(0, 500));
}

test();