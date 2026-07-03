import type { EmailMessage } from '../../domain/types.js';
import type { EmailPort } from '../../ports/email.js';

/** Records outbound mail instead of sending it. */
export class MockEmailService implements EmailPort {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push(message);
  }
}
