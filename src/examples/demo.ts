/**
 * Runnable demo over the fully mocked world: `npm run demo`.
 * Processes the sample ticket end-to-end, then reverts one decision to an
 * alternative and re-runs the flow from that point.
 */
import {
  fakeKb,
  fakeRepos,
  fakeTicket,
  InMemoryRepoHost,
  MockEmailService,
  MockEnrichmentService,
  MockKnowledgeBase,
  MockTicketBoard,
  MockToolchain,
  ScriptedLlmClient,
  SqliteStateStore,
  TicketFlowEngine,
} from '../index.js';

const email = new MockEmailService();
const engine = new TicketFlowEngine(
  {
    tickets: new MockTicketBoard([fakeTicket()]),
    repos: new InMemoryRepoHost(fakeRepos()),
    llm: new ScriptedLlmClient(),
    state: new SqliteStateStore(), // pass a file path to persist
    toolchain: new MockToolchain(),
    enrichment: new MockEnrichmentService(),
    email,
    kb: new MockKnowledgeBase(fakeKb()),
  },
  {},
  { log: (stage, message) => console.log(`  [${stage}] ${message}`) },
);

console.log('=== Run 1: full flow ===');
const first = (await engine.run())!;

console.log('\nDecision trail:');
for (const d of first.decisions) {
  const accepted = d.options.find((o) => o.id === d.acceptedOptionId)!;
  console.log(`  ${d.seq}. ${d.question}`);
  console.log(`     → ${accepted.answer} (${d.acceptedBy}; ${d.options.length - 1} alternative(s) kept)`);
}

console.log('\nPull requests:');
for (const pr of first.pullRequests) console.log(`  ${pr.repoName}: ${pr.url}`);

console.log('\nEmail sent:');
console.log(`  to: ${email.sent[0]!.to.join(', ')}`);
console.log(`  subject: ${email.sent[0]!.subject}`);

console.log('\n=== Run 2: revert decision seq 2 to its alternative and restart from there ===');
const target = first.decisions.find((d) => d.seq === 2)!;
const alternative = target.options.find((o) => o.id !== target.acceptedOptionId)!;
const second = await engine.resumeFromDecision({
  runId: first.runId,
  decisionId: target.id,
  optionId: alternative.id,
});

console.log(`\nReverted "${target.question}" to: ${alternative.answer}`);
console.log(`New run ${second.runId} (parent ${first.runId}) opened ${second.pullRequests.length} PR(s).`);
