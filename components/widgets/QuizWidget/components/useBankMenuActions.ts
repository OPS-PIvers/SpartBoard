import { useCallback, useMemo } from 'react';
import { Edit2, Link2, Share2, Trash2, UserMinus, Users2 } from 'lucide-react';
import type { Plc, QuestionBankMetadata } from '@/types';
import {
  buildDuplicateAction,
  buildMoveToFolderAction,
  type LibraryMenuAction,
} from '@/components/common/library';
import { tourTypeAttr } from '@/config/tourAnchors';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
import { useDialog } from '@/context/useDialog';

export interface BankMenuActionsOptions {
  userId?: string;
  plcs: readonly Plc[];
  onEditBank: (meta: QuestionBankMetadata) => void;
  onDuplicateBank: (meta: QuestionBankMetadata) => void | Promise<void>;
  onDeleteBank: (meta: QuestionBankMetadata) => unknown;
  onShareBankWithPlc?: (meta: QuestionBankMetadata) => void;
  bankCopyLink?: LibraryCopyLink<QuestionBankMetadata>;
  onUnshareBankFromPlc?: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => void | Promise<void>;
}

const shareActions = (
  bank: QuestionBankMetadata,
  copyLink: LibraryCopyLink<QuestionBankMetadata> | undefined,
  onShareWithPlc: ((meta: QuestionBankMetadata) => void) | undefined
): LibraryMenuAction[] => {
  const withPlc: LibraryMenuAction[] = onShareWithPlc
    ? [
        {
          id: 'share-with-plc',
          label: 'Share with PLC',
          icon: Users2,
          onClick: () => onShareWithPlc(bank),
        },
      ]
    : [];
  if (!copyLink) return withPlc;
  const getLink = () => void copyLink.copy(bank);
  const share = { id: 'share', label: 'Share', icon: Share2, onClick: getLink };
  if (withPlc.length === 0) {
    return [
      { ...share, anchor: tourTypeAttr('quiz-banks.card-share', 'quiz') },
    ];
  }
  return [
    {
      ...share,
      anchor: tourTypeAttr('quiz-banks.card-share-menu', 'quiz'),
      submenu: [
        {
          id: 'get-link',
          label: 'Get link',
          icon: Link2,
          onClick: getLink,
          anchor: tourTypeAttr('quiz-banks.card-share-link', 'quiz'),
        },
        ...withPlc,
      ],
    },
  ];
};

export function useBankMenuActions({
  userId,
  plcs,
  onEditBank,
  onDuplicateBank,
  onDeleteBank,
  onShareBankWithPlc,
  bankCopyLink,
  onUnshareBankFromPlc,
}: BankMenuActionsOptions): {
  plcNameById: Map<string, string>;
  buildActions: (
    bank: QuestionBankMetadata,
    onOpenFolderPicker: () => void
  ) => LibraryMenuAction[];
} {
  const { showConfirm } = useDialog();
  const plcNameById = useMemo(
    () => new Map(plcs.map((p) => [p.id, p.name])),
    [plcs]
  );

  const buildActions = useCallback(
    (
      bank: QuestionBankMetadata,
      onOpenFolderPicker: () => void
    ): LibraryMenuAction[] => {
      const actions: LibraryMenuAction[] = [
        {
          id: 'edit',
          label: 'Edit',
          icon: Edit2,
          onClick: () => onEditBank(bank),
        },
        buildDuplicateAction(bank, () => void onDuplicateBank(bank)),
        ...shareActions(
          bank,
          bankCopyLink,
          plcs.length > 0 ? onShareBankWithPlc : undefined
        ),
      ];
      if (onUnshareBankFromPlc) {
        for (const plcId of bank.sync?.plcIds ?? []) {
          actions.push({
            id: `unshare-${plcId}`,
            label: `Stop sharing (${plcNameById.get(plcId) ?? 'PLC'})`,
            icon: UserMinus,
            onClick: async () => {
              const ok = await showConfirm(
                `Stop sharing "${bank.title}" with ${plcNameById.get(plcId) ?? 'this PLC'}? Teammates' quizzes that draw from it will stop resolving.`,
                {
                  title: 'Stop Sharing',
                  variant: 'warning',
                  confirmLabel: 'Stop Sharing',
                }
              );
              if (ok) await onUnshareBankFromPlc(bank, plcId);
            },
          });
        }
      }
      actions.push(
        buildMoveToFolderAction({
          onOpenPicker: onOpenFolderPicker,
          disabled: !userId,
        })
      );
      actions.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onClick: () => void onDeleteBank(bank),
      });
      return actions;
    },
    [
      userId,
      plcs.length,
      plcNameById,
      showConfirm,
      onEditBank,
      onDuplicateBank,
      onDeleteBank,
      onShareBankWithPlc,
      bankCopyLink,
      onUnshareBankFromPlc,
    ]
  );

  return { plcNameById, buildActions };
}
