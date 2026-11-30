import { EventSettings, Startup } from '../types';

export interface ActiveEventIdentity {
  /** Nome de exibição do evento ativo (ex.: "Dia do Ex" ou nome configurado no painel) */
  eventName: string;
  /** Nome da organização principal ativa (ex.: "Ex Devedor") */
  organizationName: string;
  /** Lista de organizações/startups ativas no evento atual */
  activeOrganizations: Startup[];
  /** Conjunto de IDs das organizações ativas (para filtrar entidades inativas na UI) */
  activeOrganizationIds: Set<string>;
  /** Indica se o evento atual opera com apenas uma organização ativa */
  isSingleOrganization: boolean;
  /** Texto formatado com os nomes das organizações ativas (ex.: "Ex Devedor") */
  activeOrganizationsListLabel: string;
  /** Subtítulo curto para cabeçalhos e badges (ex.: "Dia do Ex • Ex Devedor") */
  eventWithOrganization: string;
  /** Local de exibição do evento (omite locais legados quando o evento ainda usa seed antigo) */
  displayLocation: string;
  /** Datas de exibição do evento (omite datas legadas quando o evento ainda usa seed antigo) */
  displayDates: string;
}

const LEGACY_EVENT_PATTERN = /global\s*summit|desafio\s*global/i;
const LEGACY_LOCATION_PATTERN = /man[eé]\s*garrincha/i;
const LEGACY_DATES_PATTERN = /24,\s*25\s*e\s*26\s*de\s*novembro\s*de\s*2026/i;

/**
 * Resolve a identidade visual do evento e da organização ativos a partir da configuração
 * já existente na plataforma (`eventSettings` + `startups` com `active === true`).
 *
 * - Não altera banco de dados nem cria nova tabela de configuração.
 * - Enquanto o banco ainda mantiver o texto legado de seed do evento anterior, apresenta
 *   "Dia do Ex" como evento ativo; assim que o administrador editar `eventName` em
 *   Configurações do Evento, o novo nome passa a ser exibido automaticamente em toda a UI.
 */
export function resolveEventIdentity(
  eventSettings: EventSettings | null | undefined,
  startups: Startup[] = []
): ActiveEventIdentity {
  const activeOrganizations = startups.filter((s) => s.active);
  const activeOrganizationIds = new Set(activeOrganizations.map((s) => s.id));

  const rawEventName = (eventSettings?.eventName || '').trim();
  const isLegacyEventName = !rawEventName || LEGACY_EVENT_PATTERN.test(rawEventName);
  const eventName = isLegacyEventName ? 'Dia do Ex' : rawEventName;

  const organizationName =
    activeOrganizations[0]?.name?.trim() || 'Ex Devedor';

  const isSingleOrganization = activeOrganizations.length <= 1;

  const activeOrganizationsListLabel =
    activeOrganizations.length === 0
      ? organizationName
      : activeOrganizations.length === 1
      ? activeOrganizations[0].name
      : `${activeOrganizations
          .slice(0, -1)
          .map((s) => s.name)
          .join(', ')} e ${activeOrganizations[activeOrganizations.length - 1].name}`;

  const rawLocation = (eventSettings?.location || '').trim();
  const rawCity = (eventSettings?.city || '').trim();
  const isLegacyLocation = !rawLocation || LEGACY_LOCATION_PATTERN.test(rawLocation);
  const displayLocation = isLegacyLocation
    ? `${eventName} • ${organizationName}`
    : rawCity
    ? `${rawLocation} • ${rawCity}`
    : rawLocation;

  const rawDates = (eventSettings?.dates || '').trim();
  const isLegacyDates = !rawDates || LEGACY_DATES_PATTERN.test(rawDates);
  const displayDates = isLegacyDates ? '' : rawDates;

  return {
    eventName,
    organizationName,
    activeOrganizations,
    activeOrganizationIds,
    isSingleOrganization,
    activeOrganizationsListLabel,
    eventWithOrganization: `${eventName} • ${organizationName}`,
    displayLocation,
    displayDates,
  };
}
