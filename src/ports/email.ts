import type { EmailMessage } from '../domain/types.js';

/** Abstract outbound email API. */
export interface EmailPort {
  send(message: EmailMessage): Promise<void>;
}
