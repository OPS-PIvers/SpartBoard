import React from 'react';
import type { QuizData } from '@/types';
import { loadCatalogCodes } from '@/hooks/useStandardsCatalog';
import { attachDocumentImages as attachImagesToQuiz } from '@/utils/quizDocumentImport';
import { fetchImageThroughServer } from '@/utils/quizDocumentImport/remoteImageFetcher';
import { CartridgeBankImportModal } from '../components/CartridgeBankImportModal';
import { SchoologyInboxModal } from '../components/SchoologyInboxModal';
import {
  cancelImportHandoff,
  completeImportHandoff,
} from '@/components/import/importHandoff';
import { ImportWizard } from '@/components/common/library/importer';
import { SchoologyExportGuide } from '@/components/common/library/importer/SchoologyExportGuide';
import { createQuizImportAdapter } from '../adapters/quizImportAdapter';
import {
  extractQuizFromDocument,
  extractTestSetFromDocument,
} from '@/utils/quizDocumentImport/aiReaderApi';
import type { QuizWidgetController } from '../controller/useQuizWidgetController';
import {
  importHandoffFor,
  sharedImportDepsOf,
  type QuizImportScreenId,
} from './openImportScreen';

const SchoologyReviewScreen: React.FC<{ controller: QuizWidgetController }> = ({
  controller,
}) => {
  const { addToast } = controller;

  const { quizzes, loadQuizData, saveQuiz } = controller.quizLibrary;
  const { quizFolders, moveQuizItem, createQuizFolder } =
    controller.quizFolders;

  const { driveService, stimulusUploader } = controller.pickers;
  const { savedCartridgeQuizzes, schoologyInbox, setSchoologyReviewOpen } =
    controller.imports;
  const { banks, saveBank, loadBankData, bankFolders, createBankFolder } =
    controller.bankLibrary;

  return (
    <SchoologyInboxModal
      items={schoologyInbox.items}
      quizzes={{
        existing: quizzes,
        folders: quizFolders,
        createFolder: createQuizFolder,
        load: (existing) => loadQuizData(existing.driveFileId),
        save: async (data, { folderId, replaces, behavior }) => {
          if (replaces) {
            await saveQuiz(data, replaces.driveFileId);
            return;
          }
          let id = savedCartridgeQuizzes.current.get(data.id);
          if (!id) {
            id = (await saveQuiz(data, undefined, behavior)).id;
            savedCartridgeQuizzes.current.set(data.id, id);
          }
          if (folderId) await moveQuizItem(id, folderId);
        },
      }}
      banks={{
        existing: banks,
        folders: bankFolders,
        createFolder: createBankFolder,
        load: (existing) => loadBankData(existing.driveFileId),
        save: async (data, { folderId, replaces }) => {
          const {
            order: _order,
            sections: _sections,
            bankSlots: _bankSlots,
            paperSheetStimuli: _paper,
            ...bank
          } = data;
          await saveBank(
            bank,
            replaces?.driveFileId,
            folderId && !replaces ? { folderId } : undefined
          );
        },
      }}
      loadImages={schoologyInbox.loadImages}
      removeItem={schoologyInbox.remove}
      attachPictures={(quiz, images) =>
        attachImagesToQuiz(quiz, images, stimulusUploader)
      }
      canUploadPictures={!!driveService}
      onClose={(summary) => {
        setSchoologyReviewOpen(false);
        if (summary && summary.saved > 0) {
          addToast(
            `${summary.saved} ${summary.saved === 1 ? 'item' : 'items'} saved from Schoology.`,
            'success'
          );
        }
      }}
    />
  );
};

const BankCartridgeScreen: React.FC<{
  controller: QuizWidgetController;
  file: File;
}> = ({ controller, file }) => {
  const { widget, addToast } = controller;

  const { driveService, stimulusUploader } = controller.pickers;
  const { setBankCartridge } = controller.imports;
  const { banks, saveBank, bankFolders, createBankFolder } =
    controller.bankLibrary;

  return (
    <CartridgeBankImportModal
      file={file}
      onClose={(summary) => {
        setBankCartridge(null);
        if (summary && summary.saved > 0) {
          completeImportHandoff(widget.id);
          addToast(
            `${summary.saved} question ${summary.saved === 1 ? 'bank' : 'banks'} imported.`,
            'success'
          );
        } else {
          cancelImportHandoff(widget.id);
        }
      }}
      existing={banks}
      folders={bankFolders}
      createFolder={createBankFolder}
      saveItem={async (quiz, folderId) => {
        await saveBank(
          {
            id: crypto.randomUUID(),
            title: quiz.title,
            questions: quiz.questions,
            ...(quiz.stimuli ? { stimuli: quiz.stimuli } : {}),
            createdAt: quiz.createdAt,
            updatedAt: quiz.updatedAt,
          },
          undefined,
          { folderId }
        );
      }}
      attachPictures={(quiz, images) =>
        attachImagesToQuiz(quiz, images, stimulusUploader)
      }
      canUploadPictures={!!driveService}
      fetchRemoteImage={fetchImageThroughServer}
    />
  );
};

const QuizCartridgeScreen: React.FC<{
  controller: QuizWidgetController;
  file: File;
}> = ({ controller, file }) => {
  const { widget, addToast, setView } = controller;

  const { quizzes, saveQuiz } = controller.quizLibrary;
  const { quizFolders, moveQuizItem, createQuizFolder } =
    controller.quizFolders;

  const { driveService, stimulusUploader } = controller.pickers;
  const { setQuizCartridge, savedCartridgeQuizzes } = controller.imports;

  return (
    <CartridgeBankImportModal
      kind="quiz"
      file={file}
      onClose={(summary) => {
        setQuizCartridge(null);
        if (summary && summary.saved > 0) {
          completeImportHandoff(widget.id);
          addToast(
            `${summary.saved} ${summary.saved === 1 ? 'quiz' : 'quizzes'} imported.`,
            'success'
          );
          setView('manager');
        } else {
          cancelImportHandoff(widget.id);
        }
      }}
      existing={quizzes}
      folders={quizFolders}
      createFolder={createQuizFolder}
      saveItem={async (quiz, folderId) => {
        let id = savedCartridgeQuizzes.current.get(quiz.id);
        if (!id) {
          id = (await saveQuiz(quiz)).id;
          savedCartridgeQuizzes.current.set(quiz.id, id);
        }
        await moveQuizItem(id, folderId);
      }}
      attachPictures={(quiz, images) =>
        attachImagesToQuiz(quiz, images, stimulusUploader)
      }
      canUploadPictures={!!driveService}
      fetchRemoteImage={fetchImageThroughServer}
    />
  );
};

const BankImportScreen: React.FC<{ controller: QuizWidgetController }> = ({
  controller,
}) => {
  const { widget, addToast } = controller;
  const { canImportFromSchoology, canImportDocuments } = controller.can;

  const { setBankImportOpen, setBankCartridge } = controller.imports;
  const { saveBank } = controller.bankLibrary;
  const { rememberDocumentImages, latestDocumentImages, attachDocumentImages } =
    controller.pickers;

  const importHandoff = importHandoffFor(controller);
  const sharedImportDeps = sharedImportDepsOf(controller);
  const closeBankImport = () => {
    if (importHandoff) cancelImportHandoff(widget.id);
    setBankImportOpen(false);
  };
  const baseAdapter = createQuizImportAdapter({
    ...sharedImportDeps,
    widgetLabel: 'Question bank',
    ...(canImportDocuments
      ? {
          canImportLmsExport: true,
          onDocumentImages: rememberDocumentImages,
          documentImages: latestDocumentImages,
          attachDocumentImages: (quiz: QuizData) =>
            attachDocumentImages(quiz, 'question bank'),
          fetchRemoteImage: fetchImageThroughServer,
        }
      : {}),
    saveQuiz: async (data) => {
      await saveBank({
        id: crypto.randomUUID(),
        title: data.title,
        questions: data.questions,
        ...(data.stimuli ? { stimuli: data.stimuli } : {}),
        ...(data.language ? { language: data.language } : {}),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
  });
  const adapter = {
    ...baseAdapter,
    bulkSource: {
      title: 'From Schoology',
      description:
        'Select a Schoology export (.imscc). Every question bank in it comes in as its own bank.',
      accept: '.imscc',
      guide: (
        <SchoologyExportGuide kind="banks" canSend={canImportFromSchoology} />
      ),
      onFile: (file: File) => {
        setBankImportOpen(false);
        setBankCartridge(file);
      },
    },
  };
  return (
    <ImportWizard
      key={importHandoff?.id ?? 'bank-import'}
      isOpen
      onClose={closeBankImport}
      adapter={adapter}
      initialSource={importHandoff?.source}
      onSaved={() => {
        addToast('Question bank saved to Drive!', 'success');
        if (importHandoff) completeImportHandoff(widget.id);
        setBankImportOpen(false);
      }}
    />
  );
};

const QuizImportScreen: React.FC<{ controller: QuizWidgetController }> = ({
  controller,
}) => {
  const { widget, addToast, setView, canAccessFeature } = controller;
  const { canImportFromSchoology, canImportDocuments, canUseAiReader } =
    controller.can;

  const { saveQuiz } = controller.quizLibrary;

  const {
    pickDocument,
    rememberDocumentImages,
    latestDocumentImages,
    attachDocumentImages,
  } = controller.pickers;
  const { setQuizCartridge, saveVersionImport } = controller.imports;

  const importHandoff = importHandoffFor(controller);
  const sharedImportDeps = sharedImportDepsOf(controller);
  const closeQuizImport = () => {
    if (importHandoff) cancelImportHandoff(widget.id);
    else setView('manager');
  };
  const adapter = createQuizImportAdapter({
    ...sharedImportDeps,
    canImportDocuments,
    loadStandardCodes: loadCatalogCodes,
    pickDocument,
    ...(canUseAiReader ? { aiExtract: extractQuizFromDocument } : {}),
    ...(canImportDocuments
      ? {
          plainVersions: canAccessFeature('quiz-import-versions-plain'),
          importStructure: canAccessFeature('quiz-import-structure'),
          saveVersionImport,
          ...(canUseAiReader
            ? { aiExtractVersions: extractTestSetFromDocument }
            : {}),
        }
      : {}),
    onDocumentImages: rememberDocumentImages,
    documentImages: latestDocumentImages,
    attachDocumentImages,
    fetchRemoteImage: fetchImageThroughServer,
    saveQuiz: async (data) => {
      await saveQuiz(data);
    },
  });
  const quizAdapter = {
    ...adapter,
    bulkSource: {
      title: 'From Schoology',
      description:
        'Select a Schoology export (.imscc). Every quiz and test in it comes in as its own quiz.',
      accept: '.imscc',
      guide: (
        <SchoologyExportGuide kind="quizzes" canSend={canImportFromSchoology} />
      ),
      onFile: (file: File) => {
        setQuizCartridge(file);
      },
    },
  };
  return (
    <ImportWizard
      key={importHandoff?.id ?? 'quiz-import'}
      isOpen
      onClose={closeQuizImport}
      adapter={quizAdapter}
      initialSource={importHandoff?.source}
      onSaved={() => {
        addToast('Quiz saved to Drive!', 'success');
        if (importHandoff) completeImportHandoff(widget.id);
        else setView('manager');
      }}
    />
  );
};

export const QuizImportScreens: React.FC<{
  controller: QuizWidgetController;
  screen: QuizImportScreenId;
}> = ({ controller, screen }) => {
  const { bankCartridge, quizCartridge } = controller.imports;
  if (screen === 'schoology')
    return <SchoologyReviewScreen controller={controller} />;
  if (screen === 'bankCartridge' && bankCartridge)
    return <BankCartridgeScreen controller={controller} file={bankCartridge} />;
  if (screen === 'quizCartridge' && quizCartridge)
    return <QuizCartridgeScreen controller={controller} file={quizCartridge} />;
  if (screen === 'bank') return <BankImportScreen controller={controller} />;
  if (screen === 'quiz') return <QuizImportScreen controller={controller} />;
  return null;
};
