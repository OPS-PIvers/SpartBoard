import type { ComponentType, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  Plc,
  PlcGroupType,
  TeamCardId,
  TeamHero,
  TeamHeroRef,
  TeamPageId,
} from '@/types';
import type { ResolvedTeamLayout } from '@/utils/teamLayout';

export interface TeamPageProps {
  plc: Plc;
  layout: ResolvedTeamLayout;
  isLead: boolean;
  onNavigate?: (page: TeamPageId) => void;
  onChangeHero?: () => void;
}

export interface TeamCardProps {
  plc: Plc;
  isLead: boolean;
  onNavigate?: (page: TeamPageId) => void;
}

export interface TeamHeroProps {
  plc: Plc;
  heroRef: TeamHeroRef | null;
  pinnedBy?: TeamHero['pinnedBy'];
  isLead: boolean;
  onChangeHero?: () => void;
  onNavigate?: (page: TeamPageId) => void;
}

export type TeamHeroRenderer = (props: TeamHeroProps) => ReactNode;

export type TeamCardSpan = 'full' | 'half' | 'third' | 'twoThirds';

export interface TeamPageEntry {
  icon: LucideIcon;
  Component: ComponentType<TeamPageProps> | null;
  byType?: Partial<Record<PlcGroupType, ComponentType<TeamPageProps>>>;
  fullBleed?: boolean;
}

export interface TeamCardEntry {
  Component: ComponentType<TeamCardProps> | null;
  span: TeamCardSpan;
}

export type TeamPageRegistry = Record<TeamPageId, TeamPageEntry>;
export type TeamCardRegistry = Record<TeamCardId, TeamCardEntry>;

export interface TeamHeroEntry {
  render: TeamHeroRenderer;
  ownsNudge?: boolean;
}
