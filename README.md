# 🤖 Scrum Bot — AI Scrum Master (Phase 1)

**Natural language → Jira actions via Teams chat, powered by LangGraph + Claude.**

Type "we need retry logic for payments" in Teams → bot creates a properly titled Jira ticket.
Type "PROJ-42 is done" → bot transitions the ticket to Done.

---

## Architecture

```
Teams Message
    ↓
Express Server (/api/messages)
    ↓
Bot Framework Adapter (auth + routing)
    ↓
LangGraph State Machine
    ├── classify    →  Claude classifies intent + extracts entities
    ├── router      →  conditional edge by intent
    ├── action node →  calls Jira REST API (create/move/comment/edit/query)
    └── respond     →  formats reply → sends back to Teams
```

## Project Structure

```
scrum-bot/
├── src/
│   ├── index.ts              # Express server + Bot Framework adapter
│   ├── config/
│   │   └── index.ts          # Env loader + user mapping table
│   ├── types/
│   │   └── index.ts          # Shared types (GraphState, intents, etc.)
│   ├── nodes/
│   │   ├── classify.ts       # LLM intent classifier (Claude)
│   │   ├── actions.ts        # One function per intent (create/move/comment/edit/query)
│   │   ├── respond.ts        # Format reply for Teams
│   │   └── graph.ts          # LangGraph state machine definition
│   └── tools/
│       ├── jira.ts           # Jira REST API wrapper (jira.js)
│       └── teamsBot.ts       # Teams ActivityHandler
├── manifest/
│   └── manifest.json         # Teams app manifest (sideload into Teams)
├── .env.example              # Environment variables template
├── package.json
└── tsconfig.json
```

## Setup (Step by Step)

### 1. Prerequisites

- Node.js 18+
- An Atlassian Jira Cloud instance
- Microsoft 365 account with Teams
- Azure subscription (free tier works)
- ngrok (for local development)

### 2. Install Dependencies

```bash
cd scrum-bot
npm install
```

### 3. Configure Jira

a) Go to https://id.atlassian.com/manage-profile/security/api-tokens
b) Create a new API token
c) Note your Jira host (e.g. `https://zynthora.atlassian.net`)
d) Note your project key (e.g. `ZYN`)

### 4. Configure Azure Bot

a) Go to https://portal.azure.com
b) Create resource → search "Azure Bot"
c) Fill in:
   - Bot handle: `scrum-bot`
   - Pricing: F0 (free)
   - Microsoft App ID: Create new
d) After creation, go to Configuration:
   - Copy the Microsoft App ID
   - Go to "Manage Password" → create a new client secret
e) Go to Channels → add Microsoft Teams

### 5. Environment Variables

```bash
cp .env.example .env
# Fill in all values from steps 3-4
```

### 6. Run Locally

```bash
# Terminal 1: Start the bot
npm run dev

# Terminal 2: Start ngrok tunnel
ngrok http 3978
```

Copy the ngrok HTTPS URL (e.g. `https://abc123.ngrok-free.app`)

### 7. Wire Up the Endpoint

Go to Azure Portal → your Bot → Configuration →
Set Messaging Endpoint to: `https://abc123.ngrok-free.app/api/messages`

### 8. Install in Teams

a) Edit `manifest/manifest.json`:
   - Replace `YOUR_APP_ID_GUID_HERE` with a new GUID
   - Replace `YOUR_MICROSOFT_APP_ID_HERE` with your Azure Bot App ID
b) Add two 32x32 and 192x192 PNG icons to the manifest folder
c) Zip the manifest folder contents
d) In Teams → Apps → Manage your apps → Upload a custom app → select the zip

### 9. Test Without Teams (Faster)

```bash
# Use the /test endpoint to bypass Teams entirely:
curl -X POST http://localhost:3978/test \
  -H "Content-Type: application/json" \
  -d '{"message": "we need to add retry logic to the payment gateway"}'
```

---

## How It Works — Node by Node

### 1. Classify (`nodes/classify.ts`)
- Receives raw message: `"PROJ-42 is done, tested and deployed"`
- Sends to Claude with few-shot classification prompt
- Returns structured JSON: `{ intent: "MOVE_STATUS", ticket_id: "PROJ-42", target_status: "Done" }`
- Validates output with Zod — falls back to AMBIGUOUS on parse failure

### 2. Router (`nodes/graph.ts` → `routeByIntent`)
- Reads `classification.intent`
- Routes to the correct action node via LangGraph conditional edge
- No LLM call — pure logic branching

### 3. Action Nodes (`nodes/actions.ts`)
- **createTaskNode**: Uses Claude to refine a casual message into a proper Jira title + description, then calls `createIssue()`
- **moveStatusNode**: Fetches available transitions, finds the matching one, executes it
- **addCommentNode**: Adds comment with attribution to the existing ticket
- **editTaskNode**: Updates specified fields (priority, assignee, etc.)
- **queryNode**: Builds JQL from the question, fetches results, summarizes with Claude

### 4. Respond (`nodes/respond.ts`)
- Takes the `JiraActionResult` from any action node
- Formats it with emoji + ticket link for Teams readability
- Returns the final `reply_message`

---

## What Phase 1 Gets You

- ✅ Bot responds in Teams DMs and group chats
- ✅ Creates Jira tasks with AI-generated titles
- ✅ Moves tickets between statuses
- ✅ Adds comments to existing tickets
- ✅ Edits ticket fields (priority, assignee)
- ✅ Queries sprint status

## What's Coming in Phase 2-5

- 🔲 Confirmation previews before executing (Adaptive Cards)
- 🔲 Multi-turn context (Redis: "move *it* to done")
- 🔲 Fuzzy ticket resolution ("the auth bug" → PROJ-42)
- 🔲 Daily standup summaries (cron → Teams channel)
- 🔲 Multi-user mapping (self-service /register command)
