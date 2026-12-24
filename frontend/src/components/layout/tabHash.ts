import type { NavTab } from './Sidebar.js';

const HASHES: Record<NavTab, string> = {
  agenda: '#agenda',
  customers: '#clientes',
  services: '#servicos',
  team: '#equipe',
  history: '#historico',
};

export const tabToHash = (tab: NavTab) => HASHES[tab];

/** Tela indicada no endereço; qualquer outro endereço abre a agenda. */
export function tabFromHash(hash: string): NavTab {
  const entry = (Object.entries(HASHES) as [NavTab, string][]).find(([, value]) => value === hash);
  return entry?.[0] ?? 'agenda';
}
