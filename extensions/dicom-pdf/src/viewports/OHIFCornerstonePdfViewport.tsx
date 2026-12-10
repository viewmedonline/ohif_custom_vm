import React, { useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useViewportElementRegistration } from '@ohif/core';
import { DisplayableDocumentType } from '../utils/displayableDocumentTypes';
import { DocumentLoadFailureReason } from '../utils/loadDisplayableDocument';
import PdfJsDocument from './PdfJsDocument';
import './OHIFCornerstonePdfViewport.css';

/** Translation keys in the EncapsulatedDocument namespace, by failure reason. */
const FAILURE_MESSAGE_KEYS: Record<DocumentLoadFailureReason, string> = {
  'unsupported-type': 'This document type cannot be displayed',
  'signature-mismatch': 'Document content does not match its declared type',
  'retrieve-failed': 'Unable to retrieve this document',
  aborted: 'Loading document...',
};

type OHIFCornerstonePdfViewportProps = {
  displaySets: AppTypes.DisplaySet[];
  viewportId?: string;
};

function OHIFCornerstonePdfViewport({
  displaySets,
  viewportId = 'pdf-viewport',
}: OHIFCornerstonePdfViewportProps) {
  const [embeddedDocument, setEmbeddedDocument] = useState<{
    url: string;
    documentType: DisplayableDocumentType;
  } | null>(null);
  const [failure, setFailure] = useState<DocumentLoadFailureReason | null>(null);
  const [failedPdfUrl, setFailedPdfUrl] = useState<string | null>(null);
  const viewportElementRef = useRef(null);
  const { register: registerViewportElement, unregister: unregisterViewportElement } =
    useViewportElementRegistration(viewportId);
  const { t } = useTranslation('EncapsulatedDocument');

  const [style, setStyle] = useState('pdf-yes-click');

  const makePdfScrollable = () => {
    setStyle('pdf-yes-click');
  };

  const makePdfDropTarget = () => {
    setStyle('pdf-no-click');
  };

  // Declared above the effect that subscribes makePdfDropTarget: the effect body
  // only runs after render, but a reference that textually precedes its
  // declaration is something the compiler refuses to reason about.
  useEffect(() => {
    document.body.addEventListener('drag', makePdfDropTarget);
    return function cleanup() {
      document.body.removeEventListener('drag', makePdfDropTarget);
      unregisterViewportElement();
    };
  }, []);

  if (displaySets && displaySets.length > 1) {
    throw new Error(
      'OHIFCornerstonePdfViewport: only one display set is supported for dicom pdf right now'
    );
  }

  const { getDocument, label } = displaySets[0];

  useEffect(() => {
    let isCancelled = false;
    let revokeUrl;
    const abortController = new AbortController();

    const load = async () => {
      const result = await getDocument({ signal: abortController.signal });

      if (isCancelled) {
        if (result.ok) {
          result.revoke();
        }
        return;
      }

      if (!result.ok) {
        setEmbeddedDocument(null);
        setFailure(result.reason);
        return;
      }

      revokeUrl = result.revoke;
      setEmbeddedDocument({ url: result.url, documentType: result.documentType });
      setFailure(null);
    };

    setEmbeddedDocument(null);
    setFailure(null);

    load();

    return () => {
      isCancelled = true;
      abortController.abort();
      revokeUrl?.();
    };
  }, [getDocument]);

  const pdfJsFailed = embeddedDocument !== null && failedPdfUrl === embeddedDocument.url;

  const handlePdfJsError = (failedUrl: string) => {
    setFailedPdfUrl(failedUrl);
  };

  return (
    <div
      className="bg-primary-black text-foreground h-full w-full"
      onClick={makePdfScrollable}
      ref={el => {
        viewportElementRef.current = el;
        if (el) {
          registerViewportElement(el);
        }
      }}
      data-viewport-id={viewportId}
    >
      {embeddedDocument ? (
        renderDocument(embeddedDocument, style, t, pdfJsFailed, handlePdfJsError, label)
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          {t(failure ? FAILURE_MESSAGE_KEYS[failure] : 'Loading document...')}
        </div>
      )}
    </div>
  );
}

function renderDocument(
  { url, documentType }: { url: string; documentType: DisplayableDocumentType },
  style: string,
  t: (key: string, options?: Record<string, unknown>) => string,
  pdfJsFailed: boolean,
  onPdfJsError: (failedUrl: string) => void,
  label?: string
) {
  if (documentType.mimeType === 'application/pdf') {
    if (!pdfJsFailed) {
      return (
        <div className={style}>
          <PdfJsDocument
            key={url}
            url={url}
            onError={() => onPdfJsError(url)}
          />
        </div>
      );
    }

    return (
      <object
        data={url}
        type={documentType.mimeType}
        className={style}
      >
        {/* Displayed when the browser cannot render the PDF inline
            (for example, inside a sandboxed iframe or on some mobile browsers). */}
        <div
          className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-base"
          data-cy="pdf-fallback"
        >
          <p>Este navegador no puede mostrar el PDF dentro del visor.</p>
          <div className="flex gap-4">
            <a
              className="text-primary underline"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir en una pestaña nueva
            </a>
            <a
              className="text-primary underline"
              href={url}
              download="documento.pdf"
            >
              Descargar PDF
            </a>
          </div>
        </div>
      </object>
    );
  }

  // <object> is used only for the types the allowlist marks as un-sandboxable.
  // The type attribute matches the Blob type exactly, because
  // loadDisplayableDocument set both from the same allowlist entry.
  if (documentType.strategy === 'object') {
    return (
      <object
        data={url}
        type={documentType.mimeType}
        className={style}
      >
        <div>{t('No viewer installed for {{mimeType}}', { mimeType: documentType.mimeType })}</div>
      </object>
    );
  }

  return (
    <iframe
      src={url}
      title={label || t('Encapsulated document')}
      className={`${style} border-0`}
      sandbox={documentType.sandbox ?? ''}
      referrerPolicy="no-referrer"
      allow=""
    />
  );
}

export default OHIFCornerstonePdfViewport;
