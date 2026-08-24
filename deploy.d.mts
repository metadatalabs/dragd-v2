export type Transaction = { to: string; data: string };
export type Receipt = { logs: { address: string; topics: string[] }[] };
export type PublishResult = { viewer: string };

export function publishHTML(options: {
  html: string;
  factory: string;
  viewer?: string;
  transact(transaction: Transaction): Promise<Receipt>;
  onStatus?(message: string): void;
}): Promise<PublishResult>;

export function encodeBytes(selector: string, source: string): string;
