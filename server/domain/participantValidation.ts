import { VALID_BRAZILIAN_DDDS } from '../../src/utils/formatters';

export const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 6;
export const CURRENT_PRIVACY_NOTICE_VERSION = 'v1-2026-11';
export const CURRENT_IMAGE_CONSENT_VERSION = 'v2-2026-11';
export const CURRENT_IMAGE_CONSENT_TEXT =
  'Autorizo, de forma livre, opcional e revogável a qualquer momento (LGPD, Art. 7º, I), a divulgação institucional de fotos e vídeos registrados durante o Desafio Global Summit 2026 nos canais oficiais do evento e das startups participantes (Ex Devedor, Sign e Editora Escreva). As evidências enviadas para validação de missões permanecem privadas e minha participação ou pontuação não dependem desta autorização.';

export function computeInitialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function validatePrivacyNoticeAcceptance(params: {
  privacyNoticeAccepted?: unknown;
  privacyNoticeVersion?: unknown;
}):
  | { ok: true; version: string; acceptedAt: string }
  | { ok: false; httpStatus: 400; code: 'PRIVACY_NOTICE_REQUIRED'; error: string } {
  if (params.privacyNoticeAccepted !== true) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'PRIVACY_NOTICE_REQUIRED',
      error:
        'Para concluir o cadastro, é obrigatório confirmar a ciência do Aviso de Privacidade do evento.',
    };
  }
  const rawVer =
    typeof params.privacyNoticeVersion === 'string' ? params.privacyNoticeVersion.trim() : '';
  return {
    ok: true,
    version: rawVer || CURRENT_PRIVACY_NOTICE_VERSION,
    acceptedAt: new Date().toISOString(),
  };
}

export function normalizeAndValidateBrazilianPhone(raw: unknown):
  | { ok: true; normalized: string }
  | { ok: false; code: 'PHONE_REQUIRED' | 'INVALID_PHONE'; error: string } {
  const rawStr = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
  let digits = rawStr.replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if (!digits) {
    return {
      ok: false,
      code: 'PHONE_REQUIRED',
      error: 'Informe um número de telefone/WhatsApp válido com DDD.',
    };
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Telefone inválido: informe DDD + número (10 ou 11 dígitos).',
    };
  }
  const ddd = digits.slice(0, 2);
  if (!VALID_BRAZILIAN_DDDS.has(ddd)) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: `DDD "${ddd}" inválido. Informe um DDD brasileiro válido.`,
    };
  }
  if (/^(\d)\1+$/.test(digits.slice(2))) {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Número de telefone inválido (sequência repetida).',
    };
  }
  if (digits.length === 11 && digits[2] !== '9') {
    return {
      ok: false,
      code: 'INVALID_PHONE',
      error: 'Celular com 11 dígitos deve começar com o dígito 9 após o DDD.',
    };
  }
  return { ok: true, normalized: digits };
}
