import { parentPort, workerData } from 'node:worker_threads';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';

// Untrusted parsing stays off the API event loop, with a parent deadline and
// worker heap limits. Never executes PDF actions or loads external resources.
async function validate() {
  const doc = await PDFDocument.load(new Uint8Array(workerData), { ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false });
  if (doc.isEncrypted || doc.getPageCount() < 1 || doc.getPageCount() > 500) throw new Error('Invalid page count');
  const forbidden = new Set(['JavaScript','JS','OpenAction','AA','Launch','EmbeddedFiles','EmbeddedFile','RichMedia','XFA','SubmitForm','ImportData','GoToR','GoToE']);
  const seen = new Set<unknown>(), queue: unknown[] = doc.context.enumerateIndirectObjects().map(([, object]) => object);
  let visited = 0;
  while (queue.length) {
    if (++visited > 100000) throw new Error('PDF object limit');
    const object = queue.pop(); if (seen.has(object)) continue; seen.add(object);
    if (object instanceof PDFStream) queue.push(object.dict);
    else if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) {
        if (forbidden.has(key.decodeText()) || value instanceof PDFName && forbidden.has(value.decodeText())) throw new Error('Active PDF content');
        queue.push(value);
      }
    } else if (object instanceof PDFArray) queue.push(...object.asArray());
  }
  // Resolve the page tree, not only a spoofed header/EOF or empty catalog.
  for (const page of doc.getPages()) {
    const size = page.getSize();
    if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) throw new Error('Invalid page');
  }
}
void validate().then(() => parentPort?.postMessage(true), () => parentPort?.postMessage(false));
