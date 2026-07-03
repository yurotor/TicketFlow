/**
 * A small fake world: one system of three repos (two relevant to the sample
 * ticket, one not), a Jira-shaped ticket, and a KB fixture matching what the
 * build-kb pre-processor would produce.
 */
import type { Ticket } from '../../domain/types.js';
import type { FakeRepo } from './in-memory-repo-host.js';
import type { KbFixture } from './mock-kb.js';

export function fakeTicket(): Ticket {
  return {
    id: 'PAY-1234',
    title: 'Add refund support to the payments flow',
    description:
      'Customers need refunds. The payments backend must expose a refund operation, ' +
      'and the billing worker must process refund jobs asynchronously.',
    comments: [
      {
        author: 'pm@example.com',
        body: 'Partial refunds are in scope; multi-currency is not.',
        createdAt: '2026-07-01T09:00:00.000Z',
      },
      {
        author: 'lead@example.com',
        body: 'Remember the billing worker retries jobs, so refund processing must be idempotent.',
        createdAt: '2026-07-01T10:30:00.000Z',
      },
    ],
    reviewers: ['alice@example.com', 'bob@example.com'],
    labels: ['payments', 'q3'],
    metadata: { priority: 'High', sprint: 'S42', board: 'PAY' },
  };
}

export function fakeRepos(): FakeRepo[] {
  return [
    {
      ref: {
        name: 'payments-api',
        remoteUrl: 'https://dev.azure.local/acme/platform/_git/payments-api',
        defaultBranch: 'main',
      },
      files: {
        'package.json': '{ "name": "payments-api", "version": "3.2.1" }',
        'src/index.ts': "export * from './payments/service';\n",
        'src/payments/service.ts':
          'export class PaymentsService {\n  charge(amount: number) {\n    return { status: "charged", amount };\n  }\n}\n',
        'src/payments/types.ts': 'export interface Charge { id: string; amount: number }\n',
        'README.md': '# payments-api\nHandles charges for the platform.\n',
      },
    },
    {
      ref: {
        name: 'billing-worker',
        remoteUrl: 'https://dev.azure.local/acme/platform/_git/billing-worker',
        defaultBranch: 'main',
      },
      files: {
        'requirements.txt': 'pika==1.3.0\n',
        'worker.py': 'def main():\n    """Consume billing jobs from the queue."""\n    pass\n',
        'billing/processor.py': 'def process(job):\n    """Handle one billing job."""\n    pass\n',
        'README.md': '# billing-worker\nAsync processor for billing jobs.\n',
      },
    },
    {
      ref: {
        name: 'notifications-hub',
        remoteUrl: 'https://dev.azure.local/acme/platform/_git/notifications-hub',
        defaultBranch: 'develop',
      },
      files: {
        'NotificationsHub.csproj': '<Project Sdk="Microsoft.NET.Sdk" />',
        'Program.cs': 'class Program { static void Main() { } }\n',
        'README.md': '# notifications-hub\nSends emails and push messages.\n',
      },
    },
  ];
}

export function fakeKb(): KbFixture {
  return {
    systemOverview:
      'The Acme platform processes customer payments. payments-api (TypeScript) exposes the ' +
      'synchronous payment operations; billing-worker (Python) consumes billing jobs from a queue ' +
      'for asynchronous processing; notifications-hub (C#) sends customer-facing messages.',
    serviceMap: [
      { repoName: 'payments-api', role: 'Synchronous payments HTTP API', dependsOn: ['billing-worker'] },
      { repoName: 'billing-worker', role: 'Async billing job processor', dependsOn: [] },
      { repoName: 'notifications-hub', role: 'Outbound customer notifications', dependsOn: [] },
    ],
    repoSummaries: {
      'payments-api':
        'Exposes charge operations via PaymentsService. Conventions: one service class per domain, ' +
        'tests in tests/ with vitest. Publishes billing jobs to the queue consumed by billing-worker.',
      'billing-worker':
        'Python queue consumer; jobs are retried, so all processing must be idempotent. Tests run ' +
        'via pytest in CI only.',
      'notifications-hub': 'C# service sending email/push notifications, driven by platform events.',
    },
  };
}
