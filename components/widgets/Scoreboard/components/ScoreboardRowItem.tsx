import React from 'react';
import { ScoreboardTeam } from '@/types';
import { Plus, Minus, Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LeaderMark } from '../points';
import { formatScoreDelta } from '../history';
import { ScoreHoldButton } from './ScoreHoldButton';
import { ScoreSplitButton } from './ScoreAmountMenu';
import { useCountUp } from '../useCountUp';

import {
  SCOREBOARD_TEXT_COLORS as COLOR_TEXT,
  ScoreboardColor,
  normalizeScoreboardColor,
} from '@/config/scoreboard';
import { tourFieldAttr } from '@/config/tourAnchors';

const DEFAULT_POINTS: readonly number[] = [1];

const getText = (color: string) =>
  COLOR_TEXT[color as ScoreboardColor] ?? 'text-blue-700';

export const ScoreboardRowItem = React.memo(
  ({
    team,
    rank,
    widgetId,
    onUpdateScore,
    position,
    pointValues = DEFAULT_POINTS,
    leader = null,
    onOpenKeypad,
  }: {
    team: ScoreboardTeam;
    rank: number;
    widgetId?: string;
    onUpdateScore: (id: string, delta: number) => void;
    /** Row position for tour keys; defaults to rank. */
    position?: number;
    pointValues?: readonly number[];
    leader?: LeaderMark;
    /** Set when holding + or - opens the custom amount keypad. */
    onOpenKeypad?: (teamId: string, sign: 1 | -1) => void;
  }) => {
    const { t } = useTranslation();
    const holdFor = (sign: 1 | -1) =>
      onOpenKeypad ? () => onOpenKeypad(team.id, sign) : undefined;
    const shownScore = useCountUp(team.score);
    const fieldKey = `team-${position ?? rank}`;
    const multi = pointValues.length > 1;
    const chip = onOpenKeypad ? '' : 'shadow-xs';
    const amountButtonClass = `bg-white ${getText(normalizeScoreboardColor(team.color))} rounded-lg ${chip} hover:bg-slate-50 active:scale-95 transition font-black tabular-nums leading-none`;
    const amountButtonStyle: React.CSSProperties = {
      fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
      padding: 'min(4px, 1cqmin) min(6px, 1.5cqmin)',
      minWidth: 'min(28px, 7cqmin)',
    };
    // Normalize the persisted color through the known-palette set before
    // it lands in className — an unknown value would interpolate into
    // `bg-something-500` that Tailwind has no rule for, leaving white
    // text on no background. The helper also logs once per unknown
    // value so stale-data regressions surface in dev console.
    const colorClass = normalizeScoreboardColor(team.color);
    const buttonIconColor = getText(colorClass);
    const split = {
      teamId: team.id,
      onUpdateScore,
      onOpenKeypad,
      fieldKey,
      widgetId,
      bgClass: colorClass,
      textClass: buttonIconColor,
      chevronWidth: 'min(16px, 4.5cqmin)',
      chevronSize: 'min(10px, 2.5cqmin)',
    };

    return (
      <div
        className={`flex items-center ${colorClass} text-white rounded-xl border border-white/20 shadow-xs transition`}
        style={{
          padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
          gap: 'min(8px, 2cqmin)',
        }}
      >
        {/* Rank */}
        <span
          className="text-white/70 font-black tabular-nums shrink-0 text-center"
          style={{
            fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            width: 'min(24px, 6cqmin)',
          }}
        >
          {rank}
        </span>

        {/* Name */}
        <span
          className={`flex-1 font-bold text-white min-w-0 line-clamp-2 wrap-break-word leading-tight`}
          style={{
            fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {team.name}
        </span>

        {leader && (
          <span
            className="flex items-center font-bold text-white shrink-0"
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
              gap: 'min(3px, 0.8cqmin)',
            }}
          >
            <Crown
              aria-hidden="true"
              style={{ width: '1.1em', height: '1.1em' }}
            />
            <span className="[@container(max-width:359px)]:sr-only">
              {leader === 'tied'
                ? t('widgets.scoreboard.tied')
                : t('widgets.scoreboard.leader')}
            </span>
          </span>
        )}

        {/* Score */}
        <span
          className="font-black text-white tabular-nums shrink-0"
          style={{
            fontSize: 'calc(min(16px, 5cqmin) * var(--widget-text-scale, 1))',
            minWidth: 'min(32px, 8cqmin)',
            textAlign: 'right',
          }}
        >
          {shownScore}
        </span>

        {/* Buttons */}
        {multi ? (
          <div
            className="flex items-center shrink-0"
            style={{ gap: 'min(4px, 1cqmin)' }}
          >
            <ScoreSplitButton {...split} sign={-1}>
              <ScoreHoldButton
                onTap={() => onUpdateScore(team.id, -pointValues[0])}
                onHold={holdFor(-1)}
                aria-label={t('widgets.scoreboard.removePoints', {
                  count: pointValues[0],
                })}
                {...tourFieldAttr(
                  'scoreboard.remove-point',
                  'scoreboard',
                  fieldKey
                )}
                data-tour-widget={widgetId}
                className={amountButtonClass}
                style={amountButtonStyle}
              >
                {formatScoreDelta(-pointValues[0])}
              </ScoreHoldButton>
            </ScoreSplitButton>
            {pointValues.map((value, i) => {
              const button = (
                <ScoreHoldButton
                  key={value}
                  onTap={() => onUpdateScore(team.id, value)}
                  onHold={holdFor(1)}
                  aria-label={t('widgets.scoreboard.addPoints', {
                    count: value,
                  })}
                  {...(i === 0
                    ? tourFieldAttr(
                        'scoreboard.add-point',
                        'scoreboard',
                        fieldKey
                      )
                    : tourFieldAttr(
                        'scoreboard.add-point-amount',
                        'scoreboard',
                        `${fieldKey}-${i + 1}`
                      ))}
                  data-tour-widget={widgetId}
                  className={amountButtonClass}
                  style={amountButtonStyle}
                >
                  {formatScoreDelta(value)}
                </ScoreHoldButton>
              );
              return i === pointValues.length - 1 ? (
                <ScoreSplitButton key={value} {...split} sign={1}>
                  {button}
                </ScoreSplitButton>
              ) : (
                button
              );
            })}
          </div>
        ) : (
          <div
            className="flex items-center shrink-0"
            style={{ gap: 'min(4px, 1cqmin)' }}
          >
            <ScoreSplitButton {...split} sign={-1}>
              <ScoreHoldButton
                onTap={() => onUpdateScore(team.id, -1)}
                onHold={holdFor(-1)}
                aria-label="Decrease score"
                {...tourFieldAttr(
                  'scoreboard.remove-point',
                  'scoreboard',
                  fieldKey
                )}
                data-tour-widget={widgetId}
                className={`bg-white ${buttonIconColor} rounded-lg ${chip} hover:bg-slate-50 active:scale-95 transition`}
                style={{
                  padding: 'min(4px, 1cqmin)',
                }}
              >
                <Minus
                  style={{
                    width: 'min(12px, 3.5cqmin)',
                    height: 'min(12px, 3.5cqmin)',
                  }}
                />
              </ScoreHoldButton>
            </ScoreSplitButton>
            <ScoreSplitButton {...split} sign={1}>
              <ScoreHoldButton
                onTap={() => onUpdateScore(team.id, 1)}
                onHold={holdFor(1)}
                aria-label="Increase score"
                {...tourFieldAttr(
                  'scoreboard.add-point',
                  'scoreboard',
                  fieldKey
                )}
                data-tour-widget={widgetId}
                className={`bg-white ${buttonIconColor} rounded-lg ${chip} hover:bg-slate-50 active:scale-95 transition`}
                style={{
                  padding: 'min(4px, 1cqmin)',
                }}
              >
                <Plus
                  style={{
                    width: 'min(12px, 3.5cqmin)',
                    height: 'min(12px, 3.5cqmin)',
                  }}
                />
              </ScoreHoldButton>
            </ScoreSplitButton>
          </div>
        )}
      </div>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.onUpdateScore === nextProps.onUpdateScore &&
      prevProps.onOpenKeypad === nextProps.onOpenKeypad &&
      prevProps.rank === nextProps.rank &&
      prevProps.widgetId === nextProps.widgetId &&
      prevProps.team.id === nextProps.team.id &&
      prevProps.team.name === nextProps.team.name &&
      prevProps.team.score === nextProps.team.score &&
      prevProps.team.color === nextProps.team.color &&
      prevProps.team.linkedGroupId === nextProps.team.linkedGroupId &&
      prevProps.position === nextProps.position &&
      prevProps.leader === nextProps.leader &&
      (prevProps.pointValues ?? DEFAULT_POINTS).join() ===
        (nextProps.pointValues ?? DEFAULT_POINTS).join()
    );
  }
);

ScoreboardRowItem.displayName = 'ScoreboardRowItem';
