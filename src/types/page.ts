import type { BackendSettings } from "./generated/BackendSettings";

export type { BackendSettings };
export type { Page } from "./generated/Page";
export type { PageInfo } from "./generated/PageInfo";
export type { PageMetadata } from "./generated/PageMetadata";

export type Settings = BackendSettings & Record<string, unknown>;

export type PageOrder = NonNullable<BackendSettings["pageOrder"]>;

export type PinnedAt = NonNullable<BackendSettings["pinnedAt"]>;
