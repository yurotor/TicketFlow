import type {
  ChangeSet,
  DecisionRecord,
  Enrichment,
  Spec,
  TaskItem,
  Ticket,
} from '../domain/types.js';

export interface EnrichmentInput {
  ticket: Ticket;
  spec: Spec;
  decisions: DecisionRecord[];
  tasks: TaskItem[];
  changeSet: ChangeSet;
}

/**
 * Produces the reviewer-facing enrichment for one changeset: decision list,
 * AI suggestions, graph view, reasoned summary and narrated video.
 * The real implementation already exists elsewhere; this engine ships a mock.
 */
export interface EnrichmentPort {
  enrich(input: EnrichmentInput): Promise<Enrichment>;
}
