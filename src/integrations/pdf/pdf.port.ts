/** Makes a PDF on the server; null when the reader's own device does (PDF_RENDERER=client). */
export const PDF_PORT = Symbol('PDF_PORT');

export interface PdfPort {
  /** Of a page that has everything inside: nothing is loaded from elsewhere. Throws IntegrationError. */
  toPdf(html: string): Promise<Buffer>;
}
