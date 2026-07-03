import type { Ticket } from '../../domain/types.js';
import type { TicketBoardPort } from '../../ports/tickets.js';

/** In-memory Jira stand-in: a FIFO queue of tickets to process. */
export class MockTicketBoard implements TicketBoardPort {
  private readonly queue: Ticket[];

  constructor(tickets: Ticket[] = []) {
    this.queue = [...tickets];
  }

  add(ticket: Ticket): void {
    this.queue.push(ticket);
  }

  async getNextTicket(): Promise<Ticket | null> {
    return this.queue.shift() ?? null;
  }
}
