export interface Rink {
  readonly type: string;
  readonly iceStatus: string;
  /** The city's words about the ice, like "Déblayée et resurfacée". Not known at first. */
  readonly iceCondition?: string;
  readonly lastUpdatedRaw: string;
  readonly lastUpdated: Date | null;
  readonly isOpen: boolean;
  readonly name: string;
  readonly hyperlink: string;
  readonly address: string;
  readonly lat?: number;
  readonly lng?: number;
}
