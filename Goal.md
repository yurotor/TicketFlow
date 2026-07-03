Goal
Create an engine that gets a ticket from a board (Jira), clones/updates the relevant repos (Azure DevOps), anaylses it, build a spec, breaks down into tasks,
writes the code (including unit tests), tests it (given that it has the tools to run tests in repo's language, otherwise just let the CI run them),
enriches the changeset (decision list, AI suggestions, graph view, summary of changes with reasonings and a video with voice narration - 
all of this is to make it easy on reviewers), then creates a PR (or multiples PRs if more than one repo was touched), send an email to the reviewers.

Given
- Ticket with id, titile, descriptions and comments + metadata
- Access to clone repos into a local folder and all tools to read/write etc
- Knowledge Base - derived from the repos, containing architecture, data flows, service map and more (if it has any value for our engine, otherwise we can ignore it)
- Access to an LLM (AWS Bedrock), we will be using Claude Opus 4.8 for starters
- Access to a local DB for state management
- Tools to build and run tests in all relevant frameworks

Flow
- Read ticket and apply the "grill-me" skill to analyze it against the repos
- Auto accept the recommended answer on each grilling question by leaving a trail of the unaccepted alterntives to allow reviewers to manually revert the flow to any point
  and restart the flow from there
- Use the "write-a-prd" skill to write a spec and save it to the DB (no github)
- Break it down to tasks using the "prd-to-issues" and save to DB (no github)
- Write the code using the "tdd" skill if access to tooling in repo's language exists, if not, just write the code and the unit tests and let the CI do it
- Enrich the upcoming PR with decision list, AI suggestions, graph view, summary of changes with reasonings and a video with voice narration (this part is already implemented so just mock it)
- Create the PR/PRs
- Send email to reviewers (use an abstract API)

Notes
- All access to external resources should be abstracted (repos, KB, DB, LLM, build & run tools)
- Access to all of the resources are not available from this machine so we will use mocks and fake data
- Add unit tests to test the engine inputs->outputs
- Use sqlite for tests but make sure it is easily replacable with postgress
- Parametrize whatever makes sense and use default values
- Make the whole engine easily portable as a module (so that I can migrate it into the real dev env)
- Write it in typescript
- Make the decision regarding Knowledge Base - does it add value, or the repose are enough, if it does, what should it include 
  (we pre-process it so we need another artifact besides the engine to pre-run on the repos, document what it should include and why)
