/* ---------------------------------------------------------------------------
   The status page (/status/): its title and description, and the services it
   lists, written ONCE. src/pages/status.astro renders them and /llms.txt lists
   the page from here.

   The live state comes from the status Worker (workers/status), which checks
   each service every minute. A service's `id` here must match the Worker's
   (SERVICE_IDS in workers/status/src/status.ts); the page shows a row for each
   entry here and fills it from the Worker's answer.
--------------------------------------------------------------------------- */

export const statusPage = {
  title: "Service status — cDot",
  heading: "Service status",
  description:
    "Live status of the services cDot runs on: the cDot API, cDot ID, the C-Layer and P-Layer testnets, and the Gmail and Outlook APIs, with 90 days of uptime.",
};

export const statusServices = [
  {
    id: "cos",
    name: "COS",
    description: "The cDot API at api.certonym.org: accounts, keys and message delivery.",
    check: "Its health endpoint, every minute.",
  },
  {
    id: "cdot-id",
    name: "cDot ID",
    description: "Identity verification: reading the document, the liveness check and the KYC vault.",
    check: "Alarms on each part's own health checks, and a check of the document reader every five minutes.",
  },
  {
    id: "c-layer",
    name: "C-Layer testnet",
    description: "testnet.c-layer.net, where identity proofs and keys are published.",
    check: "A status call to its node, every minute.",
  },
  {
    id: "p-layer",
    name: "P-Layer testnet",
    description: "testnet.p-layer.net, the settlement chain.",
    check: "Its gRPC health check, every minute.",
  },
  {
    id: "gmail",
    name: "Gmail API",
    description: "How cDot reads and sends Gmail.",
    check: "A read of a test mailbox's inbox, every minute. An incident Google reports is shown beside it.",
  },
  {
    id: "outlook",
    name: "Outlook API",
    description: "Microsoft Graph, how cDot reads and sends Outlook mail.",
    check: "A read of a test mailbox's inbox, every minute. An incident Microsoft reports is shown beside it.",
  },
];
