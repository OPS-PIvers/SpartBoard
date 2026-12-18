import { useCallback, useRef } from 'react';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { isViewAsTab } from '@/utils/viewAsTab';
import { VIEW_AS_DRIVE_UNAVAILABLE } from '@/utils/viewAsDrive';

export interface PickedFile {
  id: string;
  name: string;
  mimeType: string;
}

const SUPPORTED_MIME_TYPES = [
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
  'application/vnd.google-apps.spreadsheet',
  'text/plain',
  'text/csv',
  'text/html',
  'text/markdown',
].join(',');

const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'].join(',');

const TEST_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.google-apps.document',
].join(',');

const SCAN_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/tiff',
].join(',');

const STIMULUS_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
].join(',');

export interface OpenPickerOptions {
  mode?:
    | 'docs'
    | 'images'
    | 'images-pdf'
    | 'sheets'
    | 'slides'
    | 'scans'
    | 'documents'
    | 'stimuli';
  token?: string;
  fileIds?: string[];
  title?: string;
}

const PICKER_ACTION_LOADED = 'loaded';

const GAPI_LOAD_TIMEOUT_MS = 15_000;

let pickerApiLoaded = false;
let pickerApiLoading = false;
const pickerApiCallbacks: Array<{
  resolve: () => void;
  reject: (err: Error) => void;
}> = [];

function rejectAllCallbacks(error: Error) {
  pickerApiLoading = false;
  const pending = pickerApiCallbacks.splice(0);
  pending.forEach((cb) => cb.reject(error));
}

function injectGapiScript(): void {
  if (document.querySelector('script[src*="apis.google.com/js/api.js"]')) {
    return;
  }
  const script = document.createElement('script');
  script.src = 'https://apis.google.com/js/api.js';
  script.async = true;
  document.head.appendChild(script);
}

function ensurePickerApi(): Promise<void> {
  if (pickerApiLoaded) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    pickerApiCallbacks.push({ resolve, reject });

    if (pickerApiLoading) return;
    pickerApiLoading = true;

    injectGapiScript();

    const startTime = Date.now();

    const waitForGapi = () => {
      if (Date.now() - startTime > GAPI_LOAD_TIMEOUT_MS) {
        rejectAllCallbacks(
          new Error(
            'Google API script failed to load. Please check your network connection and try again.'
          )
        );
        return;
      }

      if (typeof gapi === 'undefined') {
        setTimeout(waitForGapi, 200);
        return;
      }

      gapi.load('picker', {
        callback: () => {
          pickerApiLoaded = true;
          pickerApiLoading = false;
          const pending = pickerApiCallbacks.splice(0);
          pending.forEach((cb) => cb.resolve());
        },
        onerror: () => {
          rejectAllCallbacks(new Error('Failed to load Google Picker API'));
        },
      });
    };

    waitForGapi();
  });
}

export const useGooglePicker = () => {
  const { googleAccessToken } = useAuth();
  const pickerActiveRef = useRef(false);

  const openPicker = useCallback(
    (options?: OpenPickerOptions): Promise<PickedFile | null> => {
      const oauthToken = options?.token ?? googleAccessToken;
      if (isViewAsTab) {
        return Promise.reject(new Error(VIEW_AS_DRIVE_UNAVAILABLE));
      }
      if (!oauthToken) {
        return Promise.reject(
          new Error('Google Drive is not connected. Please sign in again.')
        );
      }

      if (pickerActiveRef.current) {
        return Promise.resolve(null);
      }

      const mode = options?.mode ?? 'docs';

      pickerActiveRef.current = true;

      return ensurePickerApi()
        .then(() => {
          return new Promise<PickedFile | null>((resolve) => {
            const viewId =
              mode === 'images'
                ? google.picker.ViewId.DOCS_IMAGES
                : mode === 'sheets'
                  ? google.picker.ViewId.SPREADSHEETS
                  : mode === 'slides'
                    ? google.picker.ViewId.PRESENTATIONS
                    : google.picker.ViewId.DOCS;

            const mimeTypes =
              mode === 'images'
                ? IMAGE_MIME_TYPES
                : mode === 'sheets'
                  ? 'application/vnd.google-apps.spreadsheet'
                  : mode === 'slides'
                    ? 'application/vnd.google-apps.presentation'
                    : mode === 'scans'
                      ? SCAN_MIME_TYPES
                      : mode === 'documents'
                        ? TEST_DOCUMENT_MIME_TYPES
                        : mode === 'stimuli'
                          ? STIMULUS_MIME_TYPES
                          : SUPPORTED_MIME_TYPES;

            const viewMimes =
              mode === 'images-pdf'
                ? `${IMAGE_MIME_TYPES},application/pdf`
                : mimeTypes;
            const fileIds = options?.fileIds ?? [];
            const docsView =
              fileIds.length > 0
                ? new google.picker.DocsView(google.picker.ViewId.DOCS)
                    .setFileIds(fileIds.join(','))
                    .setMode(google.picker.DocsViewMode.LIST)
                : new google.picker.DocsView(viewId)
                    // Enable folder navigation for docs AND sheets so teachers can
                    // browse into Drive subfolders (the app itself files quizzes under
                    // `SpartBoard/Quizzes/`); only the image picker stays flat.
                    .setIncludeFolders(!mode.startsWith('images'))
                    .setMimeTypes(viewMimes)
                    .setMode(google.picker.DocsViewMode.LIST);

            const apiKey = import.meta.env.VITE_GOOGLE_API_KEY as
              string | undefined;

            const title =
              options?.title ??
              (mode === 'images' || mode === 'images-pdf'
                ? 'Select an image from Drive'
                : mode === 'sheets'
                  ? 'Select a Google Sheet'
                  : mode === 'slides'
                    ? 'Select a Google Slides File'
                    : mode === 'scans'
                      ? 'Select a scanned PDF'
                      : mode === 'documents'
                        ? 'Select a test document'
                        : mode === 'stimuli'
                          ? 'Select a stimulus'
                          : 'Select a file for AI context');

            const builder = new google.picker.PickerBuilder()
              .addView(docsView)
              .setOAuthToken(oauthToken)
              .setMaxItems(Math.max(1, fileIds.length))
              .setTitle(title)
              .setCallback((response: google.picker.ResponseObject) => {
                const action = response[
                  google.picker.Response.ACTION
                ] as google.picker.Action;

                if (String(action) === PICKER_ACTION_LOADED) return;

                if (action === google.picker.Action.PICKED) {
                  const docs = response[google.picker.Response.DOCUMENTS];
                  if (docs && docs.length > 0) {
                    const doc = docs[0];
                    resolve({
                      id: doc[google.picker.Document.ID],
                      name: doc[google.picker.Document.NAME] ?? 'Untitled',
                      mimeType: doc[google.picker.Document.MIME_TYPE] ?? '',
                    });
                  } else {
                    logError(
                      'useGooglePicker.callback',
                      new Error('Picker reported a pick with no documents')
                    );
                    resolve(null);
                  }
                  pickerActiveRef.current = false;
                } else {
                  if (action !== google.picker.Action.CANCEL) {
                    logError(
                      'useGooglePicker.callback',
                      new Error(`Picker closed with action "${action}"`)
                    );
                  }
                  resolve(null);
                  pickerActiveRef.current = false;
                }
              });

            if (fileIds.length > 1) {
              builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
            }

            if (apiKey) {
              builder.setDeveloperKey(apiKey);
            }

            const appId = (import.meta.env.VITE_GOOGLE_APP_ID ??
              import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID) as
              string | undefined;
            if (appId) {
              builder.setAppId(appId);
            }

            builder.build().setVisible(true);
          });
        })
        .catch((err) => {
          pickerActiveRef.current = false;
          throw err;
        });
    },
    [googleAccessToken]
  );

  return { openPicker, isConnected: !!googleAccessToken };
};
