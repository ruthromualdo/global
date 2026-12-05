import type { EvidenceFileItem, MissionCompletion } from '../../../src/types';

export type ValidationItem = MissionCompletion;

export interface EnrichedAdminValidationItem extends ValidationItem {
  sharedEvidenceCount: number;
  participantImageConsent: boolean;
  participantImageConsentVersion: string | null;
}

export type EvidenceValidationResult<T> =
  | { ok: true; httpStatus: number; data: T }
  | {
      ok: false;
      httpStatus: number;
      code?: string;
      status?: string;
      availableFrom?: string | null;
      error: string;
    };

export interface SubmitEvidenceUploadInput {
  participantId: string;
  participantName?: string;
  missionId: string;
  buffer: Buffer;
  originalName: string;
  declaredMimeType: string;
  description?: string;
  storageDir?: string;
  nowMs?: number;
}

export interface BatchEvidenceFileInput {
  buffer: Buffer;
  originalName: string;
  declaredMimeType: string;
}

export interface SubmitEvidenceBatchInput {
  participantId: string;
  participantName?: string;
  missionId: string;
  files: BatchEvidenceFileInput[];
  description?: string;
  storageDir?: string;
  nowMs?: number;
}

export interface SubmitTextValidationInput {
  participantId: string;
  participantName?: string;
  missionId: string;
  evidenceDescription?: string;
  evidenceCode?: string;
  nowMs?: number;
}

export interface ReviewValidationInput {
  validationId: string;
  decision: 'Aprovada' | 'Rejeitada' | string;
  rejectionReason?: string | null;
  adminReviewer: string;
  nowMs?: number;
}

export interface EvidenceFileDownloadRecord {
  completionId: string;
  participantId: string;
  storedName: string;
  displayFileName: string;
  mimeType: string;
}

export interface EvidenceValidationRepository {
  readonly driver: 'sqlite' | 'postgres';

  // 3.5A — Evidências e Downloads Protegidos
  submitEvidenceUpload(
    input: SubmitEvidenceUploadInput
  ): Promise<EvidenceValidationResult<ValidationItem>>;
  submitEvidenceBatch(
    input: SubmitEvidenceBatchInput
  ): Promise<EvidenceValidationResult<ValidationItem>>;
  listParticipantEvidences(participantId: string): Promise<ValidationItem[]>;
  getEvidenceFileForDownload(
    completionId: string
  ): Promise<EvidenceFileDownloadRecord | null>;
  getEvidenceBatchFileForDownload(
    completionId: string,
    fileId: string
  ): Promise<EvidenceFileDownloadRecord | null>;

  // 3.5B & 3.5C — Validações, Revisão Administrativa e Estorno Transacional
  listAdminValidations(): Promise<EnrichedAdminValidationItem[]>;
  submitTextValidation(
    input: SubmitTextValidationInput
  ): Promise<EvidenceValidationResult<ValidationItem>>;
  reviewValidation(
    input: ReviewValidationInput
  ): Promise<EvidenceValidationResult<EnrichedAdminValidationItem[]>>;
}

export type { EvidenceFileItem };
