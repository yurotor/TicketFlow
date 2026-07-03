import type { Ticket } from '../domain/types.js';

/**
 * Board access (Jira in production). Pull model: the engine asks for the next
 * ticket to process (e.g. from a filtered queue/board column) rather than
 * being handed a ticket id. Returns null when there is nothing to process.
 */
export interface TicketBoardPort {
  getNextTicket(): Promise<Ticket | null>;
}
