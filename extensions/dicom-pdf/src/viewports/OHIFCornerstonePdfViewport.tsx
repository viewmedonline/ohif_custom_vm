import React, { useEffect, useState, useRef } from 'react';
import PropTypes from 'prop-types';
import { useViewportRef } from '@ohif/core';
import PdfJsDocument from './PdfJsDocument';
import './OHIFCornerstonePdfViewport.css';

function OHIFCornerstonePdfViewport({ displaySets, viewportId = 'pdf-viewport' }) {
  const [url, setUrl] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [pdfJsFailed, setPdfJsFailed] = useState(false);
  const viewportElementRef = useRef(null);
  const viewportRef = useViewportRef(viewportId);

  useEffect(() => {
    document.body.addEventListener('drag', makePdfDropTarget);
    return function cleanup() {
      document.body.removeEventListener('drag', makePdfDropTarget);
      viewportRef.unregister();
    };
  }, []);

  const [style, setStyle] = useState('pdf-yes-click');

  const makePdfScrollable = () => {
    setStyle('pdf-yes-click');
  };

  const makePdfDropTarget = () => {
    setStyle('pdf-no-click');
  };

  if (displaySets && displaySets.length > 1) {
    throw new Error(
      'OHIFCornerstonePdfViewport: only one display set is supported for dicom pdf right now'
    );
  }

  const { renderedUrl } = displaySets[0];

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    setPdfJsFailed(false);
    Promise.resolve(renderedUrl)
      .then(value => {
        if (cancelled) {
          return;
        }
        setUrl(value || null);
        setLoadError(!value);
      })
      .catch(error => {
        console.warn('No se pudo obtener el documento PDF', error);
        if (!cancelled) {
          setLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [renderedUrl]);

  return (
    <div
      className="bg-primary-black text-foreground h-full w-full"
      onClick={makePdfScrollable}
      ref={el => {
        viewportElementRef.current = el;
        if (el) {
          viewportRef.register(el);
        }
      }}
      data-viewport-id={viewportId}
    >
      {loadError ? (
        <div
          className="p-4 text-base"
          data-cy="pdf-load-error"
        >
          No se pudo obtener el documento PDF del servidor.
        </div>
      ) : url && !pdfJsFailed ? (
        <div className={style}>
          <PdfJsDocument
            url={url}
            onError={() => setPdfJsFailed(true)}
          />
        </div>
      ) : url ? (
        <object
          data={url}
          type="application/pdf"
          className={style}
        >
          {/* Se muestra cuando el navegador no puede mostrar el PDF integrado
              (por ejemplo, dentro de un iframe con sandbox o en algunos móviles). */}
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
      ) : (
        <div className="p-4 text-base">Cargando documento…</div>
      )}
    </div>
  );
}

OHIFCornerstonePdfViewport.propTypes = {
  displaySets: PropTypes.arrayOf(PropTypes.object).isRequired,
  viewportId: PropTypes.string,
};

export default OHIFCornerstonePdfViewport;
