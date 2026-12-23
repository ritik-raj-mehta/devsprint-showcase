import { backupService, type BackupPreview } from './backupService';
import type { BackupPayload } from '@/types';

const GIST_CONFIG_KEY = 'devsprint-generic-v2-gist-sync-config';
const GIST_FILENAME = 'devsprint-generic-v2-sync-backup.json';
const GIST_DESCRIPTION = 'DevSprint Showcase — Encrypted/Local Cloud Sync Backup';

export interface GistSyncConfig {
  token: string; // Stored strictly in localStorage of this browser; never exported in backups
  gistId: string;
  passphrase: string; // Optional client-side AES-GCM passphrase
  autoPullOnLoad: boolean;
  autoPushOnChange: boolean;
  lastSyncedAt: string | null;
}

export const DEFAULT_GIST_CONFIG: GistSyncConfig = {
  token: '',
  gistId: '',
  passphrase: '',
  autoPullOnLoad: true,
  autoPushOnChange: true,
  lastSyncedAt: null,
};

export function loadGistConfig(): GistSyncConfig {
  try {
    const raw = localStorage.getItem(GIST_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_GIST_CONFIG };
    return { ...DEFAULT_GIST_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_GIST_CONFIG };
  }
}

export function saveGistConfig(config: GistSyncConfig): void {
  try {
    localStorage.setItem(GIST_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearGistConfig(): void {
  try {
    localStorage.removeItem(GIST_CONFIG_KEY);
  } catch {
    // Ignore
  }
}

interface EncryptedEnvelope {
  encrypted: true;
  alg: 'AES-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayloadText(
  plaintext: string,
  passphrase: string
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );
  const envelope: EncryptedEnvelope = {
    encrypted: true,
    alg: 'AES-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptPayloadText(
  rawText: string,
  passphrase: string
): Promise<string> {
  const parsed = JSON.parse(rawText) as Partial<EncryptedEnvelope>;
  if (!parsed || parsed.encrypted !== true) {
    return rawText;
  }
  if (!passphrase) {
    throw new Error('This cloud backup is encrypted. Enter your sync passphrase to decrypt it.');
  }
  const salt = base64ToBytes(parsed.salt ?? '');
  const iv = base64ToBytes(parsed.iv ?? '');
  const ciphertext = base64ToBytes(parsed.ciphertext ?? '');
  const key = await deriveAesKey(passphrase, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect sync passphrase or corrupted encrypted backup.');
  }
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };
}

interface GitHubGistResponse {
  id: string;
  updated_at: string;
  html_url: string;
  files: Record<string, { content?: string; raw_url?: string; truncated?: boolean }>;
}

let autoPushTimer: ReturnType<typeof setTimeout> | null = null;
let pushInFlight = false;
let pullInFlight = false;
let pendingPush = false;
let pendingPushCallback: (() => void) | undefined;
let lastAutoPullCheckMs = 0;

export const gistSyncService = {
  async verifyTokenAndFindGist(token: string): Promise<{
    login: string;
    existingGistId: string | null;
  }> {
    const cleanToken = token.trim();
    if (!cleanToken) throw new Error('Enter a GitHub Personal Access Token.');

    const userRes = await fetch('https://api.github.com/user', {
      headers: githubHeaders(cleanToken),
    });
    if (!userRes.ok) {
      throw new Error(`GitHub authentication failed (${userRes.status}). Check your token.`);
    }
    const userJson = (await userRes.json()) as { login: string };

    // Auto-discover existing DevSprint sync gist
    const gistsRes = await fetch('https://api.github.com/gists?per_page=100', {
      headers: githubHeaders(cleanToken),
    });
    if (!gistsRes.ok) {
      throw new Error(`Unable to list gists (${gistsRes.status}). Ensure "gist" permission is enabled.`);
    }
    const gists = (await gistsRes.json()) as GitHubGistResponse[];
    const match = gists.find((g) => Boolean(g.files?.[GIST_FILENAME]));

    return {
      login: userJson.login,
      existingGistId: match?.id ?? null,
    };
  },

  async pushToGist(config: GistSyncConfig): Promise<{
    gistId: string;
    syncedAt: string;
    htmlUrl: string;
  }> {
    const cleanToken = config.token.trim();
    if (!cleanToken) throw new Error('GitHub token is required to push.');

    const payload: BackupPayload = await backupService.createBackupPayload();
    const rawJson = JSON.stringify(payload, null, 2);
    const content = config.passphrase.trim()
      ? await encryptPayloadText(rawJson, config.passphrase.trim())
      : rawJson;

    let targetGistId = config.gistId.trim();
    if (!targetGistId) {
      const discovered = await this.verifyTokenAndFindGist(cleanToken);
      targetGistId = discovered.existingGistId ?? '';
    }

    const endpoint = targetGistId
      ? `https://api.github.com/gists/${targetGistId}`
      : 'https://api.github.com/gists';
    const method = targetGistId ? 'PATCH' : 'POST';

    const res = await fetch(endpoint, {
      method,
      headers: githubHeaders(cleanToken),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_FILENAME]: { content },
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        `GitHub Gist push failed (${res.status}): ${(errBody as { message?: string }).message ?? res.statusText}`
      );
    }

    const data = (await res.json()) as GitHubGistResponse;
    const syncedAt = new Date().toISOString();
    saveGistConfig({
      ...config,
      gistId: data.id,
      lastSyncedAt: syncedAt,
    });

    return {
      gistId: data.id,
      syncedAt,
      htmlUrl: data.html_url,
    };
  },

  async pullPreviewFromGist(config: GistSyncConfig): Promise<{
    gistId: string;
    updatedAt: string;
    preview: BackupPreview;
  }> {
    const cleanToken = config.token.trim();
    if (!cleanToken) throw new Error('GitHub token is required to pull.');

    let targetGistId = config.gistId.trim();
    if (!targetGistId) {
      const discovered = await this.verifyTokenAndFindGist(cleanToken);
      if (!discovered.existingGistId) {
        throw new Error('No DevSprint cloud backup gist found on this GitHub account yet.');
      }
      targetGistId = discovered.existingGistId;
    }

    const res = await fetch(`https://api.github.com/gists/${targetGistId}`, {
      headers: githubHeaders(cleanToken),
    });
    if (!res.ok) {
      throw new Error(`Unable to fetch Gist ${targetGistId} (${res.status}).`);
    }

    const gist = (await res.json()) as GitHubGistResponse;
    const file = gist.files?.[GIST_FILENAME];
    if (!file) {
      throw new Error(`Gist ${targetGistId} does not contain ${GIST_FILENAME}.`);
    }

    let rawContent = file.content ?? '';
    if (file.truncated && file.raw_url) {
      const rawRes = await fetch(file.raw_url);
      rawContent = await rawRes.text();
    }

    const decrypted = await decryptPayloadText(rawContent, config.passphrase.trim());
    const preview = backupService.validateAndPreview(decrypted);

    saveGistConfig({
      ...config,
      gistId: gist.id,
    });

    return {
      gistId: gist.id,
      updatedAt: gist.updated_at,
      preview,
    };
  },

  async pullAndMergeIfNewer(force = false): Promise<{ updated: boolean; exportedAt?: string }> {
    const cfg = loadGistConfig();
    if (!cfg.autoPullOnLoad || !cfg.token.trim()) return { updated: false };
    if (typeof navigator !== 'undefined' && !navigator.onLine) return { updated: false };
    const nowMs = Date.now();
    if (!force && nowMs - lastAutoPullCheckMs < 10_000) return { updated: false };
    if (pullInFlight || pushInFlight) return { updated: false };

    pullInFlight = true;
    lastAutoPullCheckMs = nowMs;
    try {
      const pulled = await this.pullPreviewFromGist(cfg);
      if (
        pulled.preview.valid &&
        pulled.preview.payload &&
        (!cfg.lastSyncedAt || pulled.preview.payload.exportedAt > cfg.lastSyncedAt)
      ) {
        await backupService.importBackup(pulled.preview.payload, 'merge');
        saveGistConfig({
          ...loadGistConfig(),
          lastSyncedAt: pulled.preview.payload.exportedAt,
        });
        return { updated: true, exportedAt: pulled.preview.payload.exportedAt };
      }
      return { updated: false };
    } catch {
      return { updated: false };
    } finally {
      pullInFlight = false;
      if (pendingPush) {
        const cb = pendingPushCallback;
        pendingPush = false;
        pendingPushCallback = undefined;
        void this.flushAutoPush(cb);
      }
    }
  },

  scheduleAutoPush(onSynced?: () => void): void {
    const cfg = loadGistConfig();
    if (!cfg.autoPushOnChange || !cfg.token.trim()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    if (autoPushTimer) clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      autoPushTimer = null;
      void this.flushAutoPush(onSynced);
    }, 4000);
  },

  flushIfPending(): void {
    if (autoPushTimer || pendingPush) {
      void this.flushAutoPush();
    }
  },

  async flushAutoPush(onSynced?: () => void): Promise<boolean> {
    if (autoPushTimer) {
      clearTimeout(autoPushTimer);
      autoPushTimer = null;
    }
    const cfg = loadGistConfig();
    if (!cfg.autoPushOnChange || !cfg.token.trim()) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

    if (pushInFlight || pullInFlight) {
      pendingPush = true;
      if (onSynced) pendingPushCallback = onSynced;
      return false;
    }

    pushInFlight = true;
    try {
      await this.pushToGist(cfg);
      onSynced?.();
      return true;
    } catch {
      return false;
    } finally {
      pushInFlight = false;
      if (pendingPush) {
        const cb = pendingPushCallback;
        pendingPush = false;
        pendingPushCallback = undefined;
        void this.flushAutoPush(cb);
      }
    }
  },

  async syncNow(): Promise<{ direction: 'pulled' | 'pushed' }> {
    const cfg = loadGistConfig();
    if (!cfg.token.trim()) {
      throw new Error('Configure Cloud Sync in Settings first.');
    }
    const pulled = await this.pullAndMergeIfNewer(true);
    if (pulled.updated) {
      return { direction: 'pulled' };
    }
    await this.pushToGist(cfg);
    return { direction: 'pushed' };
  },
};
