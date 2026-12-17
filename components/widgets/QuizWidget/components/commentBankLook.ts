// Which layout the Comment bank list uses; the dev page switches it to compare.
import { createContext } from 'react';

export type CommentBankLook = 'list' | 'chips' | 'groups';

export const CommentBankLookContext = createContext<CommentBankLook>('list');
