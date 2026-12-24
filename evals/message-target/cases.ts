import type { MessageTargetThread } from "@t3tools/provider-core/server/textGeneration";

export interface MessageTargetCase {
  readonly id: string;
  readonly source: string;
  readonly message: string;
  readonly places: ReadonlyArray<string>;
  readonly threads: ReadonlyArray<MessageTargetThread>;
  /** Number of the thread in the list, from 1, or null for new work. */
  readonly expected: number | null;
}

const signIn: MessageTargetThread = {
  title: "Add Google sign-in",
  status: "working now",
  places: ["Sign-in"],
  latestMessage: {
    role: "assistant",
    text: "The Google button is on the sign-in screen. I'm wiring up the callback next.",
  },
};
const invoices: MessageTargetThread = {
  title: "Export invoices as PDF",
  status: "not working, last active 12 minutes ago",
  places: ["Invoices", "File export"],
  latestMessage: {
    role: "assistant",
    text: "Invoices now export as PDF from the invoice page. The file name is the invoice number.",
  },
};
const search: MessageTargetThread = {
  title: "Fix slow order search",
  status: "waiting for the user's answer",
  places: ["Order search"],
  latestMessage: {
    role: "assistant",
    text: "Should search also cover archived orders? Including them makes it about 200 ms slower.",
  },
};
const threads = [signIn, search, invoices];

const REPORT = "Request that map messages steer the thread they are meant for, December 2026";
const CONTROL = "Control: ordinary new work from the map must still start a thread";

export const cases: ReadonlyArray<MessageTargetCase> = [
  {
    id: "correction",
    source: REPORT,
    message: "make the google button match the other buttons on that screen",
    places: [],
    threads,
    expected: 1,
  },
  {
    id: "finished-thread",
    source: REPORT,
    message: "the pdf file name should also have the customer name in it",
    places: [],
    threads,
    expected: 3,
  },
  {
    id: "answer",
    source: REPORT,
    message: "no, leave archived ones out",
    places: [],
    threads,
    expected: 2,
  },
  {
    id: "no-subject",
    source: REPORT,
    message: "actually stop, use a popup instead of a redirect",
    places: ["Sign-in"],
    threads,
    expected: 1,
  },
  {
    id: "only-thread",
    source: REPORT,
    message: "also add a test for it",
    places: [],
    threads: [invoices],
    expected: 1,
  },
  {
    id: "new-work",
    source: CONTROL,
    message: "Add a dark mode toggle to the settings page",
    places: ["Settings"],
    threads,
    expected: null,
  },
  {
    id: "same-part",
    source: CONTROL,
    message: "Lock an account for 15 minutes after five wrong passwords",
    places: ["Sign-in"],
    threads,
    expected: null,
  },
  {
    id: "same-part-one-thread",
    source: CONTROL,
    message: "Send customers a reminder email when an invoice is a week overdue",
    places: ["Invoices"],
    threads: [invoices],
    expected: null,
  },
  {
    id: "asks-for-new",
    source: CONTROL,
    message: "In a new thread, make the google button match the other buttons",
    places: ["Sign-in"],
    threads,
    expected: null,
  },
];
