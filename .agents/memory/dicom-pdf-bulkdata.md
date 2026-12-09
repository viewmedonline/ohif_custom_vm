---
name: DICOM PDF bulkdata
description: Why encapsulated PDFs need BulkDataURI retrieval in the non-lazy DICOMweb path and proxy rewriting of PACS-host URIs.
---
ViewMed uses `enableStudyLazyLoad: false`, so DICOMweb metadata goes through the synchronous path. Upstream OHIF only attached `retrieveBulkData` in the lazy path, so a PDF whose metadata carries a BulkDataURI showed an empty viewport ("Unable to retrieve EncapsulatedDocument"). Both paths must attach bulkdata retrieval.

**Why:** dcm4chee normally returns BulkDataURI for EncapsulatedDocument; absolute URIs use the PACS host and must be rewritten to the same-origin `/pacs/` proxy (viewmed.js `bulkDataURI.startsWith/prefixWith`).

**How to apply:** when touching DICOMweb metadata or proxy config, rerun `.scripts/test-dicom-pdf-viewer.cjs` (absolute, relative, `/rendered` and local upload cases). Confirmed 2026-12-08 through the proxy: BulkDataURIs come back as `https://pacs.viewmed-services.com/pacs/...` (proxy sub_filter output). The PACS bulkdata endpoint answers only multipart Accept (`multipart/related; type="application/pdf"` works; bare `application/pdf` or octet-stream gives 406); `/rendered` returns plain application/pdf.

Chromium does not render its built-in PDF viewer inside a sandboxed iframe (the Replit preview pane is one). The user wants PDFs shown inside the viewer itself, so the PDF viewport draws pages with pdf.js; `<object>` is only a fallback if pdf.js fails.

`yarn add` re-resolves the whole tree and the package firewall rejects some old transitive tarballs (403). Add the dependency to package.json and run plain `yarn install`; then run `yarn install --frozen-lockfile --check-files` if Playwright disappears from node_modules.
