import type { Enrichment } from '../../domain/types.js';
import type { EnrichmentInput, EnrichmentPort } from '../../ports/enrichment.js';

/**
 * Deterministic stand-in for the (already implemented, external) enrichment
 * service: decision list, AI suggestions, graph view, reasoned summary and a
 * narrated video walkthrough.
 */
export class MockEnrichmentService implements EnrichmentPort {
  async enrich(input: EnrichmentInput): Promise<Enrichment> {
    const { ticket, decisions, changeSet } = input;
    const files = changeSet.changes.map((c) => c.path);
    return {
      repoName: changeSet.repoName,
      decisionList: decisions.map((d) => ({
        question: d.question,
        accepted: d.options.find((o) => o.id === d.acceptedOptionId)?.answer ?? '',
        alternatives: d.options.filter((o) => o.id !== d.acceptedOptionId).map((o) => o.answer),
      })),
      aiSuggestions: [
        `Verify error handling paths in ${changeSet.repoName} match the accepted decisions.`,
        'Check the new tests cover the acceptance criteria of every task in this PR.',
      ],
      graphView: [
        'graph TD',
        `  T[${ticket.id}] --> R[${changeSet.repoName}]`,
        ...files.map((f, i) => `  R --> F${i}[${f.replace(/[[\]]/g, '')}]`),
      ].join('\n'),
      summary:
        `This PR implements "${ticket.title}" in ${changeSet.repoName}: ` +
        `${changeSet.changes.length} file change(s) across ${changeSet.commits.length} commit(s), ` +
        `test strategy '${changeSet.testStrategy}'. Changes follow the accepted decision trail ` +
        `(${decisions.length} decisions) so reviewers can trace every choice to its reasoning.`,
      video: {
        url: `https://videos.ticketflow.local/${ticket.id}/${changeSet.repoName}.mp4`,
        narrationScript:
          `Walkthrough of the ${changeSet.repoName} changes for ${ticket.id}: ` +
          `we cover the modified files (${files.slice(0, 5).join(', ')}), why each change was made, ` +
          'and how the tests prove the new behavior.',
        durationSeconds: 90,
      },
    };
  }
}
