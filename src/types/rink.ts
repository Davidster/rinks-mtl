export interface Rink {
  readonly type: string;
  readonly iceStatus: string;
  /** The city's words about the ice, like "Déblayée et resurfacée". Not known at first, or ever. */
  readonly iceCondition?: string;
  readonly lastUpdatedRaw: string;
  readonly lastUpdated: Date | null;
  readonly isOpen: boolean;
  readonly name: string;
  /** The city's page about it */
  readonly hyperlink: string;
  /** How its address on our site ends, if that isn't like the hyperlink */
  readonly pageName?: string;
  readonly address: string;
  /** Where the rink is, which is not always who runs it */
  readonly city: string;
  /** Where we read about it, like "montreal" for the city's site. Several can be in the same city. */
  readonly source: string;
  readonly lat?: number;
  readonly lng?: number;
}
