export interface Container {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  imageKey: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Item {
  id: string;
  containerId: string | null;
  name: string;
  quantity: number;
  unit: string;
  description: string;
  tags: string[];
  imageKey: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  defaultContainerId: string | null;
  defaultTags: string[];
  keywords: string[];
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export type SyncOp =
  | {
      opId: string;
      type: 'container.upsert';
      payload: Container;
    }
  | {
      opId: string;
      type: 'container.move';
      payload: {
        id: string;
        parentId: string | null;
        updatedAt: number;
      };
    }
  | {
      opId: string;
      type: 'container.delete';
      payload: {
        id: string;
        deletedAt: number;
        strategy: 'reparent' | 'cascade';
      };
    }
  | {
      opId: string;
      type: 'item.upsert';
      payload: Item;
    }
  | {
      opId: string;
      type: 'item.move';
      payload: {
        id: string;
        containerId: string | null;
        updatedAt: number;
      };
    }
  | {
      opId: string;
      type: 'item.quantity';
      payload: {
        id: string;
        quantity: number;
        updatedAt: number;
      };
    }
  | {
      opId: string;
      type: 'item.delete';
      payload: {
        id: string;
        deletedAt: number;
      };
    }
  | {
      opId: string;
      type: 'category.upsert';
      payload: Category;
    }
  | {
      opId: string;
      type: 'category.delete';
      payload: {
        id: string;
        deletedAt: number;
      };
    };

export interface SyncResponse {
  serverTime: number;
  fullSync: boolean;
  containers: Container[];
  items: Item[];
  categories: Category[];
}

export interface OpsBatchResponse {
  serverTime: number;
  applied: string[];
  skipped: string[];
  rejected: Array<{ opId: string; reason: string }>;
}

export interface ExportBundle {
  version: 1;
  exportedAt: number;
  containers: Container[];
  items: Item[];
  categories?: Category[];
}

export interface PasskeySummary {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  registeredAt: number;
  lastUsedAt: number | null;
}

export interface AuthStatus {
  authenticated: boolean;
  authRequired: boolean;
  hasPasskeys: boolean;
  ownerSecretConfigured: boolean;
  rpId: string;
  activeSessions?: number;
}

export type MediaScope = 'items' | 'containers';
export type MediaVariant = 'thumb' | 'full';

export interface MediaStatus {
  enabled: boolean;
  provider: 'cloudflare-kv' | null;
}

export interface MediaUploadResponse {
  ok: true;
  imageKey: string;
}
