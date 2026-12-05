import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  deleteEvidenceFileIfExists,
  EVIDENCE_STORAGE_DIR,
  resolveSafeEvidenceFilePath,
  saveEvidenceFileToDisk,
} from '../db/evidenceStorage';

export type EvidenceStorageDriver = 'local' | 'supabase';

export interface EvidenceStorageAdapter {
  readonly driver: EvidenceStorageDriver;
  save(buffer: Buffer, storedName: string, mimeType: string): Promise<void>;
  readBuffer(storedName: string): Promise<Buffer | null>;
  exists(storedName: string): Promise<boolean>;
  deleteIfExists(storedName: string): Promise<void>;
}

const SAFE_STORED_NAME_REGEX = /^[a-f0-9-]{36}\.(jpg|png|webp|pdf|mp4|mov|webm)$/i;

export function assertSafeStoredEvidenceName(storedName: string): void {
  if (!SAFE_STORED_NAME_REGEX.test(storedName)) {
    throw new Error('INVALID_STORED_EVIDENCE_NAME');
  }
}

export function resolveEvidenceStorageDriver(
  env: NodeJS.ProcessEnv = process.env
): EvidenceStorageDriver {
  const raw = String(env.EVIDENCE_STORAGE_DRIVER || 'local').trim().toLowerCase();
  if (raw === 'supabase') return 'supabase';
  return 'local';
}

export class LocalEvidenceStorageAdapter implements EvidenceStorageAdapter {
  public readonly driver: EvidenceStorageDriver = 'local';
  private readonly storageDir: string;

  constructor(storageDir: string = EVIDENCE_STORAGE_DIR) {
    this.storageDir = storageDir;
  }

  async save(buffer: Buffer, storedName: string): Promise<void> {
    assertSafeStoredEvidenceName(storedName);
    saveEvidenceFileToDisk(buffer, storedName, this.storageDir);
  }

  async readBuffer(storedName: string): Promise<Buffer | null> {
    assertSafeStoredEvidenceName(storedName);
    const fullPath = resolveSafeEvidenceFilePath(storedName, this.storageDir);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  }

  async exists(storedName: string): Promise<boolean> {
    assertSafeStoredEvidenceName(storedName);
    const fullPath = resolveSafeEvidenceFilePath(storedName, this.storageDir);
    return fs.existsSync(fullPath);
  }

  async deleteIfExists(storedName: string): Promise<void> {
    assertSafeStoredEvidenceName(storedName);
    deleteEvidenceFileIfExists(storedName, this.storageDir);
  }
}

export interface SupabaseStorageAdapterConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucketName: string;
  prefix?: string;
}

/**
 * Adaptador para Supabase Storage em bucket PRIVADO.
 * - Nenhuma URL pública direta é gerada ou exposta.
 * - Todo upload/download/exclusão passa exclusivamente pelo backend Express autenticado.
 * - Preserva SHA-256, validação de nome UUID e limpeza compensatória em caso de rollback.
 */
export class SupabasePrivateEvidenceStorageAdapter implements EvidenceStorageAdapter {
  public readonly driver: EvidenceStorageDriver = 'supabase';
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly bucketName: string;
  private readonly prefix: string;

  constructor(config: SupabaseStorageAdapterConfig) {
    if (!config.supabaseUrl || !config.serviceRoleKey || !config.bucketName) {
      throw new Error(
        'Configuração incompleta do Supabase Storage privado (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_EVIDENCE_BUCKET).'
      );
    }
    this.baseUrl = config.supabaseUrl.replace(/\/+$/, '');
    this.serviceRoleKey = config.serviceRoleKey;
    this.bucketName = config.bucketName.replace(/^\/+|\/+$/g, '');
    this.prefix = (config.prefix || 'evidences').replace(/^\/+|\/+$/g, '');
  }

  private buildObjectKey(storedName: string): string {
    assertSafeStoredEvidenceName(storedName);
    return this.prefix ? `${this.prefix}/${storedName}` : storedName;
  }

  private buildObjectUrl(storedName: string): string {
    const objectKey = this.buildObjectKey(storedName);
    return `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucketName)}/${objectKey}`;
  }

  async save(buffer: Buffer, storedName: string, mimeType: string): Promise<void> {
    const url = this.buildObjectUrl(storedName);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
        'Content-Type': mimeType || 'application/octet-stream',
        'x-upsert': 'false',
        'x-evidence-sha256': sha256,
      },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) {
      throw new Error(`SUPABASE_STORAGE_UPLOAD_FAILED (HTTP ${res.status})`);
    }
  }

  async readBuffer(storedName: string): Promise<Buffer | null> {
    const url = this.buildObjectUrl(storedName);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
      },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`SUPABASE_STORAGE_DOWNLOAD_FAILED (HTTP ${res.status})`);
    }
    const arrBuf = await res.arrayBuffer();
    return Buffer.from(arrBuf);
  }

  async exists(storedName: string): Promise<boolean> {
    const buf = await this.readBuffer(storedName);
    return buf !== null;
  }

  async deleteIfExists(storedName: string): Promise<void> {
    const url = this.buildObjectUrl(storedName);
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
      },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`SUPABASE_STORAGE_DELETE_FAILED (HTTP ${res.status})`);
    }
  }
}

export function createEvidenceStorageAdapter(
  env: NodeJS.ProcessEnv = process.env,
  localDirOverride?: string
): EvidenceStorageAdapter {
  const driver = resolveEvidenceStorageDriver(env);
  if (driver === 'supabase') {
    return new SupabasePrivateEvidenceStorageAdapter({
      supabaseUrl: String(env.SUPABASE_URL || ''),
      serviceRoleKey: String(env.SUPABASE_SERVICE_ROLE_KEY || ''),
      bucketName: String(env.SUPABASE_EVIDENCE_BUCKET || 'evidences-private'),
      prefix: env.SUPABASE_EVIDENCE_PREFIX || 'evidences',
    });
  }
  return new LocalEvidenceStorageAdapter(localDirOverride || EVIDENCE_STORAGE_DIR);
}
