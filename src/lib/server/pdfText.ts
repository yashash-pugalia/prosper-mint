import { getDocumentProxy } from "unpdf";

/** Attempts to unlock `pdfBytes` with `passwords` (and unencrypted) and extracts text. */
export async function extractPdfText(
  pdfBytes: Uint8Array,
  passwords: string[],
): Promise<{ text: string; pageCount: number; matchedPassword: string }> {
  const attempts = [...new Set(["", ...passwords])];

  for (const password of attempts) {
    try {
      // Pass a copy because pdfjs transfers/detaches the underlying ArrayBuffer
      const doc = await getDocumentProxy({
        data: pdfBytes.slice(),
        password: password || undefined,
      });

      try {
        const pages: string[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const content = await page.getTextContent();
          let pageText = "";
          for (const item of content.items) {
            if ("str" in item) {
              pageText += item.str + (item.hasEOL ? "\n" : " ");
            }
          }
          pages.push(pageText.trim());
        }
        return {
          text: pages.join("\n\n--- PAGE ---\n\n"),
          pageCount: doc.numPages,
          matchedPassword: password,
        };
      } finally {
        await doc.loadingTask.destroy();
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "PasswordException") {
        continue;
      }
      throw err;
    }
  }

  throw new Error("PDF_PASSWORD_FAILED");
}
