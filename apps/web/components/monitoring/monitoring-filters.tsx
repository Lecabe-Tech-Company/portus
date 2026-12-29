'use client';

import { SearchSelect } from '@/components/ui/search-select';
import { Segment } from '@/components/ui/segment';
import type { Grant, InstallationSummary } from '@/lib/types';
import { CALL_RESULTS } from './call-result';
import { connectorName, type ConnectorIndex } from './format';
import { PERIODS, type Period } from './periods';
import type { StatusFilter } from './use-calls';
import type { useMonitoringParams } from './use-monitoring-params';

const select = 'h-8 w-[184px] text-[13px] max-lg:h-10 max-lg:w-full';
const row = 'grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:items-center';

const periodOptions = (periods: Period[]) => periods.map((value) => ({ value, label: PERIODS[value].label }));

type Params = ReturnType<typeof useMonitoringParams>;

export function CallFiltersBar({ params, installations, grants }: { params: Params; installations: InstallationSummary[]; grants: Grant[] }) {
  return (
    <div className={row}>
      <SearchSelect aria-label="Conector" className={`${select} max-lg:col-span-2`} value={params.installationId} onValueChange={(installationId) => params.update({ installationId, mcp: '' })}>
        <option value="">Todos os conectores</option>
        {params.installationId && !installations.some((item) => item.id === params.installationId) && <option value={params.installationId}>Conector do link</option>}
        {installations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SearchSelect>
      <SearchSelect aria-label="Conexão" className={select} value={params.grantId} onValueChange={(grantId) => params.update({ grantId })}>
        <option value="">Todas as conexões</option>
        {grants.map((grant) => <option key={grant.id} value={grant.id}>{grant.name}</option>)}
      </SearchSelect>
      <SearchSelect aria-label="Resultado" className={select} value={params.status} onValueChange={(status) => params.update({ status: status as StatusFilter })}>
        <option value="">Todos os resultados</option>
        <option value="problem">Com problema</option>
        {Object.entries(CALL_RESULTS).map(([status, { label }]) => <option key={status} value={status}>{label}</option>)}
      </SearchSelect>
      <Segment label="Período" className="max-lg:col-span-2 max-lg:justify-self-start" value={params.period} onChange={(period) => params.update({ period })} options={periodOptions(['1h', '24h', '7d', '30d'])} />
    </div>
  );
}

/** Lista também conectores já removidos que ainda têm consumo no período. */
export function UsageFiltersBar({ params, mcp, mcps, connectors, onPickConnector }: {
  params: Params;
  mcp: string;
  mcps: string[];
  connectors: ConnectorIndex;
  onPickConnector: (mcp: string) => void;
}) {
  const options = mcp && !mcps.includes(mcp) ? [mcp, ...mcps] : mcps;
  return (
    <div className={row}>
      <SearchSelect aria-label="Conector" className={`${select} max-lg:col-span-2`} value={mcp} onValueChange={onPickConnector}>
        <option value="">Todos os conectores</option>
        {options.map((item) => <option key={item} value={item}>{connectorName(item, connectors)}</option>)}
      </SearchSelect>
      <Segment label="Período" className="max-lg:col-span-2 max-lg:justify-self-start" value={params.period} onChange={(period) => params.update({ period })} options={periodOptions(['24h', '7d', '30d'])} />
    </div>
  );
}
